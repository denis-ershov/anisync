import type { LibraryStatus, ProviderUpdatePayload } from './provider-types';

export function toIsoOrNull(value?: string | number | null): string | null {
  if (!value) {
    return null;
  }

  if (typeof value === 'number') {
    return new Date(value * 1000).toISOString();
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function normalizeShikimoriDate(date?: { date?: string | null } | null) {
  return date?.date || null;
}

/**
 * Форматирует нечёткую дату AniList (`{ year, month, day }`) с сохранением реальной точности:
 * - есть year + month + day → `YYYY-MM-DD`
 * - есть year + month → `YYYY-MM`
 * - есть только year → `YYYY`
 * Никогда не подставляет фиктивное 1 января (`YYYY-01-01`).
 */
export function formatFuzzyDate(
  date?: { year?: number | null; month?: number | null; day?: number | null } | null
): string | null {
  if (!date?.year || !Number.isFinite(date.year)) {
    return null;
  }
  const yyyy = String(Math.trunc(date.year)).padStart(4, '0');
  if (!date.month || !Number.isFinite(date.month)) {
    return yyyy;
  }
  const mm = String(Math.trunc(date.month)).padStart(2, '0');
  if (!date.day || !Number.isFinite(date.day)) {
    return `${yyyy}-${mm}`;
  }
  const dd = String(Math.trunc(date.day)).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Возвращает `true`, только если строка содержит полную календарную дату `YYYY-MM-DD`
 * (или ISO timestamp с ней). Неполные даты вроде `"2027"` или `"2027-01"` возвращают `false`,
 * чтобы `new Date("2027")` не превращал их в 1 января.
 */
export function isExactIsoDateString(raw?: string | null): boolean {
  if (!raw) return false;
  return /^\d{4}-\d{2}-\d{2}(?:$|T|\s)/.test(raw.trim());
}

export function normalizeAniListStatus(status?: string | null): LibraryStatus {
  switch (status) {
    case 'CURRENT':
      return 'watching';
    case 'PLANNING':
      return 'planned';
    case 'COMPLETED':
      return 'completed';
    case 'PAUSED':
      return 'on_hold';
    case 'DROPPED':
      return 'dropped';
    case 'REPEATING':
      return 'rewatching';
    default:
      return 'planned';
  }
}

export function normalizeMalStatus(status?: string | null): LibraryStatus {
  switch (status) {
    case 'watching':
    case 'plan_to_watch':
    case 'completed':
    case 'on_hold':
    case 'dropped':
      return status === 'plan_to_watch' ? 'planned' : status;
    default:
      return 'planned';
  }
}

export function mapLibraryStatusToMal(status: ProviderUpdatePayload['watchStatus']) {
  switch (status) {
    case 'planned':
      return 'plan_to_watch';
    case 'watching':
    case 'completed':
    case 'on_hold':
    case 'dropped':
      return status;
    case 'rewatching':
      return 'watching';
    default:
      return undefined;
  }
}

export function mapLibraryStatusToAniList(status: ProviderUpdatePayload['watchStatus']) {
  switch (status) {
    case 'watching':
      return 'CURRENT';
    case 'planned':
      return 'PLANNING';
    case 'completed':
      return 'COMPLETED';
    case 'on_hold':
      return 'PAUSED';
    case 'dropped':
    case 'not_interested':
      return 'DROPPED';
    case 'rewatching':
      return 'REPEATING';
    default:
      return undefined;
  }
}
