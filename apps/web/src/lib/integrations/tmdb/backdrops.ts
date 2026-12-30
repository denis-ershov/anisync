import { and, eq } from 'drizzle-orm';

import { cacheRead, cacheWrite } from '@/lib/cache/store';
import { env } from '@/lib/config';
import { db, mediaVisualCache } from '@/lib/db';
import {
  cacheAnimapTmdbTvId,
  lookupAnimapByMalId,
} from '@/lib/integrations/animap/client';
import { fetchFanartLogo } from '@/lib/integrations/fanart/client';
import {
  fetchTaizenAnimeArtwork,
  pickBestTaizenArtworkBackdrop,
} from '@/lib/integrations/taizen/client';
import { registerMediaAsset } from '@/lib/media/asset-cache';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('integrations:tmdb:backdrops');

const TMDB_API_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w1280';
const TMDB_LOGO_PNG_BASE = 'https://image.tmdb.org/t/p/w500';
const TMDB_LOGO_ORIG_BASE = 'https://image.tmdb.org/t/p/original';
const BACKDROP_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (L1/Redis)
const BACKDROP_MISS_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const DB_MISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days for empty DB entries
const TVDB_ID_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export type TmdbBackdropImage = {
  file_path: string;
  iso_639_1: string | null;
  width: number;
  height: number;
  aspect_ratio?: number;
  vote_average?: number;
  vote_count?: number;
};

export type MediaVisualAssets = {
  backdropUrl: string | null;
  isCleanBackdrop: boolean;
  logoUrl: string | null;
  logoLang: string | null;
  tmdbId?: number | null;
  mediaType?: 'movie' | 'tv';
};

type TmdbSearchCandidate = {
  id: number;
  name?: string;
  title?: string;
  original_name?: string;
  original_title?: string;
  backdrop_path?: string | null;
  genre_ids?: number[];
  origin_country?: string[];
  original_language?: string;
  popularity?: number;
  first_air_date?: string;
  release_date?: string;
};

