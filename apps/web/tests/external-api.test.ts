import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import {
  API_KEY_PREFIX,
  generateApiKey,
  hashApiKey,
  isValidApiKeyFormat,
} from '../src/lib/external-api/key-crypto';
import {
  getAnimeExternalScheduleDate,
  getReleaseExternalScheduleDate,
  isDateInWindow,
  isValidDateKey,
  normalizeReleaseDateKey,
  parseAnimeStatuses,
  parseExternalDateWindow,
  parseReleaseStatuses,
  parseReleaseType,
  resolvePeriodBounds,
  sortByScheduleDate,
} from '../src/lib/external-api/schedule-window';
import {
  checkMemoryRateLimit,
  resetMemoryRateLimits,
} from '../src/lib/api/rate-limit';

describe('external-api key-crypto', () => {
  it('generates valid prefixed keys with deterministic SHA-256 hash', () => {
    const first = generateApiKey();
    const second = generateApiKey();

    assert.ok(first.plainTextKey.startsWith(API_KEY_PREFIX));
    assert.equal(isValidApiKeyFormat(first.plainTextKey), true);
    assert.equal(first.keyPrefix.length, API_KEY_PREFIX.length + 8);
    assert.equal(hashApiKey(first.plainTextKey), first.keyHash);
    assert.notEqual(first.plainTextKey, second.plainTextKey);
    assert.notEqual(first.keyHash, second.keyHash);
  });

  it('rejects malformed keys before DB lookup', () => {
    assert.equal(isValidApiKeyFormat(''), false);
    assert.equal(isValidApiKeyFormat('as_live_short'), false);
    assert.equal(isValidApiKeyFormat('wrong_prefix_' + 'a'.repeat(64)), false);
    assert.equal(isValidApiKeyFormat('as_live_' + 'G'.repeat(64)), false);
  });
});

