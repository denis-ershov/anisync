import { cacheRead, cacheWrite } from '@/lib/cache/store';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('integrations:taizen');

const TAIZEN_GRAPHQL_URL = 'https://taizen.moe/api/graphql';
const TAIZEN_HIT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const TAIZEN_MISS_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export type TaizenArtworkItem = {
  id: number;
  type: string;
  url: string;
  lang: string | null;
  likes: number | null;
};

export type TaizenAnimeArtworkInfo = {
  malId: number;
  tmdbTvId: number | null;
  tmdbMovieId: number | null;
  bannerImage: string | null;
  art: string | null;
  artwork: TaizenArtworkItem[];
};

const TAIZEN_ANIME_ARTWORK_QUERY = `
  query ($idMal: Int) {
    anime(idMal: $idMal) {
      idMal
      bannerImage
      art
      externalIds {
        theMovieDbTv
        theMovieDbMovie
      }
      artwork {
        id
        type
        url
        lang
        likes
      }
    }
  }
`;

type TaizenGraphqlResponse = {
  data?: {
    anime?: {
      idMal?: number | null;
      bannerImage?: string | null;
      art?: string | null;
      externalIds?: {
        theMovieDbTv?: number | null;
        theMovieDbMovie?: number | null;
      } | null;
      artwork?: Array<{
        id?: number;
        type?: string;
        url?: string;
        lang?: string | null;
        likes?: number | null;
      }> | null;
    } | null;
  };
};

/**
 * Выбирает лучший широкий фон без текста из массива `artwork` Taizen:
 * приоритет: `SHOW4KBACKGROUND` / `SHOWBACKGROUND` -> `lang === null` -> `likes`.
 */
export function pickBestTaizenArtworkBackdrop(
  artwork: TaizenArtworkItem[] | null | undefined,
): string | null {
  if (!artwork || artwork.length === 0) return null;

  const candidates = artwork.filter(
    (item) =>
      Boolean(item?.url) &&
      (item.type === 'SHOW4KBACKGROUND' ||
        item.type === 'SHOWBACKGROUND' ||
        item.type === 'MOVIEBACKGROUND'),
  );
  if (candidates.length === 0) return null;

  const sorted = [...candidates].sort((a, b) => {
    const aTextless = !a.lang ? 1 : 0;
    const bTextless = !b.lang ? 1 : 0;
    if (aTextless !== bTextless) return bTextless - aTextless;

    const a4k = a.type === 'SHOW4KBACKGROUND' ? 1 : 0;
    const b4k = b.type === 'SHOW4KBACKGROUND' ? 1 : 0;
    if (a4k !== b4k) return b4k - a4k;

    return (b.likes ?? 0) - (a.likes ?? 0);
  });

  return sorted[0]?.url ?? null;
}

/**
 * Получает кросс-ID (`theMovieDbTv` / `theMovieDbMovie`) и фоны аниме из Taizen по `malId`.
 * Кешируется на 30 дней; при сетевом сбое безопасно возвращает `null`.
 */
export async function fetchTaizenAnimeArtwork(
  malId: number,
): Promise<TaizenAnimeArtworkInfo | null> {
  if (!Number.isFinite(malId) || malId <= 0) return null;

  const cacheKey = `taizen:anime_artwork:mal:${Math.trunc(malId)}:v1`;
  const cached = await cacheRead<{ info: TaizenAnimeArtworkInfo | null }>(cacheKey);
  if (cached) {
    return cached.info;
  }

  try {
    const res = await fetch(TAIZEN_GRAPHQL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query: TAIZEN_ANIME_ARTWORK_QUERY,
        variables: { idMal: Math.trunc(malId) },
      }),
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      log.warn({ malId, status: res.status }, 'Taizen GraphQL non-OK response');
      return null;
    }

    const payload = (await res.json()) as TaizenGraphqlResponse;
    const anime = payload?.data?.anime;
    if (!anime) {
      await cacheWrite(cacheKey, { info: null }, TAIZEN_MISS_TTL_MS);
      return null;
    }

    const info: TaizenAnimeArtworkInfo = {
      malId: Math.trunc(malId),
      tmdbTvId:
        anime.externalIds?.theMovieDbTv && anime.externalIds.theMovieDbTv > 0
          ? anime.externalIds.theMovieDbTv
          : null,
      tmdbMovieId:
        anime.externalIds?.theMovieDbMovie && anime.externalIds.theMovieDbMovie > 0
          ? anime.externalIds.theMovieDbMovie
          : null,
      bannerImage: anime.bannerImage || null,
      art: anime.art || null,
      artwork: (anime.artwork ?? [])
        .filter((x): x is { id: number; type: string; url: string; lang?: string | null; likes?: number | null } => Boolean(x?.url && x?.type))
        .map((x) => ({
          id: x.id ?? 0,
          type: x.type,
          url: x.url,
          lang: x.lang ?? null,
          likes: x.likes ?? null,
        })),
    };

    await cacheWrite(cacheKey, { info }, TAIZEN_HIT_TTL_MS);
    return info;
  } catch (error) {
    log.warn({ malId, error }, 'Taizen artwork fetch failed');
    return null;
  }
}