function tokenizeTitle(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/**
 * Вычисляет коэффициент совпадения названия кандидата TMDB с запросом (0..1).
 * Защищает от подстановки фонов чужих аниме при поиске по строке.
 */
export function computeTmdbTitleMatchScore(
  query: string,
  candidateNames: Array<string | null | undefined>,
): number {
  const qTokens = tokenizeTitle(query);
  if (qTokens.length === 0) return 0;
  const qNorm = qTokens.join(' ');

  let best = 0;
  for (const cand of candidateNames) {
    const cTokens = tokenizeTitle(cand);
    if (cTokens.length === 0) continue;
    const cNorm = cTokens.join(' ');
    if (cNorm === qNorm) return 1;
    if (cNorm.includes(qNorm) || qNorm.includes(cNorm)) {
      best = Math.max(best, 0.85);
      continue;
    }
    const cSet = new Set(cTokens);
    const matched = qTokens.filter((tok) => cSet.has(tok)).length;
    const ratio = matched / Math.max(qTokens.length, 1);
    best = Math.max(best, ratio);
  }
  return best;
}

/**
 * Выбирает лучший широкий backdrop без текста (`iso_639_1 === null`).
 * Приоритет: textless (`iso_639_1 === null`) -> HD (`width >= 1280`) -> рейтинг/голоса.
 */
export function pickBestCleanBackdrop(
  backdrops: TmdbBackdropImage[] | null | undefined,
): string | null {
  if (!backdrops || backdrops.length === 0) {
    return null;
  }

  const textless = backdrops.filter(
    (img) => Boolean(img?.file_path) && (img.iso_639_1 === null || img.iso_639_1 === ''),
  );
  const pool = textless.length > 0 ? textless : backdrops.filter((img) => Boolean(img?.file_path));
  if (pool.length === 0) {
    return null;
  }

  const sorted = [...pool].sort((a, b) => {
    const aHd = (a.width ?? 0) >= 1280 ? 1 : 0;
    const bHd = (b.width ?? 0) >= 1280 ? 1 : 0;
    if (aHd !== bHd) return bHd - aHd;

    const aVotes = a.vote_count ?? 0;
    const bVotes = b.vote_count ?? 0;
    const aScore = (a.vote_average ?? 0) * Math.min(aVotes, 20);
    const bScore = (b.vote_average ?? 0) * Math.min(bVotes, 20);
    if (aScore !== bScore) return bScore - aScore;

    return (b.width ?? 0) - (a.width ?? 0);
  });

  const best = sorted[0];
  return best?.file_path ? `${TMDB_IMAGE_BASE}${best.file_path}` : null;
}

/**
 * Выбирает лучший backdrop и отмечает, чистый ли он (`iso_639_1 === null`)
 * или содержит вшитый текст (`isCleanBackdrop: false`).
 * Если чистого фона нет, ищет среди предпочтительных языков (`ru` → `en` → любой для кино, `ja` → `en` → любой для аниме).
 */
export function pickBestBackdropWithMeta(
  backdrops: TmdbBackdropImage[] | null | undefined,
  options?: { isAnime?: boolean },
): { url: string | null; isClean: boolean } {
  if (!backdrops || backdrops.length === 0) {
    return { url: null, isClean: true };
  }

  const valid = backdrops.filter((img) => Boolean(img?.file_path));
  if (valid.length === 0) {
    return { url: null, isClean: true };
  }

  const sortPool = (pool: TmdbBackdropImage[]) =>
    [...pool].sort((a, b) => {
      const aHd = (a.width ?? 0) >= 1280 ? 1 : 0;
      const bHd = (b.width ?? 0) >= 1280 ? 1 : 0;
      if (aHd !== bHd) return bHd - aHd;

      const aVotes = a.vote_count ?? 0;
      const bVotes = b.vote_count ?? 0;
      const aScore = (a.vote_average ?? 0) * Math.min(aVotes, 20);
      const bScore = (b.vote_average ?? 0) * Math.min(bVotes, 20);
      if (aScore !== bScore) return bScore - aScore;

      return (b.width ?? 0) - (a.width ?? 0);
    });

  const textless = valid.filter((img) => img.iso_639_1 === null || img.iso_639_1 === '');
  if (textless.length > 0) {
    const best = sortPool(textless)[0];
    return { url: best?.file_path ? `${TMDB_IMAGE_BASE}${best.file_path}` : null, isClean: true };
  }

  const preferredOrder = options?.isAnime ? ['ja', 'en'] : ['ru', 'en'];
  for (const lang of preferredOrder) {
    const byLang = valid.filter((img) => (img.iso_639_1 || '').toLowerCase() === lang);
    if (byLang.length > 0) {
      const best = sortPool(byLang)[0];
      return { url: best?.file_path ? `${TMDB_IMAGE_BASE}${best.file_path}` : null, isClean: false };
    }
  }

  const fallback = sortPool(valid)[0];
  return { url: fallback?.file_path ? `${TMDB_IMAGE_BASE}${fallback.file_path}` : null, isClean: false };
}

/**
 * Выбирает лучший прозрачный логотип из TMDB `logos` по приоритету языков.
 * PNG отдаём через `w500` (быстро и чётко), векторные SVG — через `original`.
 */
export function pickBestTmdbLogo(
  logos: TmdbBackdropImage[] | null | undefined,
  preferredLangs: string[],
): { url: string; lang: string } | null {
  if (!logos || logos.length === 0) return null;

  const valid = logos.filter((img) => Boolean(img?.file_path));
  if (valid.length === 0) return null;

  const sortLogos = (pool: TmdbBackdropImage[]) =>
    [...pool].sort((a, b) => {
      // Предпочитаем горизонтальные логотипы (aspect_ratio >= 1.2) и разумную ширину
      const aWide = (a.aspect_ratio ?? ((a.width || 1) / Math.max(a.height || 1, 1))) >= 1.2 ? 1 : 0;
      const bWide = (b.aspect_ratio ?? ((b.width || 1) / Math.max(b.height || 1, 1))) >= 1.2 ? 1 : 0;
      if (aWide !== bWide) return bWide - aWide;

      const aVotes = a.vote_count ?? 0;
      const bVotes = b.vote_count ?? 0;
      const aScore = (a.vote_average ?? 0) * Math.min(aVotes, 20);
      const bScore = (b.vote_average ?? 0) * Math.min(bVotes, 20);
      if (aScore !== bScore) return bScore - aScore;

      return (b.width ?? 0) - (a.width ?? 0);
    });

  for (const rawLang of preferredLangs) {
    const lang = rawLang.trim().toLowerCase();
    if (!lang) continue;
    const matches = valid.filter((img) => (img.iso_639_1 || '').toLowerCase() === lang);
    if (matches.length > 0) {
      const best = sortLogos(matches)[0];
      if (best?.file_path) {
        const isSvg = best.file_path.toLowerCase().endsWith('.svg');
        return {
          url: `${isSvg ? TMDB_LOGO_ORIG_BASE : TMDB_LOGO_PNG_BASE}${best.file_path}`,
          lang,
        };
      }
    }
  }

  return null;
}

async function resolveTvdbIdFromTmdb(tmdbId: number): Promise<number | null> {
  const cacheKey = `tmdb:tvdb_id:${tmdbId}:v1`;
  const cached = await cacheRead<{ tvdbId: number | null }>(cacheKey);
  if (cached) return cached.tvdbId;

  const data = await fetchTmdbJson<{ tvdb_id?: number | null }>(`/tv/${tmdbId}/external_ids`);
  const tvdbId =
    data?.tvdb_id && Number.isFinite(data.tvdb_id) && data.tvdb_id > 0
      ? Math.trunc(data.tvdb_id)
      : null;

  await cacheWrite(cacheKey, { tvdbId }, tvdbId ? TVDB_ID_CACHE_TTL_MS : BACKDROP_MISS_TTL_MS);
  return tvdbId;
}

/**
 * Генерирует упорядоченный список поисковых вариантов названия для TMDB:
 * 1) исходное название (без лишних пробелов);
 * 2) без суффиксов сезона/части (`3rd Season`, `Season 2`, `Part 2`, `Cour 2`, `2 сезон`, `II`, конечной цифры);
 * 3) основная часть до двоеточия/тире (часто спасает для длинных ранобэ-названий).
 */
export function buildTmdbSearchQueries(rawTitles: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const push = (value: string) => {
    const cleaned = value.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 2) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(cleaned);
  };

  for (const raw of rawTitles) {
    if (!raw) continue;
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    if (trimmed.length < 2) continue;

    // Сначала вариант без суффикса сезона (TMDB хранит сериал под базовым названием)
    const strippedSeason = trimmed
      .replace(/\s*[:\-–—]?\s*(\d+(?:st|nd|rd|th)\s+season|season\s+\d+|part\s+\d+|cour\s+\d+|the\s+final\s+season|\d+\s+сезон|сезон\s+\d+|часть\s+\d+)\s*$/gi, '')
      .replace(/\s+(?:II|III|IV|V|VI)$/g, '')
      .replace(/\s+\d{1,2}$/g, '')
      .trim();

    if (strippedSeason.length >= 2 && strippedSeason !== trimmed) {
      push(strippedSeason);
    }
    push(trimmed);

    // Если есть двоеточие и до него осмысленная часть (≥ 4 символов), добавляем её как fallback
    const colonIdx = strippedSeason.indexOf(':');
    if (colonIdx >= 4) {
      push(strippedSeason.slice(0, colonIdx));
    }
  }

  return out.slice(0, 6);
}

