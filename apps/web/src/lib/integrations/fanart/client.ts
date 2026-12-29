import { cacheRead, cacheWrite } from '@/lib/cache/store';
import { env } from '@/lib/config';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('integrations:fanart');

const FANART_API_BASE = 'https://webservice.fanart.tv/v3';
const FANART_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const FANART_MISS_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

export type FanartImageItem = {
  id?: string;
  url?: string;
  lang?: string;
  likes?: string | number;
};

type FanartMovieResponse = {
  hdmovielogo?: FanartImageItem[];
  movielogo?: FanartImageItem[];
};

type FanartTvResponse = {
  hdtvlogo?: FanartImageItem[];
  clearlogo?: FanartImageItem[];
};

export type FanartLogoResult = {
  url: string;
  lang: string;
};

function normalizeLang(lang?: string | null): string {
  return (lang || '').trim().toLowerCase();
}

function parseLikes(likes?: string | number): number {
  const n = typeof likes === 'number' ? likes : Number.parseInt(String(likes ?? '0'), 10);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Выбирает лучший прозрачный логотип из массивов Fanart.tv по приоритету языков.
 * Сначала проверяет HD-логотипы (`hdmovielogo`/`hdtvlogo`), затем обычные (`movielogo`/`clearlogo`).
 */
export function pickBestFanartLogo(
  groups: Array<FanartImageItem[] | undefined>,
  preferredLangs: string[],
): FanartLogoResult | null {
  const normalizedPreferred = preferredLangs.map(normalizeLang).filter(Boolean);
  if (normalizedPreferred.length === 0) return null;

  for (const targetLang of normalizedPreferred) {
    for (const group of groups) {
      if (!Array.isArray(group) || group.length === 0) continue;
      const matches = group
        .filter((item) => Boolean(item?.url) && normalizeLang(item.lang) === targetLang)
        .sort((a, b) => parseLikes(b.likes) - parseLikes(a.likes));
      const best = matches[0];
      if (best?.url) {
        return {
          url: best.url.replace(/^http:\/\//i, 'https://'),
          lang: targetLang,
        };
      }
    }
  }

  return null;
}

/**
 * Запрашивает прозрачный логотип из Fanart.tv v3.
 * - Для фильмов используется `tmdbId` (`/v3/movies/{tmdbId}`).
 * - Для сериалов используется `tvdbId` (`/v3/tv/{tvdbId}`).
 */
export async function fetchFanartLogo(options: {
  mediaType: 'movie' | 'tv';
  tmdbId?: number | null;
  tvdbId?: number | null;
  preferredLangs: string[];
}): Promise<FanartLogoResult | null> {
  const apiKey = env.FANART_TV_API_KEY;
  if (!apiKey) return null;

  const id = options.mediaType === 'movie' ? options.tmdbId : options.tvdbId;
  if (!id || !Number.isFinite(id) || id <= 0) return null;

  const langsKey = options.preferredLangs.map(normalizeLang).filter(Boolean).join(',');
  if (!langsKey) return null;

  const cacheKey = `fanart:logo:${options.mediaType}:${Math.trunc(id)}:${langsKey}:v1`;
  const cached = await cacheRead<{ result: FanartLogoResult | null }>(cacheKey);
  if (cached) {
    return cached.result;
  }

  const endpoint =
    options.mediaType === 'movie'
      ? `${FANART_API_BASE}/movies/${Math.trunc(id)}`
      : `${FANART_API_BASE}/tv/${Math.trunc(id)}`;

  try {
    const url = new URL(endpoint);
    url.searchParams.set('api_key', apiKey);
    const res = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      await cacheWrite(cacheKey, { result: null }, FANART_MISS_TTL_MS);
      return null;
    }

    let result: FanartLogoResult | null = null;
    if (options.mediaType === 'movie') {
      const data = (await res.json()) as FanartMovieResponse;
      result = pickBestFanartLogo([data.hdmovielogo, data.movielogo], options.preferredLangs);
    } else {
      const data = (await res.json()) as FanartTvResponse;
      result = pickBestFanartLogo([data.hdtvlogo, data.clearlogo], options.preferredLangs);
    }

    await cacheWrite(
      cacheKey,
      { result },
      result ? FANART_CACHE_TTL_MS : FANART_MISS_TTL_MS,
    );
    return result;
  } catch (error) {
    log.warn({ mediaType: options.mediaType, id, error }, 'Fanart.tv logo fetch failed');
    return null;
  }
}
