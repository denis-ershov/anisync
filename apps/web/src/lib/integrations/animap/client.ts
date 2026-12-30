import { createHash } from 'node:crypto';
import { desc, eq, inArray, sql } from 'drizzle-orm';

import { animeIdMappings, db } from '@/lib/db';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('integrations:animap');

export const ANIMAP_DEFAULT_JSON_URL =
  'https://github.com/cplieger/animap/releases/latest/download/animap.json';
export const ANIMAP_DEFAULT_SHA256_URL =
  'https://github.com/cplieger/animap/releases/latest/download/animap.json.sha256';

type AnimapEpisodeRun = {
  kind?: string;
  tmdb_movies?: number[];
  tmdb_tv?: Array<{ show?: number; season?: number; episode?: number }>;
};

type AnimapAnimeRow = {
  anidb_id?: number;
  type?: string;
  tvdb_id?: number;
  tmdb_tv_id?: number;
  mal_ids?: number[];
  episodes?: AnimapEpisodeRun[];
};

type AnimapEntryRow = {
  anilist_id?: number;
  type?: string;
  ids?: {
    anidb?: number[];
    mal?: number[];
  };
  parts?: Array<{
    anidb_id?: number;
    kind?: string;
  }>;
};

export type AnimapPayload = {
  version?: number;
  generated_at?: string;
  anime?: AnimapAnimeRow[];
  entries?: AnimapEntryRow[];
};

export type AnimapMappingRecord = {
  anilistId: number;
  malId: number | null;
  anidbId: number | null;
  tvdbId: number | null;
  tmdbTvId: number | null;
  tmdbMovieId: number | null;
  mediaType: string | null;
};