function pickBestSearchCandidate(
  results: TmdbSearchCandidate[] | undefined,
  options?: { isAnime?: boolean; year?: number | null; query?: string },
): TmdbSearchCandidate | null {
  if (!results || results.length === 0) return null;

  const isAnime = Boolean(options?.isAnime);
  const year = options?.year ?? null;
  const query = options?.query ?? '';

  const scored = results
    .map((item, idx) => {
      const titleMatch = query
        ? computeTmdbTitleMatchScore(query, [
            item.name,
            item.title,
            item.original_name,
            item.original_title,
          ])
        : 1;

      // Для аниме отсекаем явные ложные совпадения с чужими сериалами
      if (isAnime && query && titleMatch < 0.45) {
        return null;
      }

      let score = titleMatch * 60;
      if (item.backdrop_path) score += 20;
      if (isAnime) {
        if (item.genre_ids?.includes(16)) score += 35; // Animation
        if (item.origin_country?.includes('JP') || item.original_language === 'ja') score += 25;
      }
      if (year) {
        const dateStr = item.first_air_date || item.release_date || '';
        const itemYear = Number.parseInt(dateStr.slice(0, 4), 10);
        if (Number.isFinite(itemYear)) {
          const diff = Math.abs(itemYear - year);
          if (diff === 0) score += 15;
          else if (diff <= 4) score += 8;
        }
      }
      score += Math.max(0, 8 - idx * 2);
      score += Math.min(8, (item.popularity ?? 0) / 25);
      return { item, score };
    })
    .filter((x): x is { item: TmdbSearchCandidate; score: number } => x !== null);

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.item ?? null;
}

