import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';

import { db, mediaAssets } from '@/lib/db';
import { isAllowedBannerImageUrl } from '@/lib/integrations/telegram/backdrop-banner';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('media:asset-cache');

export type MediaAssetKind = 'backdrop' | 'logo' | 'poster';

const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
const MAX_CACHE_BYTES = Number.parseInt(
  process.env.MEDIA_CACHE_MAX_BYTES ?? String(1024 * 1024 * 1024), // 1 GB
  10,
);

let resolvedCacheDir: string | null = null;
const inFlightDownloads = new Map<string, Promise<Buffer | null>>();

export function computeMediaAssetHash(sourceUrl: string, kind: MediaAssetKind): string {
  return createHash('sha256').update(`${kind}|${sourceUrl.trim()}`).digest('hex').slice(0, 32);
}

export function isLocalMediaAssetUrl(url: string | null | undefined): boolean {
  return Boolean(url && url.startsWith('/api/media/asset/'));
}

export function extractMediaAssetHash(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = /^\/api\/media\/asset\/([a-f0-9]{32})$/i.exec(url.trim());
  return match?.[1]?.toLowerCase() ?? null;
}

async function getCacheDir(): Promise<string> {
  if (resolvedCacheDir) return resolvedCacheDir;
  const configured = (process.env.MEDIA_CACHE_DIR || '').trim();
  const candidates = configured
    ? [configured, path.join(os.tmpdir(), 'anisync-media-cache')]
    : [path.join(os.tmpdir(), 'anisync-media-cache')];

  for (const dir of candidates) {
    try {
      await fs.mkdir(dir, { recursive: true });
      resolvedCacheDir = dir;
      return dir;
    } catch {
      // try next candidate
    }
  }
  const fallback = path.join(os.tmpdir(), 'anisync-media-cache');
  resolvedCacheDir = fallback;
  return fallback;
}

function assetFilePath(dir: string, hash: string): string {
  return path.join(dir, `${hash}.webp`);
}

/**
 * Регистрирует внешний URL изображения в таблице `media_assets` и возвращает
 * стабильный локальный путь `/api/media/asset/<hash>`.
 * Не делает сетевых запросов — скачивание и WebP-оптимизация происходят
 * один раз лениво при первом обращении к `/api/media/asset/<hash>`.
 */
export async function registerMediaAsset(
  sourceUrl: string | null | undefined,
  kind: MediaAssetKind,
): Promise<string | null> {
  const trimmed = sourceUrl?.trim();
  if (!trimmed) return null;
  if (isLocalMediaAssetUrl(trimmed)) return trimmed;
  if (!isAllowedBannerImageUrl(trimmed, { allowCustomPublicUrl: true })) {
    return trimmed;
  }

  const hash = computeMediaAssetHash(trimmed, kind);
  try {
    await db
      .insert(mediaAssets)
      .values({
        hash,
        sourceUrl: trimmed,
        kind,
        contentType: 'image/webp',
        updatedAt: new Date(),
      })
      .onConflictDoNothing({ target: mediaAssets.hash });
    return `/api/media/asset/${hash}`;
  } catch (error) {
    log.warn({ error, kind }, 'Failed to register media asset in DB, falling back to source URL');
    return trimmed;
  }
}

async function pruneCacheIfNeeded(dir: string): Promise<void> {
  if (!Number.isFinite(MAX_CACHE_BYTES) || MAX_CACHE_BYTES <= 0) return;
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const files: Array<{ fullPath: string; size: number; mtimeMs: number }> = [];
    let totalSize = 0;

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.webp')) continue;
      const fullPath = path.join(dir, entry.name);
      const stat = await fs.stat(fullPath).catch(() => null);
      if (!stat) continue;
      totalSize += stat.size;
      files.push({ fullPath, size: stat.size, mtimeMs: stat.mtimeMs });
    }

    if (totalSize <= MAX_CACHE_BYTES) return;

    // Удаляем самые старые файлы, пока не опустимся до 85% лимита
    files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const targetBytes = Math.floor(MAX_CACHE_BYTES * 0.85);
    for (const file of files) {
      if (totalSize <= targetBytes) break;
      await fs.unlink(file.fullPath).catch(() => undefined);
      totalSize -= file.size;
    }
  } catch {
    // ignore cleanup errors
  }
}

