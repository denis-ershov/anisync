import { cacheKey, getRedisClient } from '@/lib/cache/redis-client';

type MemoryEntry = {
  expiresAt: number;
  value: string;
  bytes: number;
};

export const CACHE_MEMORY_LIMITS = {
  maxEntries: 1_000,
  maxEntryBytes: 512 * 1024, // 512 KiB на одну запись
  maxTotalBytes: 16 * 1024 * 1024, // 16 MiB общий бюджет процесса
} as const;

const memoryCache = new Map<string, MemoryEntry>();
let memoryCacheBytes = 0;

function deleteMemoryEntry(key: string) {
  const existing = memoryCache.get(key);
  if (!existing) {
    return;
  }
  memoryCache.delete(key);
  memoryCacheBytes = Math.max(0, memoryCacheBytes - existing.bytes);
}

function readMemory<T>(key: string): T | null {
  const entry = memoryCache.get(key);
  if (!entry) {
    return null;
  }

  if (entry.expiresAt <= Date.now()) {
    deleteMemoryEntry(key);
    return null;
  }

  // LRU-обновление: переносим свежо прочитанный ключ в конец Map
  memoryCache.delete(key);
  memoryCache.set(key, entry);

  return JSON.parse(entry.value) as T;
}

function writeMemorySerialized(key: string, payload: string, ttlMs: number) {
  if (ttlMs <= 0) {
    deleteMemoryEntry(key);
    return;
  }

  const bytes = Buffer.byteLength(payload, 'utf8');
  if (bytes > CACHE_MEMORY_LIMITS.maxEntryBytes) {
    deleteMemoryEntry(key);
    return;
  }

  deleteMemoryEntry(key);

  if (
    memoryCache.size >= CACHE_MEMORY_LIMITS.maxEntries ||
    memoryCacheBytes + bytes > CACHE_MEMORY_LIMITS.maxTotalBytes
  ) {
    const now = Date.now();
    for (const [k, v] of memoryCache.entries()) {
      if (v.expiresAt <= now) {
        deleteMemoryEntry(k);
      }
    }

    // Если после очистки просроченных всё ещё превышаем лимит по количеству или байтам — вытесняем старейшие (LRU)
    for (const k of memoryCache.keys()) {
      if (
        memoryCache.size < CACHE_MEMORY_LIMITS.maxEntries &&
        memoryCacheBytes + bytes <= CACHE_MEMORY_LIMITS.maxTotalBytes
      ) {
        break;
      }
      deleteMemoryEntry(k);
    }
  }

  memoryCache.set(key, {
    expiresAt: Date.now() + ttlMs,
    value: payload,
    bytes,
  });
  memoryCacheBytes += bytes;
}

export function getMemoryCacheStats() {
  return {
    entries: memoryCache.size,
    bytes: memoryCacheBytes,
  };
}

export function clearMemoryCache() {
  memoryCache.clear();
  memoryCacheBytes = 0;
}

export async function cacheRead<T>(key: string): Promise<T | null> {
  const redis = getRedisClient();
  const namespacedKey = cacheKey(key);

  if (redis) {
    try {
      if (redis.status !== 'ready') {
        await redis.connect();
      }

      const raw = await redis.get(namespacedKey);
      if (raw) {
        return JSON.parse(raw) as T;
      }
    } catch {
      // Fall back to in-process cache when Redis is unavailable.
    }
  }

  return readMemory<T>(namespacedKey);
}

export async function cacheWrite(key: string, value: unknown, ttlMs: number): Promise<void> {
  const redis = getRedisClient();
  const namespacedKey = cacheKey(key);
  const payload = JSON.stringify(value);

  writeMemorySerialized(namespacedKey, payload, ttlMs);

  if (!redis) {
    return;
  }

  try {
    if (redis.status !== 'ready') {
      await redis.connect();
    }

    await redis.set(namespacedKey, payload, 'PX', ttlMs);
  } catch {
    // In-process cache already updated.
  }
}
