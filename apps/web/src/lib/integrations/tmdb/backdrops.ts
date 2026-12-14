import { cacheRead, cacheWrite } from '@/lib/cache/store';
import { env } from '@/lib/config';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('integrations:tmdb:backdrops');

const TMDB_API_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w1280';
const BACKDROP_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const BACKDROP_MISS_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export type TmdbBackdropImage = {
  file_path: string;
  iso_639_1: string | null;
  width: number;
  height: number;
  aspect_ratio?: number;
  vote_average?: number;
  vote_count?: number;
};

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

  const cacheKey = `tmdb:clean_backdrop:${mediaType}:${tmdbId}:v1`;
  const cached = await cacheRead<{ url: string | null }>(cacheKey);
  if (cached) {
    return cached.url;
  }

  const data = await fetchTmdbJson<{ backdrops?: TmdbBackdropImage[] }>(
    `/${mediaType}/${tmdbId}/images`,
    { include_image_language: 'null' },
  );

  const url = pickBestCleanBackdrop(data?.backdrops);
  await cacheWrite(cacheKey, { url }, url ? BACKDROP_CACHE_TTL_MS : BACKDROP_MISS_TTL_MS);
  return url;
}

export async function resolveCleanBackdropByTitle(
  title: string,
  options?: { year?: number | null; mediaType?: 'tv' | 'movie' },
): Promise<string | null> {
  const cleaned = title.trim();
  if (cleaned.length < 2) return null;

  const mediaType = options?.mediaType ?? 'tv';
  const year = options?.year && Number.isFinite(options.year) ? Math.floor(options.year) : null;
  const cacheKey = `tmdb:clean_backdrop:q:${mediaType}:${cleaned.toLowerCase()}:${year ?? 'any'}:v1`;

  const cached = await cacheRead<{ url: string | null }>(cacheKey);
  if (cached) {
    return cached.url;
  }

  const searchParams: Record<string, string> = {
    query: cleaned,
    include_adult: 'false',
    language: 'en-US',
  };
  if (year) {
    searchParams[mediaType === 'tv' ? 'first_air_date_year' : 'year'] = String(year);
  }

  const searchRes = await fetchTmdbJson<{
    results?: Array<{ id: number; backdrop_path?: string | null }>;
  }>(`/search/${mediaType}`, searchParams);

  const first = searchRes?.results?.[0];
  if (!first?.id) {
    await cacheWrite(cacheKey, { url: null }, BACKDROP_MISS_TTL_MS);
    return null;
  }

  const cleanUrl =
    (await resolveCleanBackdropByTmdbId(mediaType, first.id)) ??
    (first.backdrop_path ? `${TMDB_IMAGE_BASE}${first.backdrop_path}` : null);

  await cacheWrite(cacheKey, { url: cleanUrl }, cleanUrl ? BACKDROP_CACHE_TTL_MS : BACKDROP_MISS_TTL_MS);
  return cleanUrl;
}
