import test from 'node:test';
import assert from 'node:assert/strict';

import { EntryPatchQueue, type EntryPatchPayload } from '@/lib/anime-entry-queue';

interface MockEntry {
  userRateId: string;
  watchedEpisodes: number;
  watchStatus: string;
  personalRating: number | null;
  isFavorite: boolean;
  notes: string;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('EntryPatchQueue serializes and coalesces rapid episode, status, and rating changes', async () => {
  const sent: Array<{ entryId: string; payload: EntryPatchPayload }> = [];
  const confirmed: MockEntry[] = [];
  const firstRequest = createDeferred<MockEntry>();
  let state: MockEntry = {
    userRateId: '314',
    watchedEpisodes: 4,
    watchStatus: 'watching',
    personalRating: null,
    isFavorite: false,
    notes: '',
  };

  let callCount = 0;
  const queue = new EntryPatchQueue<MockEntry>({
    send: async (entryId, payload) => {
      callCount += 1;
      sent.push({ entryId, payload });
      if (callCount === 1) {
        return firstRequest.promise;
      }
      state = { ...state, ...payload };
      return state;
    },
    onConfirmed: (_entryId, entry) => {
      confirmed.push(entry);
    },
    onError: () => {
      assert.fail('Unexpected error');
    },
  });

  queue.seed('314', state);

  // Первый PATCH (быстрый +1) уходит сразу и остаётся в полёте
  const p1 = queue.enqueue('314', { watchedEpisodes: 5 });
  assert.equal(sent.length, 1);
  assert.equal(queue.isBusy('314'), true);

  // Пока первый запрос летит, пользователь делает ещё +1, меняет статус, оценку и избранное
  await queue.enqueue('314', { watchedEpisodes: 6 });
  await queue.enqueue('314', { watchStatus: 'completed' });
  await queue.enqueue('314', { personalRating: 8, isFavorite: true });

  // Все три последующие правки объединены в один ожидающий батч (в полёте всё ещё только 1 запрос)
  assert.equal(sent.length, 1);

  state = { ...state, watchedEpisodes: 5 };
  firstRequest.resolve(state);
  await p1;

  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1]?.payload, {
    watchedEpisodes: 6,
    watchStatus: 'completed',
    personalRating: 8,
    isFavorite: true,
  });
  assert.equal(confirmed.length, 2);
  assert.equal(queue.getConfirmed('314')?.watchedEpisodes, 6);
  assert.equal(queue.getConfirmed('314')?.watchStatus, 'completed');
  assert.equal(queue.getConfirmed('314')?.personalRating, 8);
  assert.equal(queue.getConfirmed('314')?.isFavorite, true);
  assert.equal(queue.isBusy('314'), false);
});

test('EntryPatchQueue discards stale background reads while a PATCH runs or after version bumps', async () => {
  const deferred = createDeferred<MockEntry>();
  const base: MockEntry = {
    userRateId: '314',
    watchedEpisodes: 3,
    watchStatus: 'watching',
    personalRating: 7,
    isFavorite: false,
    notes: '',
  };

  const queue = new EntryPatchQueue<MockEntry>({
    send: async () => deferred.promise,
    onConfirmed: () => {},
    onError: () => {},
  });
  queue.seed('314', base);

  const pollStartedVersion = queue.getVersion('314');
  assert.equal(queue.canApplyBackgroundRead('314', pollStartedVersion), true);

  const pendingSave = queue.enqueue('314', { personalRating: 9 });
  assert.equal(queue.canApplyBackgroundRead('314', pollStartedVersion), false);

  deferred.resolve({ ...base, personalRating: 9 });
  await pendingSave;

  // Даже после завершения PATCH фоновый GET, начатый до него, должен быть отброшен
  assert.equal(queue.canApplyBackgroundRead('314', pollStartedVersion), false);
  // А новый фоновый GET после завершения PATCH — допустим
  assert.equal(queue.canApplyBackgroundRead('314', queue.getVersion('314')), true);
});

test('EntryPatchQueue rolls back to confirmed state on error and succeeds on retry', async () => {
  const base: MockEntry = {
    userRateId: '314',
    watchedEpisodes: 2,
    watchStatus: 'watching',
    personalRating: 0,
    isFavorite: false,
    notes: 'old',
  };

  let shouldFail = true;
  const confirmedHistory: MockEntry[] = [];
  const captured: {
    retry: (() => Promise<void>) | null;
    rollbackSnapshot: MockEntry | undefined;
  } = {
    retry: null,
    rollbackSnapshot: undefined,
  };

  const queue = new EntryPatchQueue<MockEntry>({
    send: async (_id, payload) => {
      if (shouldFail) throw new Error('Network error');
      return { ...base, ...payload } as MockEntry;
    },
    onConfirmed: (_id, entry) => {
      confirmedHistory.push(entry);
    },
    onError: (_id, _failed, confirmedEntry, retry) => {
      captured.rollbackSnapshot = confirmedEntry;
      captured.retry = retry;
    },
  });

  queue.seed('314', base);

  await queue.enqueue('314', { personalRating: 8, notes: 'draft note' });
  assert.deepEqual(captured.rollbackSnapshot, base);
  assert.equal(confirmedHistory.length, 0);
  assert.ok(captured.retry);

  // Повторная отправка сохраняет 0/null/false и черновик заметки
  shouldFail = false;
  await captured.retry();
  assert.equal(confirmedHistory.at(-1)?.personalRating, 8);
  assert.equal(confirmedHistory.at(-1)?.notes, 'draft note');

  // Проверяем сохранение нулевых/ложных значений (0, null, false)
  await queue.enqueue('314', { watchedEpisodes: 0, personalRating: null, isFavorite: false });
  assert.equal(confirmedHistory.at(-1)?.watchedEpisodes, 0);
  assert.equal(confirmedHistory.at(-1)?.personalRating, null);
  assert.equal(confirmedHistory.at(-1)?.isFavorite, false);
});

test('EntryPatchQueue isolates independent entries when switching between titles', async () => {
  const deferredA = createDeferred<MockEntry>();
  const deferredB = createDeferred<MockEntry>();
  const confirmedIds: string[] = [];

  const entryA: MockEntry = {
    userRateId: '10',
    watchedEpisodes: 1,
    watchStatus: 'watching',
    personalRating: 7,
    isFavorite: false,
    notes: '',
  };
  const entryB: MockEntry = {
    userRateId: '20',
    watchedEpisodes: 5,
    watchStatus: 'planned',
    personalRating: null,
    isFavorite: false,
    notes: '',
  };

  const queue = new EntryPatchQueue<MockEntry>({
    send: async (entryId) => (entryId === '10' ? deferredA.promise : deferredB.promise),
    onConfirmed: (entryId) => {
      confirmedIds.push(entryId);
    },
    onError: () => {},
  });

  queue.seed('10', entryA);
  queue.seed('20', entryB);

  const pA = queue.enqueue('10', { personalRating: 9 });
  const pB = queue.enqueue('20', { watchStatus: 'watching' });

  // B завершается раньше A — ответы не перепутываются и не блокируют друг друга
  deferredB.resolve({ ...entryB, watchStatus: 'watching' });
  await pB;
  assert.equal(queue.getConfirmed('20')?.watchStatus, 'watching');
  assert.equal(queue.getConfirmed('10')?.personalRating, 7);

  deferredA.resolve({ ...entryA, personalRating: 9 });
  await pA;
  assert.equal(queue.getConfirmed('10')?.personalRating, 9);
  assert.deepEqual(confirmedIds, ['20', '10']);
});