async function fetchTmdbJson<T>(path: string, params: Record<string, string> = {}): Promise<T | null> {
  const key = env.TMDB_API_KEY;
  if (!key) return null;

  const url = new URL(`${TMDB_API_BASE}${path}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }

  try {
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch (error) {
    log.warn({ path, error }, 'TMDB backdrop fetch failed');
    return null;
  }
}

async function readVisualCacheFromDb(
  entityType: string,
  entityKey: string,
): Promise<MediaVisualAssets | null> {
  try {
    const [row] = await db
      .select()
      .from(mediaVisualCache)
      .where(
        and(
          eq(mediaVisualCache.entityType, entityType),
          eq(mediaVisualCache.entityKey, entityKey),
        ),
      )
      .limit(1);
    if (!row) return null;
    const hasHit = Boolean(row.backdropUrl || row.logoUrl);
    if (!hasHit && Date.now() - row.updatedAt.getTime() > DB_MISS_TTL_MS) {
      return null;
    }
    return {
      backdropUrl: row.backdropUrl ?? null,
      isCleanBackdrop: row.isCleanBackdrop,
      logoUrl: row.logoUrl ?? null,
      logoLang: row.logoLang ?? null,
      tmdbId: row.tmdbId ?? null,
      mediaType:
        row.mediaType === 'movie' || row.mediaType === 'tv' ? row.mediaType : undefined,
    };
  } catch {
    return null;
  }
}

async function localizeVisualAssets(visuals: MediaVisualAssets): Promise<MediaVisualAssets> {
  const [localBackdrop, localLogo] = await Promise.all([
    visuals.backdropUrl ? registerMediaAsset(visuals.backdropUrl, 'backdrop') : Promise.resolve(null),
    visuals.logoUrl ? registerMediaAsset(visuals.logoUrl, 'logo') : Promise.resolve(null),
  ]);
  return {
    ...visuals,
    backdropUrl: localBackdrop ?? visuals.backdropUrl,
    logoUrl: localLogo ?? visuals.logoUrl,
  };
}

async function writeVisualCacheToDb(
  entityType: string,
  entityKey: string,
  visuals: MediaVisualAssets,
): Promise<void> {
  try {
    await db
      .insert(mediaVisualCache)
      .values({
        entityType,
        entityKey,
        backdropUrl: visuals.backdropUrl,
        isCleanBackdrop: visuals.isCleanBackdrop,
        logoUrl: visuals.logoUrl,
        logoLang: visuals.logoLang,
        tmdbId: visuals.tmdbId ?? null,
        mediaType: visuals.mediaType ?? null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [mediaVisualCache.entityType, mediaVisualCache.entityKey],
        set: {
          backdropUrl: visuals.backdropUrl,
          isCleanBackdrop: visuals.isCleanBackdrop,
          logoUrl: visuals.logoUrl,
          logoLang: visuals.logoLang,
          tmdbId: visuals.tmdbId ?? null,
          mediaType: visuals.mediaType ?? null,
          updatedAt: new Date(),
        },
      });
  } catch {
    // ignore DB cache write failures in isolated/offline environments
  }
}

/**
 * Каскадное разрешение backdrop + прозрачного логотипа по точному `tmdbId`:
 * - Фон: приоритет чистого textless (`iso_639_1 === null`); если нет — fallback с `isCleanBackdrop: false`.
 * - Логотип (только если `isCleanBackdrop === true`):
 *   - Фильмы/сериалы: `TMDB (ru)` → `Fanart.tv (ru)` → `TMDB (en)` → `Fanart.tv (en)` → `null`.
 *   - Аниме: `TMDB (ja/orig)` → `TMDB (en)` → `Fanart.tv (ja/en)` → `null`.
 */
export async function resolveMediaVisualsByTmdbId(
  mediaType: 'movie' | 'tv',
  tmdbId: number,
  options?: { isAnime?: boolean; originalLanguage?: string | null; forceRefresh?: boolean },
): Promise<MediaVisualAssets> {
  if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
    return { backdropUrl: null, isCleanBackdrop: true, logoUrl: null, logoLang: null };
  }

  const isAnime = Boolean(options?.isAnime);
  const origLang = (options?.originalLanguage || '').trim().toLowerCase() || (isAnime ? 'ja' : '');
  const dbType = `tmdb_${mediaType}${isAnime ? '_anime' : ''}`;
  const dbKey = `${Math.trunc(tmdbId)}:${origLang || 'def'}`;
  const cacheKey = `media:visuals:${mediaType}:${Math.trunc(tmdbId)}:${isAnime ? 'anime' : 'std'}:${origLang || 'def'}:v2`;

  if (!options?.forceRefresh) {
    const cached = await cacheRead<MediaVisualAssets>(cacheKey);
    if (cached) {
      return cached;
    }
    const dbCached = await readVisualCacheFromDb(dbType, dbKey);
    if (dbCached) {
      await cacheWrite(
        cacheKey,
        dbCached,
        dbCached.backdropUrl || dbCached.logoUrl ? BACKDROP_CACHE_TTL_MS : BACKDROP_MISS_TTL_MS,
      );
      return dbCached;
    }
  }

  const includeLangs = Array.from(
    new Set(['ru', 'en', 'ja', ...(origLang ? [origLang] : []), 'null']),
  ).join(',');

  const data = await fetchTmdbJson<{
    backdrops?: TmdbBackdropImage[];
    logos?: TmdbBackdropImage[];
  }>(`/${mediaType}/${Math.trunc(tmdbId)}/images`, {
    include_image_language: includeLangs,
  });

  const pickedBackdrop = pickBestBackdropWithMeta(data?.backdrops, { isAnime });
  let logoUrl: string | null = null;
  let logoLang: string | null = null;

  if (pickedBackdrop.isClean) {
    const fetchFanartWithLangs = async (langs: string[]) => {
      if (!env.FANART_TV_API_KEY) return null;
      if (mediaType === 'movie') {
        return fetchFanartLogo({ mediaType: 'movie', tmdbId, preferredLangs: langs });
      }
      const tvdbId = await resolveTvdbIdFromTmdb(Math.trunc(tmdbId));
      if (!tvdbId) return null;
      return fetchFanartLogo({ mediaType: 'tv', tvdbId, preferredLangs: langs });
    };

    if (isAnime) {
      const animeLangs = Array.from(new Set([origLang || 'ja', 'ja', 'en'].filter(Boolean)));
      const tmdbLogo = pickBestTmdbLogo(data?.logos, animeLangs);
      if (tmdbLogo) {
        logoUrl = tmdbLogo.url;
        logoLang = tmdbLogo.lang;
      } else {
        const fanartLogo = await fetchFanartWithLangs(animeLangs);
        if (fanartLogo) {
          logoUrl = fanartLogo.url;
          logoLang = fanartLogo.lang;
        }
      }
    } else {
      // Фильмы и сериалы: сначала RU (TMDB -> Fanart.tv), затем EN (TMDB -> Fanart.tv)
      const tmdbRu = pickBestTmdbLogo(data?.logos, ['ru']);
      if (tmdbRu) {
        logoUrl = tmdbRu.url;
        logoLang = tmdbRu.lang;
      } else {
        const fanartRu = await fetchFanartWithLangs(['ru']);
        if (fanartRu) {
          logoUrl = fanartRu.url;
          logoLang = fanartRu.lang;
        } else {
          const tmdbEn = pickBestTmdbLogo(data?.logos, ['en']);
          if (tmdbEn) {
            logoUrl = tmdbEn.url;
            logoLang = tmdbEn.lang;
          } else {
            const fanartEn = await fetchFanartWithLangs(['en']);
            if (fanartEn) {
              logoUrl = fanartEn.url;
              logoLang = fanartEn.lang;
            }
          }
        }
      }
    }
  }

  const result = await localizeVisualAssets({
    backdropUrl: pickedBackdrop.url,
    isCleanBackdrop: pickedBackdrop.isClean,
    logoUrl,
    logoLang,
    tmdbId: Math.trunc(tmdbId),
    mediaType,
  });

  await writeVisualCacheToDb(dbType, dbKey, result);
  await cacheWrite(
    cacheKey,
    result,
    result.backdropUrl || result.logoUrl ? BACKDROP_CACHE_TTL_MS : BACKDROP_MISS_TTL_MS,
  );
  return result;
}

export async function resolveCleanBackdropByTmdbId(
  mediaType: 'movie' | 'tv',
  tmdbId: number,
): Promise<string | null> {
  const visuals = await resolveMediaVisualsByTmdbId(mediaType, tmdbId);
  return visuals.backdropUrl;
}

export async function resolveMediaVisualsByTitle(
  title: string,
  options?: {
    altTitles?: Array<string | null | undefined>;
    year?: number | null;
    mediaType?: 'tv' | 'movie';
    isAnime?: boolean;
    forceRefresh?: boolean;
  },
): Promise<MediaVisualAssets> {
  const queries = buildTmdbSearchQueries([title, ...(options?.altTitles ?? [])]);
  if (queries.length === 0) {
    return { backdropUrl: null, isCleanBackdrop: true, logoUrl: null, logoLang: null };
  }

  const mediaType = options?.mediaType ?? 'tv';
  const year = options?.year && Number.isFinite(options.year) ? Math.floor(options.year) : null;
  const isAnime = Boolean(options?.isAnime);
  const dbType = `title_${mediaType}${isAnime ? '_anime' : ''}`;
  const dbKey = `${queries.join('|').toLowerCase()}:${year ?? 'any'}`.slice(0, 240);
  const cacheKey = `media:visuals:q:${mediaType}:${isAnime ? 'anime' : 'std'}:${queries.join('|').toLowerCase()}:${year ?? 'any'}:v2`;

  if (!options?.forceRefresh) {
    const cached = await cacheRead<MediaVisualAssets>(cacheKey);
    if (cached) {
      return cached;
    }
    const dbCached = await readVisualCacheFromDb(dbType, dbKey);
    if (dbCached) {
      await cacheWrite(
        cacheKey,
        dbCached,
        dbCached.backdropUrl || dbCached.logoUrl ? BACKDROP_CACHE_TTL_MS : BACKDROP_MISS_TTL_MS,
      );
      return dbCached;
    }
  }

  const typesToTry: Array<'tv' | 'movie'> = mediaType === 'movie' ? ['movie', 'tv'] : ['tv', 'movie'];

  for (const query of queries) {
    for (const currentType of typesToTry) {
      const searchRes = await fetchTmdbJson<{
        results?: TmdbSearchCandidate[];
      }>(`/search/${currentType}`, {
        query,
        include_adult: 'false',
        language: 'en-US',
      });

      const best = pickBestSearchCandidate(searchRes?.results, { isAnime, year, query });
      if (!best?.id) continue;

      const visuals = await resolveMediaVisualsByTmdbId(currentType, best.id, {
        isAnime,
        originalLanguage: best.original_language ?? null,
        forceRefresh: options?.forceRefresh,
      });

      const fallbackBackdrop =
        !visuals.backdropUrl && best.backdrop_path
          ? await registerMediaAsset(`${TMDB_IMAGE_BASE}${best.backdrop_path}`, 'backdrop')
          : null;
      const resolvedBackdrop = visuals.backdropUrl ?? fallbackBackdrop;

      if (resolvedBackdrop || visuals.logoUrl) {
        const result: MediaVisualAssets = {
          ...visuals,
          backdropUrl: resolvedBackdrop,
          tmdbId: best.id,
          mediaType: currentType,
        };
        await writeVisualCacheToDb(dbType, dbKey, result);
        await cacheWrite(cacheKey, result, BACKDROP_CACHE_TTL_MS);
        return result;
      }
    }
  }

  const empty: MediaVisualAssets = {
    backdropUrl: null,
    isCleanBackdrop: true,
    logoUrl: null,
    logoLang: null,
  };
  await writeVisualCacheToDb(dbType, dbKey, empty);
  await cacheWrite(cacheKey, empty, BACKDROP_MISS_TTL_MS);
  return empty;
}

export async function resolveCleanBackdropByTitle(
  title: string,
  options?: {
    altTitles?: Array<string | null | undefined>;
    year?: number | null;
    mediaType?: 'tv' | 'movie';
    isAnime?: boolean;
  },
): Promise<string | null> {
  const visuals = await resolveMediaVisualsByTitle(title, options);
  return visuals.backdropUrl;
}

async function resolveTmdbTvIdByTvdbId(tvdbId: number): Promise<number | null> {
  const data = await fetchTmdbJson<{
    tv_results?: Array<{ id?: number }>;
  }>(`/find/${Math.trunc(tvdbId)}`, { external_source: 'tvdb_id' });
  const id = data?.tv_results?.[0]?.id;
  return id && Number.isFinite(id) && id > 0 ? Math.trunc(id) : null;
}

/**
 * Каскадное разрешение 16:9 фона и оригинального логотипа для аниме:
 * 0) Локальный датасет `animap` (`anime_id_mappings`) по `malId` → `tmdbMovieId` / `tmdbTvId` / `tvdbId → TMDB /find`;
 * 1) Taizen по `malId` → точный `tmdbId` → TMDB textless 16:9 backdrop + JA/EN logo (+ Fanart.tv);
 * 2) Taizen `artwork` (`SHOW4KBACKGROUND` / `SHOWBACKGROUND` без текста) + логотип из TMDB если найден;
 * 3) Taizen `bannerImage`;
 * 4) Fallback: строгий поиск TMDB по названию (с проверкой совпадения токенов названия).
 */
export async function resolveAnimeMediaVisuals(options: {
  malId?: number | null;
  title?: string | null;
  altTitles?: Array<string | null | undefined>;
  year?: number | null;
  mediaType?: 'tv' | 'movie';
  forceRefresh?: boolean;
}): Promise<MediaVisualAssets> {
  const malId =
    options.malId && Number.isFinite(options.malId) && options.malId > 0
      ? Math.trunc(options.malId)
      : null;

  if (malId) {
    const dbType = 'mal_anime';
    const dbKey = String(malId);
    const malCacheKey = `anime:visuals:mal:${malId}:v2`;
    if (!options.forceRefresh) {
      const cached = await cacheRead<MediaVisualAssets>(malCacheKey);
      if (cached) {
        return cached;
      }
      const dbCached = await readVisualCacheFromDb(dbType, dbKey);
      if (dbCached) {
        await cacheWrite(
          malCacheKey,
          dbCached,
          dbCached.backdropUrl || dbCached.logoUrl ? BACKDROP_CACHE_TTL_MS : BACKDROP_MISS_TTL_MS,
        );
        return dbCached;
      }
    }

    // 0. Локальный кросс-ID маппинг из cplieger/animap (быстро, без внешнего Taizen API)
    const animap = await lookupAnimapByMalId(malId);
    if (animap) {
      const animapRefs: Array<{ type: 'tv' | 'movie'; id: number }> = [];
      const isMovie = options.mediaType === 'movie' || animap.mediaType === 'MOVIE';
      let resolvedTmdbTvId = animap.tmdbTvId;
      if (!resolvedTmdbTvId && !isMovie && animap.tvdbId) {
        resolvedTmdbTvId = await resolveTmdbTvIdByTvdbId(animap.tvdbId);
        if (resolvedTmdbTvId) {
          void cacheAnimapTmdbTvId(animap.anilistId, resolvedTmdbTvId);
        }
      }
      if (isMovie) {
        if (animap.tmdbMovieId) animapRefs.push({ type: 'movie', id: animap.tmdbMovieId });
        if (resolvedTmdbTvId) animapRefs.push({ type: 'tv', id: resolvedTmdbTvId });
      } else {
        if (resolvedTmdbTvId) animapRefs.push({ type: 'tv', id: resolvedTmdbTvId });
        if (animap.tmdbMovieId) animapRefs.push({ type: 'movie', id: animap.tmdbMovieId });
      }
      for (const ref of animapRefs) {
        const visuals = await resolveMediaVisualsByTmdbId(ref.type, ref.id, {
          isAnime: true,
          originalLanguage: 'ja',
          forceRefresh: options.forceRefresh,
        });
        if (visuals.backdropUrl) {
          await writeVisualCacheToDb(dbType, dbKey, visuals);
          await cacheWrite(malCacheKey, visuals, BACKDROP_CACHE_TTL_MS);
          return visuals;
        }
      }
    }

    const taizen = await fetchTaizenAnimeArtwork(malId);
    let bestLogo: { url: string | null; lang: string | null; tmdbId?: number | null; mediaType?: 'movie' | 'tv' } = {
      url: null,
      lang: null,
    };

    if (taizen) {
      const primaryTmdb: Array<{ type: 'tv' | 'movie'; id: number }> = [];
      if (options.mediaType === 'movie') {
        if (taizen.tmdbMovieId) primaryTmdb.push({ type: 'movie', id: taizen.tmdbMovieId });
        if (taizen.tmdbTvId) primaryTmdb.push({ type: 'tv', id: taizen.tmdbTvId });
      } else {
        if (taizen.tmdbTvId) primaryTmdb.push({ type: 'tv', id: taizen.tmdbTvId });
        if (taizen.tmdbMovieId) primaryTmdb.push({ type: 'movie', id: taizen.tmdbMovieId });
      }

      for (const ref of primaryTmdb) {
        const visuals = await resolveMediaVisualsByTmdbId(ref.type, ref.id, {
          isAnime: true,
          originalLanguage: 'ja',
          forceRefresh: options.forceRefresh,
        });
        if (!bestLogo.url && visuals.logoUrl) {
          bestLogo = {
            url: visuals.logoUrl,
            lang: visuals.logoLang,
            tmdbId: ref.id,
            mediaType: ref.type,
          };
        }
        if (visuals.backdropUrl) {
          await writeVisualCacheToDb(dbType, dbKey, visuals);
          await cacheWrite(malCacheKey, visuals, BACKDROP_CACHE_TTL_MS);
          return visuals;
        }
      }

      const taizenArt = pickBestTaizenArtworkBackdrop(taizen.artwork);
      if (taizenArt) {
        const result = await localizeVisualAssets({
          backdropUrl: taizenArt,
          isCleanBackdrop: true,
          logoUrl: bestLogo.url,
          logoLang: bestLogo.lang,
          tmdbId: bestLogo.tmdbId,
          mediaType: bestLogo.mediaType,
        });
        await writeVisualCacheToDb(dbType, dbKey, result);
        await cacheWrite(malCacheKey, result, BACKDROP_CACHE_TTL_MS);
        return result;
      }

      if (taizen.bannerImage) {
        const result = await localizeVisualAssets({
          backdropUrl: taizen.bannerImage,
          isCleanBackdrop: true,
          logoUrl: bestLogo.url,
          logoLang: bestLogo.lang,
          tmdbId: bestLogo.tmdbId,
          mediaType: bestLogo.mediaType,
        });
        await writeVisualCacheToDb(dbType, dbKey, result);
        await cacheWrite(malCacheKey, result, BACKDROP_CACHE_TTL_MS);
        return result;
      }
    }

    const fallback = options.title
      ? await resolveMediaVisualsByTitle(options.title, {
          altTitles: options.altTitles,
          year: options.year,
          mediaType: options.mediaType,
          isAnime: true,
          forceRefresh: options.forceRefresh,
        })
      : { backdropUrl: null, isCleanBackdrop: true, logoUrl: null, logoLang: null };

    await writeVisualCacheToDb(dbType, dbKey, fallback);
    await cacheWrite(
      malCacheKey,
      fallback,
      fallback.backdropUrl || fallback.logoUrl ? BACKDROP_CACHE_TTL_MS : BACKDROP_MISS_TTL_MS,
    );
    return fallback;
  }

  if (!options.title) {
    return { backdropUrl: null, isCleanBackdrop: true, logoUrl: null, logoLang: null };
  }
  return resolveMediaVisualsByTitle(options.title, {
    altTitles: options.altTitles,
    year: options.year,
    mediaType: options.mediaType,
    isAnime: true,
    forceRefresh: options.forceRefresh,
  });
}

export async function resolveCleanAnimeBackdrop(options: {
  malId?: number | null;
  title?: string | null;
  altTitles?: Array<string | null | undefined>;
  year?: number | null;
  mediaType?: 'tv' | 'movie';
}): Promise<string | null> {
  const visuals = await resolveAnimeMediaVisuals(options);
  return visuals.backdropUrl;
}
