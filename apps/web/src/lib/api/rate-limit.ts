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
const MAX_MEMORY_BUCKETS = 5_000;

function pruneMemoryBuckets(nowMs: number) {
  if (memoryBuckets.size < MAX_MEMORY_BUCKETS) {
    return;
  }
  for (const [key, bucket] of memoryBuckets.entries()) {
    if (bucket.resetAtMs <= nowMs) {
      memoryBuckets.delete(key);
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
  pruneMemoryBuckets(nowMs);
  const existing = memoryBuckets.get(bucketKey);

  if (!existing || existing.resetAtMs <= nowMs) {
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
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, windowSeconds);
      }
      const ttl = await redis.ttl(key);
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
