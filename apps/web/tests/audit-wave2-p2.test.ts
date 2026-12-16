import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkMemoryRateLimit,
  getMemoryRateLimitSize,
  MAX_MEMORY_BUCKETS,
  resetMemoryRateLimits,
} from '../src/lib/api/rate-limit';
import {
  CACHE_MEMORY_LIMITS,
  cacheRead,
  cacheWrite,
  clearMemoryCache,
  getMemoryCacheStats,
} from '../src/lib/cache/store';
import { parseRetentionDays } from '../src/lib/maintenance/retention';
import { LOGGER_REDACT_PATHS } from '../src/lib/observability/logger';
import { REPEATABLE_JOB_RETENTION } from '../src/lib/queue/scheduler';
import { hashSessionToken } from '../src/lib/services/user-service';

test('M1: REPEATABLE_JOB_RETENTION bounds completed and failed jobs', () => {
  assert.ok(REPEATABLE_JOB_RETENTION.removeOnComplete.count <= 100);
  assert.ok(REPEATABLE_JOB_RETENTION.removeOnComplete.age <= 86_400);
  assert.ok(REPEATABLE_JOB_RETENTION.removeOnFail.count <= 200);
  assert.ok(REPEATABLE_JOB_RETENTION.removeOnFail.age <= 7 * 86_400);
});

test('M2: checkMemoryRateLimit enforces hard bucket cap and stays fast under overflow', () => {
  resetMemoryRateLimits();
  const baseNow = 1_700_000_000_000;

  for (let i = 0; i < MAX_MEMORY_BUCKETS + 750; i += 1) {
    const res = checkMemoryRateLimit(`ip-${i}`, 10, 60, baseNow);
    assert.equal(res.allowed, true);
  }

  assert.ok(
    getMemoryRateLimitSize() <= MAX_MEMORY_BUCKETS,
    `Expected <= ${MAX_MEMORY_BUCKETS} buckets, got ${getMemoryRateLimitSize()}`
  );
  resetMemoryRateLimits();
});

test('M3: cache store enforces per-entry byte limit and total memory budget', async () => {
  clearMemoryCache();

  // Большой объект > 512 KiB не должен попадать в in-process memoryCache
  const hugePayload = 'x'.repeat(CACHE_MEMORY_LIMITS.maxEntryBytes + 1024);
  await cacheWrite('audit-huge-entry', hugePayload, 60_000);
  assert.equal(getMemoryCacheStats().entries, 0);
  assert.equal(getMemoryCacheStats().bytes, 0);

  // Обычные записи сохраняются и учитывают размер в байтах
  await cacheWrite('audit-normal-1', { ok: true, data: 'hello' }, 60_000);
  const stats = getMemoryCacheStats();
  assert.equal(stats.entries, 1);
  assert.ok(stats.bytes > 0);

  const loaded = await cacheRead<{ ok: boolean; data: string }>('audit-normal-1');
  assert.deepEqual(loaded, { ok: true, data: 'hello' });

  // При превышении общего бюджета памяти старые записи вытесняются
  const chunk = 'a'.repeat(400 * 1024); // ~400 KiB
  for (let i = 0; i < 50; i += 1) {
    await cacheWrite(`audit-chunk-${i}`, chunk, 60_000);
  }
  assert.ok(
    getMemoryCacheStats().bytes <= CACHE_MEMORY_LIMITS.maxTotalBytes,
    `Memory cache exceeded budget: ${getMemoryCacheStats().bytes}`
  );

  clearMemoryCache();
});

test('D3: parseRetentionDays clamps invalid and out-of-range values', () => {
  assert.equal(parseRetentionDays(undefined, 90), 90);
  assert.equal(parseRetentionDays('', 90), 90);
  assert.equal(parseRetentionDays('not-a-number', 90), 90);
  assert.equal(parseRetentionDays('0', 90), 1);
  assert.equal(parseRetentionDays('-15', 90), 1);
  assert.equal(parseRetentionDays('99999', 90), 3650);
  assert.equal(parseRetentionDays('45.9', 90), 45);
});

test('S4: hashSessionToken produces deterministic sha256-prefixed digest distinct from raw token', () => {
  const raw = '0123456789abcdef0123456789abcdef';
  const hashed = hashSessionToken(raw);
  assert.ok(hashed.startsWith('sha256:'));
  assert.notEqual(hashed, raw);
  assert.equal(hashed, hashSessionToken(raw));
  assert.equal(hashed.length, 'sha256:'.length + 64);
});

test('S5: logger redaction includes critical auth and secret fields', () => {
  const paths = new Set<string>(LOGGER_REDACT_PATHS);
  for (const required of [
    'password',
    'passwordHash',
    'token',
    'accessToken',
    'refreshToken',
    'authorization',
    'cookie',
    'apiKey',
    'secret',
    'headers.authorization',
    'headers.cookie',
  ]) {
    assert.ok(paths.has(required), `Missing redaction path: ${required}`);
  }
});