function positiveInt(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function parseAnimapSha256(text: string): string | null {
  const match = /\b([a-f0-9]{64})\b/i.exec(text.trim());
  return match?.[1]?.toLowerCase() ?? null;
}

export function verifyAnimapSha256(bytes: Uint8Array, expectedSha256: string): boolean {
  const actual = createHash('sha256').update(bytes).digest('hex').toLowerCase();
  return actual === expectedSha256.trim().toLowerCase();
}

/**
 * Извлекает компактный список кросс-ID связок из `animap.json` (поддержка v2 и v3).
 * Отбрасывает тяжёлые посерийные массивы, оставляя только ID для быстрого поиска в PostgreSQL.
 */
export function parseAnimapPayload(payload: AnimapPayload): AnimapMappingRecord[] {
  const animeByAnidb = new Map<number, AnimapAnimeRow>();
  for (const row of payload.anime ?? []) {
    const id = positiveInt(row?.anidb_id);
    if (id) {
      animeByAnidb.set(id, row);
    }
  }

  const byAnilist = new Map<number, AnimapMappingRecord>();

  for (const entry of payload.entries ?? []) {
    const anilistId = positiveInt(entry?.anilist_id);
    if (!anilistId) continue;

    const anidbIds: number[] = [];
    for (const raw of entry.ids?.anidb ?? []) {
      const id = positiveInt(raw);
      if (id && !anidbIds.includes(id)) anidbIds.push(id);
    }
    for (const part of entry.parts ?? []) {
      const id = positiveInt(part?.anidb_id);
      if (id && !anidbIds.includes(id)) anidbIds.push(id);
    }

    const primaryAnidbId = anidbIds[0] ?? null;
    const linkedAnime = anidbIds
      .map((id) => animeByAnidb.get(id))
      .filter((row): row is AnimapAnimeRow => Boolean(row));

    let malId: number | null = positiveInt(entry.ids?.mal?.[0]);
    if (!malId) {
      for (const a of linkedAnime) {
        const candidate = positiveInt(a.mal_ids?.[0]);
        if (candidate) {
          malId = candidate;
          break;
        }
      }
    }

    let tvdbId: number | null = null;
    let tmdbTvId: number | null = null;
    let tmdbMovieId: number | null = null;

    for (const a of linkedAnime) {
      if (!tvdbId) tvdbId = positiveInt(a.tvdb_id);
      if (!tmdbTvId) tmdbTvId = positiveInt(a.tmdb_tv_id);

      for (const run of a.episodes ?? []) {
        if (!tmdbMovieId && Array.isArray(run.tmdb_movies)) {
          const movieId = positiveInt(run.tmdb_movies[0]);
          if (movieId) tmdbMovieId = movieId;
        }
        if (!tmdbTvId && Array.isArray(run.tmdb_tv)) {
          for (const target of run.tmdb_tv) {
            const showId = positiveInt(target?.show);
            if (showId) {
              tmdbTvId = showId;
              break;
            }
          }
        }
        if (tmdbMovieId && tmdbTvId) break;
      }
    }

    const mediaType =
      typeof entry.type === 'string' && entry.type.trim()
        ? entry.type.trim().toUpperCase()
        : typeof linkedAnime[0]?.type === 'string' && linkedAnime[0].type.trim()
          ? linkedAnime[0].type.trim().toUpperCase()
          : null;

    byAnilist.set(anilistId, {
      anilistId,
      malId,
      anidbId: primaryAnidbId,
      tvdbId,
      tmdbTvId,
      tmdbMovieId,
      mediaType,
    });
  }

  return Array.from(byAnilist.values());
}

export type AnimapSyncResult = {
  skipped: boolean;
  reason?: string;
  sha256: string | null;
  upserted: number;
  version?: number;
};

/**
 * Еженедельная синхронизация датасета `cplieger/animap` в таблицу `anime_id_mappings`.
 * Сначала скачивает 78-байтный `.sha256`; если датасет не менялся, 11.5 МБ JSON не скачивается.
 */
export async function syncAnimapDataset(options?: {
  force?: boolean;
  jsonUrl?: string;
  sha256Url?: string;
}): Promise<AnimapSyncResult> {
  const jsonUrl = options?.jsonUrl ?? process.env.ANIMAP_JSON_URL ?? ANIMAP_DEFAULT_JSON_URL;
  const sha256Url = options?.sha256Url ?? process.env.ANIMAP_SHA256_URL ?? ANIMAP_DEFAULT_SHA256_URL;

  let expectedSha256: string | null = null;
  try {
    const shaRes = await fetch(sha256Url, {
      headers: { Accept: 'text/plain', 'User-Agent': 'AniSync/1.0' },
      signal: AbortSignal.timeout(15_000),
    });
    if (shaRes.ok) {
      expectedSha256 = parseAnimapSha256(await shaRes.text());
    }
  } catch (error) {
    log.warn({ error }, 'Failed to fetch animap.json.sha256');
  }

  if (expectedSha256 && !options?.force) {
    const [latest] = await db
      .select({ sourceHash: animeIdMappings.sourceHash })
      .from(animeIdMappings)
      .orderBy(desc(animeIdMappings.updatedAt))
      .limit(1);

    if (latest?.sourceHash === expectedSha256) {
      log.info({ sha256: expectedSha256 }, 'Animap dataset is already up to date');
      return { skipped: true, reason: 'up_to_date', sha256: expectedSha256, upserted: 0 };
    }
  }

  const res = await fetch(jsonUrl, {
    headers: { Accept: 'application/json', 'User-Agent': 'AniSync/1.0' },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    throw new Error(`Failed to download animap.json: HTTP ${res.status}`);
  }

  const bytes = new Uint8Array(await res.arrayBuffer());
  const actualSha256 = createHash('sha256').update(bytes).digest('hex').toLowerCase();
  if (expectedSha256 && !verifyAnimapSha256(bytes, expectedSha256)) {
    throw new Error(`Animap SHA-256 mismatch: expected ${expectedSha256}, got ${actualSha256}`);
  }

  const payload = JSON.parse(Buffer.from(bytes).toString('utf8')) as AnimapPayload;
  const records = parseAnimapPayload(payload);
  if (records.length === 0) {
    throw new Error('Animap dataset parsed 0 entries — aborting sync');
  }

  const now = new Date();
  const CHUNK_SIZE = 500;
  for (let i = 0; i < records.length; i += CHUNK_SIZE) {
    const chunk = records.slice(i, i + CHUNK_SIZE);
    await db
      .insert(animeIdMappings)
      .values(
        chunk.map((rec) => ({
          anilistId: rec.anilistId,
          malId: rec.malId,
          anidbId: rec.anidbId,
          tvdbId: rec.tvdbId,
          tmdbTvId: rec.tmdbTvId,
          tmdbMovieId: rec.tmdbMovieId,
          mediaType: rec.mediaType,
          sourceHash: actualSha256,
          updatedAt: now,
        })),
      )
      .onConflictDoUpdate({
        target: animeIdMappings.anilistId,
        set: {
          malId: sql`excluded.mal_id`,
          anidbId: sql`excluded.anidb_id`,
          tvdbId: sql`excluded.tvdb_id`,
          tmdbTvId: sql`COALESCE(excluded.tmdb_tv_id, ${animeIdMappings.tmdbTvId})`,
          tmdbMovieId: sql`COALESCE(excluded.tmdb_movie_id, ${animeIdMappings.tmdbMovieId})`,
          mediaType: sql`excluded.media_type`,
          sourceHash: sql`excluded.source_hash`,
          updatedAt: now,
        },
      });
  }

  log.info(
    { upserted: records.length, version: payload.version, sha256: actualSha256 },
    'Animap dataset synced to PostgreSQL',
  );
  return {
    skipped: false,
    sha256: actualSha256,
    upserted: records.length,
    version: payload.version,
  };
}

export async function lookupAnimapByMalId(malId: number): Promise<AnimapMappingRecord | null> {
  if (!Number.isInteger(malId) || malId <= 0) return null;
  try {
    const [row] = await db
      .select()
      .from(animeIdMappings)
      .where(eq(animeIdMappings.malId, malId))
      .limit(1);
    if (!row) return null;
    return {
      anilistId: row.anilistId,
      malId: row.malId ?? null,
      anidbId: row.anidbId ?? null,
      tvdbId: row.tvdbId ?? null,
      tmdbTvId: row.tmdbTvId ?? null,
      tmdbMovieId: row.tmdbMovieId ?? null,
      mediaType: row.mediaType ?? null,
    };
  } catch {
    return null;
  }
}

export async function lookupAnimapAniListIdsByMalIds(malIds: number[]): Promise<Map<number, string>> {
  const result = new Map<number, string>();
  const unique = Array.from(new Set(malIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (unique.length === 0) return result;
  try {
    const rows = await db
      .select({ malId: animeIdMappings.malId, anilistId: animeIdMappings.anilistId })
      .from(animeIdMappings)
      .where(inArray(animeIdMappings.malId, unique));
    for (const row of rows) {
      if (row.malId && row.anilistId && !result.has(row.malId)) {
        result.set(row.malId, String(row.anilistId));
      }
    }
  } catch {
    // ignore in offline/unit-test environments
  }
  return result;
}

export async function lookupAnimapMalIdsByAnilistIds(anilistIds: number[]): Promise<Map<number, number>> {
  const result = new Map<number, number>();
  const unique = Array.from(new Set(anilistIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (unique.length === 0) return result;
  try {
    const rows = await db
      .select({ anilistId: animeIdMappings.anilistId, malId: animeIdMappings.malId })
      .from(animeIdMappings)
      .where(inArray(animeIdMappings.anilistId, unique));
    for (const row of rows) {
      if (row.anilistId && row.malId && !result.has(row.anilistId)) {
        result.set(row.anilistId, row.malId);
      }
    }
  } catch {
    // ignore in offline/unit-test environments
  }
  return result;
}

export async function cacheAnimapTmdbTvId(anilistId: number, tmdbTvId: number): Promise<void> {
  if (!Number.isInteger(anilistId) || anilistId <= 0 || !Number.isInteger(tmdbTvId) || tmdbTvId <= 0) {
    return;
  }
  try {
    await db
      .update(animeIdMappings)
      .set({ tmdbTvId, updatedAt: new Date() })
      .where(eq(animeIdMappings.anilistId, anilistId));
  } catch {
    // ignore
  }
}