describe('external-api schedule-window', () => {
  const fixedNow = new Date('2026-11-26T12:00:00Z'); // Четверг, 26 ноября 2026

  it('validates calendar date keys strictly', () => {
    assert.equal(isValidDateKey('2026-11-26'), true);
    assert.equal(isValidDateKey('2024-02-29'), true);
    assert.equal(isValidDateKey('2026-02-29'), false);
    assert.equal(isValidDateKey('2026-13-01'), false);
    assert.equal(isValidDateKey('26-11-2026'), false);
  });

  it('computes day, ISO week (Mon-Sun), and month bounds accurately', () => {
    assert.deepEqual(resolvePeriodBounds('day', '2026-11-26'), {
      period: 'day',
      from: '2026-11-26',
      to: '2026-11-26',
    });

    // 2026-11-26 — четверг; ISO-неделя: Пн 2026-11-23 .. Вс 2026-11-29
    assert.deepEqual(resolvePeriodBounds('week', '2026-11-26'), {
      period: 'week',
      from: '2026-11-23',
      to: '2026-11-29',
    });

    // Воскресенье 2026-11-29 должно попадать в ту же неделю
    assert.deepEqual(resolvePeriodBounds('week', '2026-11-29'), {
      period: 'week',
      from: '2026-11-23',
      to: '2026-11-29',
    });

    assert.deepEqual(resolvePeriodBounds('month', '2026-11-26'), {
      period: 'month',
      from: '2026-11-01',
      to: '2026-11-30',
    });

    // Високосный февраль
    assert.deepEqual(resolvePeriodBounds('month', '2024-02-10'), {
      period: 'month',
      from: '2024-02-01',
      to: '2024-02-29',
    });
  });

  it('parses query params for period, date, custom range, and timezone', () => {
    const empty = parseExternalDateWindow(new URLSearchParams(), 'Europe/Moscow', fixedNow);
    assert.equal(empty.ok, true);
    if (empty.ok) {
      assert.equal(empty.value.timeZone, 'Europe/Moscow');
      assert.equal(empty.value.window, null);
    }

    const week = parseExternalDateWindow(
      new URLSearchParams({ period: 'week', tz: 'Asia/Tokyo' }),
      'Europe/Moscow',
      fixedNow
    );
    assert.equal(week.ok, true);
    if (week.ok) {
      assert.equal(week.value.timeZone, 'Asia/Tokyo');
      assert.deepEqual(week.value.window, {
        period: 'week',
        from: '2026-11-23',
        to: '2026-11-29',
      });
    }

    const dateOnly = parseExternalDateWindow(
      new URLSearchParams({ date: '2026-12-01' }),
      'UTC',
      fixedNow
    );
    assert.equal(dateOnly.ok, true);
    if (dateOnly.ok) {
      assert.deepEqual(dateOnly.value.window, {
        period: 'day',
        from: '2026-12-01',
        to: '2026-12-01',
      });
    }

    const custom = parseExternalDateWindow(
      new URLSearchParams({ from: '2026-11-01', to: '2026-11-15' }),
      'UTC',
      fixedNow
    );
    assert.equal(custom.ok, true);
    if (custom.ok) {
      assert.deepEqual(custom.value.window, {
        period: 'custom',
        from: '2026-11-01',
        to: '2026-11-15',
      });
    }
  });

  it('rejects invalid date windows and timezones', () => {
    assert.equal(
      parseExternalDateWindow(new URLSearchParams({ tz: 'Invalid/Zone' }), 'UTC', fixedNow).ok,
      false
    );
    assert.equal(
      parseExternalDateWindow(new URLSearchParams({ period: 'year' }), 'UTC', fixedNow).ok,
      false
    );
    assert.equal(
      parseExternalDateWindow(
        new URLSearchParams({ period: 'day', from: '2026-11-01', to: '2026-11-02' }),
        'UTC',
        fixedNow
      ).ok,
      false
    );
    assert.equal(
      parseExternalDateWindow(
        new URLSearchParams({ from: '2026-11-10', to: '2026-11-05' }),
        'UTC',
        fixedNow
      ).ok,
      false
    );
    assert.equal(
      parseExternalDateWindow(
        new URLSearchParams({ from: '2025-01-01', to: '2026-12-31' }),
        'UTC',
        fixedNow
      ).ok,
      false
    );
  });

  it('parses statuses and aliases consistently across anime and releases', () => {
    const defaultAnime = parseAnimeStatuses(null);
    assert.deepEqual(defaultAnime, { ok: true, value: ['watching', 'planned'] });

    const aliasAnime = parseAnimeStatuses('watching,plan,rewatching');
    assert.deepEqual(aliasAnime, { ok: true, value: ['watching', 'planned', 'rewatching'] });

    const badAnime = parseAnimeStatuses('unknown_status');
    assert.equal(badAnime.ok, false);

    const defaultReleases = parseReleaseStatuses(null);
    assert.deepEqual(defaultReleases, { ok: true, value: ['watching', 'plan'] });

    const aliasReleases = parseReleaseStatuses('planned,completed');
    assert.deepEqual(aliasReleases, { ok: true, value: ['plan', 'watched'] });

    assert.deepEqual(parseReleaseType(null), { ok: true, value: 'all' });
    assert.deepEqual(parseReleaseType('movie'), { ok: true, value: 'movie' });
    assert.equal(parseReleaseType('anime').ok, false);
  });

  it('resolves schedule dates with timezone awareness and filters/sorts items', () => {
    // 2026-11-26T22:30:00Z — это 2026-11-27 01:30 в Europe/Moscow
    assert.equal(
      getAnimeExternalScheduleDate(
        { watchStatus: 'watching', nextEpisodeDate: '2026-11-26T22:30:00Z' },
        'Europe/Moscow'
      ),
      '2026-11-27'
    );
    assert.equal(
      getAnimeExternalScheduleDate(
        { watchStatus: 'watching', nextEpisodeDate: '2026-11-26T22:30:00Z' },
        'UTC'
      ),
      '2026-11-26'
    );

    // Date-only releaseDate не должен сдвигаться по TZ
    assert.equal(normalizeReleaseDateKey('2026-11-26', 'America/New_York'), '2026-11-26');

    // Для сериалов приоритет у nextEpisodeDate, для фильмов — releaseDate
    assert.equal(
      getReleaseExternalScheduleDate(
        { type: 'show', releaseDate: '2025-01-10', nextEpisodeDate: '2026-11-28' },
        'Europe/Moscow'
      ),
      '2026-11-28'
    );
    assert.equal(
      getReleaseExternalScheduleDate(
        { type: 'movie', releaseDate: '2026-12-05', nextEpisodeDate: '2026-11-28' },
        'Europe/Moscow'
      ),
      '2026-12-05'
    );

    const window = resolvePeriodBounds('week', '2026-11-26');
    assert.equal(isDateInWindow('2026-11-23', window), true);
    assert.equal(isDateInWindow('2026-11-29', window), true);
    assert.equal(isDateInWindow('2026-11-30', window), false);
    assert.equal(isDateInWindow(null, window), false);
    assert.equal(isDateInWindow(null, null), true);

    const sorted = sortByScheduleDate([
      { title: 'No Date B', scheduleDate: null },
      { title: 'Later', scheduleDate: '2026-11-29' },
      { title: 'No Date A', scheduleDate: null },
      { title: 'Earlier', scheduleDate: '2026-11-24' },
    ]);
    assert.deepEqual(
      sorted.map((x) => x.title),
      ['Earlier', 'Later', 'No Date A', 'No Date B']
    );
  });
});

describe('external-api rate limiter (in-memory)', () => {
  beforeEach(() => {
    resetMemoryRateLimits();
  });

  it('enforces limit within window and resets after expiration', () => {
    const t0 = 1_700_000_000_000;
    const r1 = checkMemoryRateLimit('k1', 2, 60, t0);
    const r2 = checkMemoryRateLimit('k1', 2, 60, t0 + 1000);
    const r3 = checkMemoryRateLimit('k1', 2, 60, t0 + 2000);
    const r4 = checkMemoryRateLimit('k1', 2, 60, t0 + 61_000);

    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 1);
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 0);
    assert.equal(r3.allowed, false);
    assert.equal(r3.remaining, 0);
    assert.equal(r4.allowed, true);
    assert.equal(r4.remaining, 1);
  });
});
