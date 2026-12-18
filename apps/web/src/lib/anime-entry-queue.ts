export type EntryPatchPayload = Record<string, unknown>;

export interface EntryPatchQueueCallbacks<T> {
  /** Выполняет серверный PATCH и возвращает подтверждённую запись. */
  send: (entryId: string, payload: EntryPatchPayload) => Promise<T>;
  /** Вызывается при каждом подтверждённом ответе сервера (для публикации в общий кеш и обновления UI). */
  onConfirmed: (entryId: string, entry: T, appliedPayload: EntryPatchPayload) => void;
  /** Вызывается при ошибке PATCH вместе с подтверждённым снимком и функцией повтора. */
  onError: (
    entryId: string,
    failedPayload: EntryPatchPayload,
    confirmedEntry: T | undefined,
    retry: () => Promise<void>,
  ) => void;
  /** Вызывается при смене флага активности сохранения для записи. */
  onBusyChange?: (entryId: string, busy: boolean) => void;
}

interface QueueSlot<T> {
  confirmed?: T;
  pending: EntryPatchPayload | null;
  saving: boolean;
  version: number;
}

/**
 * Очередь сериализации PATCH-запросов по ID библиотечной записи.
 * - Объединяет (coalesce) ожидающие изменения полей, пока выполняется активный PATCH.
 * - Гарантирует порядок записи в пределах одной записи и не блокирует параллельные записи для разных ID.
 * - Ведёт монотонную версию `version`, позволяя отбрасывать устаревшие фоновые чтения (GET/poll).
 */
export class EntryPatchQueue<T> {
  private slots = new Map<string, QueueSlot<T>>();
  private callbacks: EntryPatchQueueCallbacks<T>;

  constructor(callbacks: EntryPatchQueueCallbacks<T>) {
    this.callbacks = callbacks;
  }

  private getSlot(entryId: string): QueueSlot<T> {
    let slot = this.slots.get(entryId);
    if (!slot) {
      slot = { pending: null, saving: false, version: 0 };
      this.slots.set(entryId, slot);
    }
    return slot;
  }

  /** Фиксирует подтверждённое состояние записи (например, при открытии модалки). */
  seed(entryId: string, entry: T): void {
    const slot = this.getSlot(entryId);
    if (!slot.saving && !slot.pending) {
      slot.confirmed = entry;
    }
  }

  getConfirmed(entryId: string): T | undefined {
    return this.slots.get(entryId)?.confirmed;
  }

  getVersion(entryId: string): number {
    return this.slots.get(entryId)?.version ?? 0;
  }

  isBusy(entryId: string): boolean {
    const slot = this.slots.get(entryId);
    return Boolean(slot && (slot.saving || slot.pending));
  }

  /**
   * Проверяет, актуален ли фоновый GET-ответ, начатый при `startedVersion`.
   * Возвращает `false`, если за это время уже стартовал PATCH или есть ожидающие правки.
   */
  canApplyBackgroundRead(entryId: string, startedVersion: number): boolean {
    const slot = this.slots.get(entryId);
    if (!slot) return true;
    return !slot.saving && !slot.pending && slot.version === startedVersion;
  }

  /** Ставит изменения полей в очередь для `entryId` и гарантирует их последовательное сохранение. */
  async enqueue(entryId: string, payload: EntryPatchPayload): Promise<void> {
    const slot = this.getSlot(entryId);
    slot.pending = { ...(slot.pending ?? {}), ...payload };
    if (slot.saving) return;

    slot.saving = true;
    this.callbacks.onBusyChange?.(entryId, true);

    try {
      while (slot.pending) {
        const batch = slot.pending;
        slot.pending = null;
        slot.version += 1;

        try {
          const updated = await this.callbacks.send(entryId, batch);
          slot.confirmed = updated;
          this.callbacks.onConfirmed(entryId, updated, batch);
        } catch {
          const retry = () => this.enqueue(entryId, batch);
          this.callbacks.onError(entryId, batch, slot.confirmed, retry);
        }
      }
    } finally {
      slot.saving = false;
      this.callbacks.onBusyChange?.(entryId, false);
    }
  }
}
