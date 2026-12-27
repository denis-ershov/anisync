import { cacheRead, cacheWrite } from '@/lib/cache/store';
import { env } from '@/lib/config';
import {
  fetchTaizenAnimeArtwork,
  pickBestTaizenArtworkBackdrop,
} from '@/lib/integrations/taizen/client';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('integrations:tmdb:backdrops');

const TMDB_API_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w1280';
const BACKDROP_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const BACKDROP_MISS_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

export type TmdbBackdropImage = {
  file_path: string;
  iso_639_1: string | null;
  width: number;
  height: number;
  aspect_ratio?: number;
  vote_average?: number;
  vote_count?: number;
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

export async function resolveCleanBackdropByTmdbId(
  mediaType: 'movie' | 'tv',
  tmdbId: number,
): Promise<string | null> {
  if (!Number.isFinite(tmdbId) || tmdbId <= 0) return null;

  const cacheKey = `tmdb:clean_backdrop:${mediaType}:${tmdbId}:v2`;
  const cached = await cacheRead<{ url: string | null }>(cacheKey);
  if (cached) {
    return cached.url;
  }

  const data = await fetchTmdbJson<{ backdrops?: TmdbBackdropImage[] }>(
    `/${mediaType}/${tmdbId}/images`,
    { include_image_language: 'null,en' },
  );

  const url = pickBestCleanBackdrop(data?.backdrops);
  await cacheWrite(cacheKey, { url }, url ? BACKDROP_CACHE_TTL_MS : BACKDROP_MISS_TTL_MS);
  return url;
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
  const queries = buildTmdbSearchQueries([title, ...(options?.altTitles ?? [])]);
  if (queries.length === 0) return null;

  const mediaType = options?.mediaType ?? 'tv';
  const year = options?.year && Number.isFinite(options.year) ? Math.floor(options.year) : null;
  const isAnime = Boolean(options?.isAnime);
  const cacheKey = `tmdb:clean_backdrop:q:${mediaType}:${isAnime ? 'anime' : 'std'}:${queries.join('|').toLowerCase()}:${year ?? 'any'}:v2`;

  const cached = await cacheRead<{ url: string | null }>(cacheKey);
  if (cached) {
    return cached.url;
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

      const cleanUrl =
        (await resolveCleanBackdropByTmdbId(currentType, best.id)) ??
        (best.backdrop_path ? `${TMDB_IMAGE_BASE}${best.backdrop_path}` : null);

      if (cleanUrl) {
        await cacheWrite(cacheKey, { url: cleanUrl }, BACKDROP_CACHE_TTL_MS);
        return cleanUrl;
      }
    }
  }

  await cacheWrite(cacheKey, { url: null }, BACKDROP_MISS_TTL_MS);
  return null;
}

/**
 * Каскадное разрешение чистого 16:9 фона для аниме:
 * 1) Taizen по `malId` → точный `tmdbId` (`theMovieDbTv` / `theMovieDbMovie`) → TMDB textless 16:9 backdrop;
 * 2) Taizen `artwork` (`SHOW4KBACKGROUND` / `SHOWBACKGROUND` без текста);
 * 3) Taizen `bannerImage`;
 * 4) Fallback: строгий поиск TMDB по названию (с проверкой совпадения токенов названия).
 */
export async function resolveCleanAnimeBackdrop(options: {
  malId?: number | null;
  title?: string | null;
  altTitles?: Array<string | null | undefined>;
  year?: number | null;
  mediaType?: 'tv' | 'movie';
}): Promise<string | null> {
  const malId = options.malId && Number.isFinite(options.malId) && options.malId > 0
    ? Math.trunc(options.malId)
    : null;

  if (malId) {
    const malCacheKey = `anime:clean_backdrop:mal:${malId}:v1`;
    const cached = await cacheRead<{ url: string | null }>(malCacheKey);
    if (cached) {
      return cached.url;
    }

    const taizen = await fetchTaizenAnimeArtwork(malId);
    if (taizen) {
      // 1. Точный TMDB ID (приоритет movie если явно movie или нет tv)
      const primaryTmdb: Array<{ type: 'tv' | 'movie'; id: number }> = [];
      if (options.mediaType === 'movie') {
        if (taizen.tmdbMovieId) primaryTmdb.push({ type: 'movie', id: taizen.tmdbMovieId });
        if (taizen.tmdbTvId) primaryTmdb.push({ type: 'tv', id: taizen.tmdbTvId });
      } else {
        if (taizen.tmdbTvId) primaryTmdb.push({ type: 'tv', id: taizen.tmdbTvId });
        if (taizen.tmdbMovieId) primaryTmdb.push({ type: 'movie', id: taizen.tmdbMovieId });
      }

      for (const ref of primaryTmdb) {
        const tmdbUrl = await resolveCleanBackdropByTmdbId(ref.type, ref.id);
        if (tmdbUrl) {
          await cacheWrite(malCacheKey, { url: tmdbUrl }, BACKDROP_CACHE_TTL_MS);
          return tmdbUrl;
        }
      }

      // 2. 4K/HD textless фон из Taizen artwork
      const taizenArt = pickBestTaizenArtworkBackdrop(taizen.artwork);
      if (taizenArt) {
        await cacheWrite(malCacheKey, { url: taizenArt }, BACKDROP_CACHE_TTL_MS);
        return taizenArt;
      }

      // 3. Широкий баннер Taizen
      if (taizen.bannerImage) {
        await cacheWrite(malCacheKey, { url: taizen.bannerImage }, BACKDROP_CACHE_TTL_MS);
        return taizen.bannerImage;
      }
    }

    // 4. Fallback по названию со строгой проверкой совпадения
    const fallbackUrl = options.title
      ? await resolveCleanBackdropByTitle(options.title, {
          altTitles: options.altTitles,
          year: options.year,
          mediaType: options.mediaType,
          isAnime: true,
        })
      : null;

    await cacheWrite(
      malCacheKey,
      { url: fallbackUrl },
      fallbackUrl ? BACKDROP_CACHE_TTL_MS : BACKDROP_MISS_TTL_MS,
    );
    return fallbackUrl;
  }

  if (!options.title) return null;
  return resolveCleanBackdropByTitle(options.title, {
    altTitles: options.altTitles,
    year: options.year,
    mediaType: options.mediaType,
    isAnime: true,
  });
}