async function downloadAndOptimize(
  sourceUrl: string,
  kind: MediaAssetKind,
): Promise<Buffer | null> {
  if (!isAllowedBannerImageUrl(sourceUrl, { allowCustomPublicUrl: true })) {
    return null;
  }

  const res = await fetch(sourceUrl, {
    headers: { Accept: 'image/*' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return null;

  const contentLength = Number(res.headers.get('content-length') || '0');
  if (contentLength > MAX_SOURCE_BYTES) return null;

  const raw = Buffer.from(new Uint8Array(await res.arrayBuffer()));
  if (raw.byteLength === 0 || raw.byteLength > MAX_SOURCE_BYTES) return null;

  const sharpMod = await import('sharp');
  const sharp = sharpMod.default;

  if (kind === 'logo') {
    return sharp(raw, { density: 180 })
      .resize({ width: 640, height: 280, fit: 'inside', withoutEnlargement: true })
      .ensureAlpha()
      .webp({ quality: 90, alphaQuality: 95, effort: 4 })
      .toBuffer();
  }

  if (kind === 'poster') {
    return sharp(raw)
      .resize({ width: 500, withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer();
  }

  // backdrop
  return sharp(raw)
    .resize({ width: 1280, withoutEnlargement: true })
    .webp({ quality: 82, effort: 4 })
    .toBuffer();
}

/**
 * Читает оптимизированный WebP-файл с локального диска по `hash`.
 * Если файла на диске ещё нет — однократно скачивает `sourceUrl`, оптимизирует и сохраняет.
 */
export async function getOrFetchMediaAssetBuffer(
  hash: string,
): Promise<{ buffer: Buffer; contentType: string; sourceUrl: string } | { redirectUrl: string } | null> {
  if (!/^[a-f0-9]{32}$/i.test(hash)) return null;
  const normalizedHash = hash.toLowerCase();

  const [record] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.hash, normalizedHash))
    .limit(1);

  if (!record) return null;

  const dir = await getCacheDir();
  const filePath = assetFilePath(dir, normalizedHash);

  // 1. Быстрый путь: файл уже на диске
  try {
    const existing = await fs.readFile(filePath);
    if (existing.byteLength > 0) {
      return { buffer: existing, contentType: 'image/webp', sourceUrl: record.sourceUrl };
    }
  } catch {
    // cache miss on disk
  }

  // 2. Дедупликация параллельных скачиваний одного и того же файла
  let pending = inFlightDownloads.get(normalizedHash);
  if (!pending) {
    const kind: MediaAssetKind =
      record.kind === 'logo' || record.kind === 'poster' ? record.kind : 'backdrop';
    pending = (async () => {
      try {
        const optimized = await downloadAndOptimize(record.sourceUrl, kind);
        if (!optimized) return null;
        const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
        await fs.writeFile(tmpPath, optimized);
        await fs.rename(tmpPath, filePath);
        void db
          .update(mediaAssets)
          .set({ byteSize: optimized.byteLength, updatedAt: new Date() })
          .where(eq(mediaAssets.hash, normalizedHash))
          .catch(() => undefined);
        // Раз в ~50 записей проверяем лимит диска в фоне
        if (Math.random() < 0.02) {
          void pruneCacheIfNeeded(dir);
        }
        return optimized;
      } catch (error) {
        log.warn({ error, hash: normalizedHash }, 'Failed to cache media asset to disk');
        return null;
      } finally {
        inFlightDownloads.delete(normalizedHash);
      }
    })();
    inFlightDownloads.set(normalizedHash, pending);
  }

  const buffer = await pending;
  if (buffer) {
    return { buffer, contentType: 'image/webp', sourceUrl: record.sourceUrl };
  }

  return { redirectUrl: record.sourceUrl };
}
