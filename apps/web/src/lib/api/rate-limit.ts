import { cacheKey, getRedisClient } from '@/lib/cache/redis-client';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('api:rate-limit');

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtSeconds: number;
}

interface MemoryBucket {
  count: number;
  resetAtMs: number;
}

const memoryBuckets = new Map<string, MemoryBucket>();
export const MAX_MEMORY_BUCKETS = 5_000;
const PRUNE_INTERVAL_MS = 10_000;
const EVICT_BATCH_SIZE = 500;
let lastPruneAtMs = 0;

/**
 * Атомарный Lua-скрипт для Redis: увеличивает счётчик и гарантирует наличие TTL.
 * Исключает утечку бессрочных ключей при сбое между INCR и EXPIRE.
 */
const REDIS_RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if current == 1 or ttl < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { current, ttl }
`;

function evictOverflowBuckets(nowMs: number) {
  if (memoryBuckets.size < MAX_MEMORY_BUCKETS) {
    return;
  }

  // Просроченные чистим не чаще раза в PRUNE_INTERVAL_MS, чтобы не сканировать Map на каждый запрос
  if (nowMs - lastPruneAtMs >= PRUNE_INTERVAL_MS) {
    lastPruneAtMs = nowMs;
    for (const [key, bucket] of memoryBuckets.entries()) {
      if (bucket.resetAtMs <= nowMs) {
        memoryBuckets.delete(key);
      }
    }
  }

  // Жёсткий потолок: если всё ещё у лимита, вытесняем порцию старейших бакетов (FIFO)
  if (memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
    const targetSize = Math.max(1, MAX_MEMORY_BUCKETS - EVICT_BATCH_SIZE);
    for (const key of memoryBuckets.keys()) {
      memoryBuckets.delete(key);
      if (memoryBuckets.size <= targetSize) {
        break;
      }
    }
  }
}

/**
 * In-memory fixed-window rate limiter (используется как fallback без Redis и в unit-тестах).
 */
export function checkMemoryRateLimit(
  bucketKey: string,
  limit: number,
  windowSeconds: number,
  nowMs: number = Date.now()
): RateLimitResult {
  const existing = memoryBuckets.get(bucketKey);

  if (!existing || existing.resetAtMs <= nowMs) {
    if (!existing) {
      evictOverflowBuckets(nowMs);
    }
    const resetAtMs = nowMs + windowSeconds * 1000;
    memoryBuckets.set(bucketKey, { count: 1, resetAtMs });
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - 1),
      resetAtSeconds: Math.ceil(resetAtMs / 1000),
    };
  }

  existing.count += 1;
  const allowed = existing.count <= limit;
  return {
    allowed,
    limit,
    remaining: Math.max(0, limit - existing.count),
    resetAtSeconds: Math.ceil(existing.resetAtMs / 1000),
  };
}

/** Сбрасывает in-memory бакеты (для тестов). */
export function resetMemoryRateLimits() {
  memoryBuckets.clear();
  lastPruneAtMs = 0;
}

/** Текущий размер in-memory бакетов (для диагностики и тестов). */
export function getMemoryRateLimitSize(): number {
  return memoryBuckets.size;
}

/**
 * Распределённый (Redis) или локальный (in-memory) rate limiter для внешнего API.
 */
export async function checkRateLimit(
  identifier: string,
  limit = 60,
  windowSeconds = 60
): Promise<RateLimitResult> {
  const redis = getRedisClient();
  const key = cacheKey('ratelimit', 'external-api', identifier);

  if (redis) {
    try {
      const raw = (await redis.eval(
        REDIS_RATE_LIMIT_LUA,
        1,
        key,
        String(windowSeconds)
      )) as [number | string, number | string];
      const count = Number(raw?.[0] ?? 1);
      const ttl = Number(raw?.[1] ?? windowSeconds);
      const effectiveTtl = ttl > 0 ? ttl : windowSeconds;
      const resetAtSeconds = Math.ceil(Date.now() / 1000) + effectiveTtl;
      return {
        allowed: count <= limit,
        limit,
        remaining: Math.max(0, limit - count),
        resetAtSeconds,
      };
    } catch (error) {
      log.warn({ err: error }, 'Redis rate-limit fallback to in-memory');
    }
  }

  return checkMemoryRateLimit(key, limit, windowSeconds);
}

/** Формирует стандартные HTTP-заголовки rate-limit. */
export function buildRateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(result.resetAtSeconds),
  };

  if (!result.allowed) {
    const retryAfter = Math.max(1, result.resetAtSeconds - Math.floor(Date.now() / 1000));
    headers['Retry-After'] = String(retryAfter);
  }

  return headers;
}
