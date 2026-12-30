import { and, eq, inArray } from 'drizzle-orm';

import { cacheRead, cacheWrite } from '@/lib/cache/store';
import {
  buildLibraryMatchIndex,
  matchSeasonalItemWithLibrary,
  mergeAndDeduplicateSeasonalAnime,
  type AnimeSeasonName,
  type LibraryMatchCandidate,
  type SeasonalAnimeItem,
  type SeasonalPrequelRef,
  type SeasonalRawAnime,
} from '@/lib/anime-seasons';
import { animeCatalog, animeServiceIds, db } from '@/lib/db';
import {
  lookupAnimapAniListIdsByMalIds,
  lookupAnimapMalIdsByAnilistIds,
} from '@/lib/integrations/animap/client';
import type { IntegrationServiceName, LibraryStatus } from '@/lib/integrations/provider-types';
import { createLogger } from '@/lib/observability/logger';
import { IntegrationService } from '@/lib/services/integration-service';
import { LibraryService } from '@/lib/services/library-service';

const log = createLogger('services:anime-season');

const SEASON_CATALOG_TTL_MS = 30 * 60 * 1000; // 30 minutes
const SEASON_CATALOG_PARTIAL_TTL_MS = 2 * 60 * 1000; // 2 minutes for partial results
const SEASON_CATALOG_STALE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours stale fallback
const ANILIST_ENRICH_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const USER_RATES_SNAPSHOT_TTL_MS = 15 * 60 * 1000; // 15 minutes
const SHIKIMORI_BASE = (process.env.SHIKIMORI_BASE_URL || 'https://shikimori.one').replace(/\/$/, '');
const SHIKIMORI_UA = process.env.SHIKIMORI_USER_AGENT || 'AniSync';

const PREQUEL_RELATION_KINDS = new Set([
  'prequel',
  'parent_story',
  'parent',
  'PREQUEL',
  'PARENT',
]);

function normalizeShikimoriDate(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && 'date' in value && typeof (value as { date?: unknown }).date === 'string') {
    return (value as { date: string }).date;
  }
  return null;
}

function normalizeAniListStatus(status: string | null | undefined): LibraryStatus {
  switch ((status || '').toUpperCase()) {
    case 'CURRENT':
      return 'watching';
    case 'PLANNING':
      return 'planned';
    case 'COMPLETED':
      return 'completed';
    case 'PAUSED':
      return 'on_hold';
    case 'DROPPED':
      return 'dropped';
    case 'REPEATING':
      return 'rewatching';
    default:
      return 'planned';
  }
}

function normalizeMalStatus(status: string | null | undefined): LibraryStatus {
  switch ((status || '').toLowerCase()) {
    case 'watching':
      return 'watching';
    case 'completed':
      return 'completed';
    case 'on_hold':
      return 'on_hold';
    case 'dropped':
      return 'dropped';
    case 'plan_to_watch':
      return 'planned';
    default:
      return 'planned';
  }
}

function stripHtml(text: string | null | undefined): string | null {
  if (!text) return null;
  const cleaned = text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[\/?[a-z0-9=_-]+[^\]]*\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || null;
}

const SHIKIMORI_ANIME_FIELDS = `
  id
  malId
  name
  russian
  english
  japanese
  synonyms
  kind
  rating
  score
  status
  episodes
  episodesAired
  airedOn { date }
  url
  poster { originalUrl mainUrl }
  genres { id name russian }
  studios { id name }
  description
  related {
    relationKind
    anime {
      id
      malId
      name
      russian
    }
  }
`;

function mapShikimoriGraphqlAnime(anime: any): SeasonalRawAnime {
  const prequels: SeasonalPrequelRef[] = (anime.related ?? [])
    .filter((rel: any) => rel?.anime?.id && PREQUEL_RELATION_KINDS.has(String(rel.relationKind ?? '')))
    .map((rel: any) => ({
      externalAnimeId: String(rel.anime.id),
      malId: rel.anime.malId ? Number(rel.anime.malId) : null,
      title: rel.anime.russian || rel.anime.name || null,
      url: `${SHIKIMORI_BASE}/animes/${rel.anime.id}`,
      relationKind: rel.relationKind ?? null,
    }));

  const titleRu = anime.russian || null;
  const englishList = Array.isArray(anime.english)
    ? anime.english
    : anime.english
      ? [anime.english]
      : [];
  const japaneseList = Array.isArray(anime.japanese)
    ? anime.japanese
    : anime.japanese
      ? [anime.japanese]
      : [];
  const synonymsList = Array.isArray(anime.synonyms) ? anime.synonyms : [];
  const titleEn = englishList[0] || anime.name;
  const titleAliases = [
    titleRu,
    anime.name,
    ...englishList,
    ...japaneseList,
    ...synonymsList,
  ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

  return {
    externalAnimeId: String(anime.id),
    malId: anime.malId ? Number(anime.malId) : Number.isFinite(Number(anime.id)) ? Number(anime.id) : null,
    service: 'shikimori',
    title: titleRu || anime.name || String(anime.id),
    titleSecondary:
      titleRu && anime.name && titleRu !== anime.name
        ? anime.name
        : titleEn && titleEn !== titleRu
          ? titleEn
          : null,
    titleAliases,
    coverImage: anime.poster?.originalUrl || anime.poster?.mainUrl || null,
    kind: anime.kind || null,
    status: anime.status || null,
    score: anime.score ? Number(anime.score) : null,
    episodes: anime.episodes ?? null,
    episodesAired: anime.episodesAired ?? null,
    airedOn: normalizeShikimoriDate(anime.airedOn),
    url: anime.url
      ? String(anime.url).startsWith('http')
        ? anime.url
        : `${SHIKIMORI_BASE}${anime.url}`
      : `${SHIKIMORI_BASE}/animes/${anime.id}`,
    genres: (anime.genres ?? []).map((g: any) => g.russian || g.name).filter(Boolean).slice(0, 4),
    studios: (anime.studios ?? []).map((s: any) => s.name).filter(Boolean).slice(0, 2),
    description: stripHtml(anime.description),
    prequels,
  };
}

async function fetchPublicGraphqlWithAuthFallback(
  url: string,
  baseHeaders: Record<string, string>,
  body: string,
  accessToken?: string | null,
): Promise<{ res: Response; usedAnonymousFallback: boolean }> {
  const headers: Record<string, string> = { ...baseHeaders };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetchWithRateLimitRetry(url, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(12_000),
  });
  // Если OAuth-токен протух/отозван (AniList возвращает 400 Invalid token, Shikimori 401/403)
  // или у авторизованного бакета 429 — пробуем анонимный запрос к публичному GraphQL-каталогу
  if (accessToken && (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 429)) {
    const anonRes = await fetchWithRateLimitRetry(
      url,
      {
        method: 'POST',
        headers: baseHeaders,
        body,
        signal: AbortSignal.timeout(12_000),
      },
      1,
    );
    return { res: anonRes, usedAnonymousFallback: true };
  }
  return { res, usedAnonymousFallback: false };
}

async function fetchShikimoriSeason(
  season: AnimeSeasonName,
  year: number,
  accessToken?: string | null,
): Promise<{ items: SeasonalRawAnime[]; partial: boolean }> {
  const seasonKey = `${season}_${year}`;
  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': SHIKIMORI_UA,
  };

  const all: SeasonalRawAnime[] = [];
  let effectiveToken = accessToken ?? null;
  let partial = false;

  for (let page = 1; page <= 4; page += 1) {
    // censored: false + rating: "!rx" — отсекаем только хентай (rx), но не скрываем обычные тайтлы (например Girls Love / rating: none)
    const query = `
      {
        animes(season: ${JSON.stringify(seasonKey)}, limit: 50, page: ${page}, order: popularity, kind: "tv,ona,ova,movie,tv_special,special", rating: "!rx", censored: false) {
          ${SHIKIMORI_ANIME_FIELDS}
        }
      }
    `;

    const { res, usedAnonymousFallback } = await fetchPublicGraphqlWithAuthFallback(
      `${SHIKIMORI_BASE}/api/graphql`,
      baseHeaders,
      JSON.stringify({ query }),
      effectiveToken,
    );
    if (usedAnonymousFallback) {
      effectiveToken = null;
    }

    if (!res.ok) {
      if (all.length > 0) {
        partial = true;
        break;
      }
      throw new Error(`Shikimori season query failed (${res.status})`);
    }

    const payload = (await res.json()) as { data?: { animes?: any[] } };
    const batch = payload.data?.animes ?? [];

    for (const anime of batch) {
      if (String(anime?.rating ?? '').toLowerCase() === 'rx') continue;
      all.push(mapShikimoriGraphqlAnime(anime));
    }

    if (batch.length < 50) {
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  return { items: all, partial };
}

/**
 * Дообогащает тайтлы из AniList/MAL по их `malId` через batch-запрос Shikimori GraphQL
 * (покрывает тайтлы, у которых на Shikimori не проставлено поле `season` или отличается формат).
 */
async function fetchShikimoriByMalIds(
  malIds: number[],
  accessToken?: string | null,
  options?: { force?: boolean },
): Promise<SeasonalRawAnime[]> {
  const uniqueIds = Array.from(
    new Set(malIds.filter((id) => Number.isFinite(id) && id > 0)),
  )
    .sort((a, b) => a - b)
    .slice(0, 100);

  if (uniqueIds.length === 0) return [];

  const cacheKey = `anime:season:shiki_enrich:v1:${uniqueIds.join(',')}`;
  if (!options?.force) {
    const cached = await cacheRead<SeasonalRawAnime[]>(cacheKey);
    if (cached) return cached;
  }

  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': SHIKIMORI_UA,
  };

  const results: SeasonalRawAnime[] = [];
  for (let i = 0; i < uniqueIds.length; i += 50) {
    const chunk = uniqueIds.slice(i, i + 50);
    const idsStr = chunk.join(',');
    const query = `
      {
        animes(ids: ${JSON.stringify(idsStr)}, limit: 50, censored: false) {
          ${SHIKIMORI_ANIME_FIELDS}
        }
      }
    `;
    try {
      const { res } = await fetchPublicGraphqlWithAuthFallback(
        `${SHIKIMORI_BASE}/api/graphql`,
        baseHeaders,
        JSON.stringify({ query }),
        accessToken,
      );
      if (!res.ok) {
        log.warn({ status: res.status, count: chunk.length }, 'Shikimori batch enrichment by malIds failed');
        continue;
      }
      const payload = (await res.json()) as { data?: { animes?: any[] } };
      for (const anime of payload.data?.animes ?? []) {
        if (String(anime?.rating ?? '').toLowerCase() === 'rx') continue;
        results.push(mapShikimoriGraphqlAnime(anime));
      }
    } catch (err) {
      log.warn({ err, count: chunk.length }, 'Shikimori batch enrichment by malIds errored');
    }
    if (i + 50 < uniqueIds.length) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  if (results.length > 0) {
    await cacheWrite(cacheKey, results, SEASON_CATALOG_TTL_MS);
  }
  return results;
}

function mapAniListMedia(media: any): SeasonalRawAnime {
  const prequels: SeasonalPrequelRef[] = (media.relations?.edges ?? [])
    .filter(
      (edge: any) =>
        edge?.node?.type === 'ANIME' && PREQUEL_RELATION_KINDS.has(String(edge.relationType ?? '')),
    )
    .map((edge: any) => ({
      externalAnimeId: String(edge.node.id),
      malId: edge.node.idMal ? Number(edge.node.idMal) : null,
      title: edge.node.title?.english || edge.node.title?.romaji || null,
      url: `https://anilist.co/anime/${edge.node.id}`,
      relationKind: edge.relationType ?? null,
    }));

  const titleMain = media.title?.english || media.title?.romaji || media.title?.native || String(media.id);
  const titleSec =
    media.title?.romaji && media.title.romaji !== titleMain ? media.title.romaji : null;
  const titleAliases = [
    media.title?.english,
    media.title?.romaji,
    media.title?.native,
    ...(Array.isArray(media.synonyms) ? media.synonyms : []),
  ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  const startDate = media.startDate?.year
    ? `${media.startDate.year}-${String(media.startDate.month || 1).padStart(2, '0')}-${String(media.startDate.day || 1).padStart(2, '0')}`
    : null;

  return {
    externalAnimeId: String(media.id),
    malId: media.idMal ? Number(media.idMal) : null,
    service: 'anilist',
    title: titleMain,
    titleSecondary: titleSec,
    titleAliases,
    coverImage: media.coverImage?.extraLarge || media.coverImage?.large || null,
    bannerImage: media.bannerImage || null,
    kind: media.format ? String(media.format).toLowerCase() : null,
    status: media.status || null,
    score: media.averageScore ? Number(media.averageScore) / 10 : null,
    episodes: media.episodes ?? null,
    episodesAired:
      media.nextAiringEpisode?.episode > 0
        ? Math.max(0, Number(media.nextAiringEpisode.episode) - 1)
        : media.status === 'FINISHED' && media.episodes
          ? media.episodes
          : null,
    airedOn: startDate,
    url: `https://anilist.co/anime/${media.id}`,
    genres: (media.genres ?? []).slice(0, 4),
    studios: (media.studios?.nodes ?? []).map((s: any) => s.name).filter(Boolean).slice(0, 2),
    description: stripHtml(media.description),
    prequels,
  };
}

async function fetchAniListSeason(
  season: AnimeSeasonName,
  year: number,
  accessToken?: string | null,
): Promise<{ items: SeasonalRawAnime[]; partial: boolean; rateLimited: boolean }> {
  const alSeason = season.toUpperCase();
  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  const all: SeasonalRawAnime[] = [];
  let effectiveToken = accessToken ?? null;
  let partial = false;
  let rateLimited = false;

  for (let page = 1; page <= 4; page += 1) {
    const query = `
      query ($season: MediaSeason, $seasonYear: Int, $page: Int, $perPage: Int) {
        Page(page: $page, perPage: $perPage) {
          pageInfo { hasNextPage }
          media(season: $season, seasonYear: $seasonYear, type: ANIME, sort: POPULARITY_DESC, isAdult: false) {
            id
            idMal
            title { romaji english native }
            synonyms
            format
            averageScore
            status
            episodes
            nextAiringEpisode { airingAt episode }
            startDate { year month day }
            coverImage { extraLarge large }
            bannerImage
            genres
            studios(isMain: true) { nodes { id name } }
            description(asHtml: false)
            relations {
              edges {
                relationType
                node {
                  id
                  idMal
                  type
                  title { romaji english }
                }
              }
            }
          }
        }
      }
    `;

    const { res, usedAnonymousFallback } = await fetchPublicGraphqlWithAuthFallback(
      'https://graphql.anilist.co',
      baseHeaders,
      JSON.stringify({
        query,
        variables: { season: alSeason, seasonYear: year, page, perPage: 50 },
      }),
      effectiveToken,
    );
    if (usedAnonymousFallback) {
      effectiveToken = null;
    }

    if (!res.ok) {
      if (res.status === 429) {
        rateLimited = true;
      }
      // Не выбрасываем уже загруженные страницы при 429/сбое на последующей странице
      if (all.length > 0) {
        partial = true;
        log.warn(
          { status: res.status, page, collected: all.length, season, year },
          'AniList season page failed; returning already collected pages',
        );
        break;
      }
      throw new Error(`AniList season query failed (${res.status})`);
    }

    const payload = (await res.json()) as {
      data?: { Page?: { pageInfo?: { hasNextPage?: boolean }; media?: any[] } };
    };
    const batch = payload.data?.Page?.media ?? [];

    for (const media of batch) {
      all.push(mapAniListMedia(media));
    }

    if (!payload.data?.Page?.pageInfo?.hasNextPage) {
      break;
    }

    const remaining = Number(res.headers.get('x-ratelimit-remaining'));
    const delayMs = Number.isFinite(remaining) && remaining <= 3 ? 1500 : 650;
    await new Promise((r) => setTimeout(r, delayMs));
  }

  return { items: all, partial, rateLimited };
}

/**
 * Дообогащает карточки с известным malId ссылками и баннерами с AniList одним batch-запросом (до 50 ID),
 * когда на AniList у тайтла другой сезон / отсутствует поле season.
 */
async function fetchAniListByMalIds(
  malIds: number[],
  accessToken?: string | null,
  options?: { force?: boolean },
): Promise<SeasonalRawAnime[]> {
  const uniqueIds = Array.from(
    new Set(malIds.filter((id) => Number.isFinite(id) && id > 0)),
  )
    .sort((a, b) => a - b)
    .slice(0, 50);

  if (uniqueIds.length === 0) return [];

  const cacheKey = `anime:season:al_enrich:v1:${uniqueIds.join(',')}`;
  if (!options?.force) {
    const cached = await cacheRead<SeasonalRawAnime[]>(cacheKey);
    if (cached) return cached;
  }

  const query = `
    query ($ids: [Int]) {
      Page(page: 1, perPage: 50) {
        media(idMal_in: $ids, type: ANIME, isAdult: false) {
          id
          idMal
          title { romaji english native }
          synonyms
          format
          averageScore
          status
          episodes
          nextAiringEpisode { airingAt episode }
          startDate { year month day }
          coverImage { extraLarge large }
          bannerImage
          genres
          studios(isMain: true) { nodes { id name } }
          description(asHtml: false)
        }
      }
    }
  `;

  try {
    const { res } = await fetchPublicGraphqlWithAuthFallback(
      'https://graphql.anilist.co',
      { 'Content-Type': 'application/json', Accept: 'application/json' },
      JSON.stringify({ query, variables: { ids: uniqueIds } }),
      accessToken,
    );
    if (!res.ok) {
      log.warn({ status: res.status, count: uniqueIds.length }, 'AniList batch enrichment by idMal_in failed');
      return [];
    }
    const payload = (await res.json()) as { data?: { Page?: { media?: any[] } } };
    const results = (payload.data?.Page?.media ?? []).map(mapAniListMedia);
    if (results.length > 0) {
      await cacheWrite(cacheKey, results, ANILIST_ENRICH_TTL_MS);
    }
    return results;
  } catch (err) {
    log.warn({ err, count: uniqueIds.length }, 'AniList batch enrichment by idMal_in errored');
    return [];
  }
}

/**
 * Мгновенный локальный fallback из БД: восстанавливает ссылки AniList для тайтлов с известным malId
 * даже если AniList API временно отвечает 429 Too Many Requests.
 */
async function lookupLocalAniListIdsByMalId(malIds: number[]): Promise<Map<number, string>> {
  const uniqueIds = Array.from(new Set(malIds.filter((id) => Number.isFinite(id) && id > 0)));
  const result = new Map<number, string>();
  if (uniqueIds.length === 0) return result;

  try {
    const rows = await db
      .select({
        malId: animeCatalog.malId,
        externalAnimeId: animeServiceIds.externalAnimeId,
      })
      .from(animeServiceIds)
      .innerJoin(animeCatalog, eq(animeServiceIds.animeId, animeCatalog.id))
      .where(and(eq(animeServiceIds.serviceName, 'anilist'), inArray(animeCatalog.malId, uniqueIds)));

    for (const row of rows) {
      if (row.malId != null && row.malId > 0 && row.externalAnimeId) {
        result.set(row.malId, String(row.externalAnimeId));
      }
    }
  } catch (err) {
    log.warn({ err }, 'Failed to lookup local AniList IDs by malId');
  }

  return result;
}

async function fetchMalSeason(
  season: AnimeSeasonName,
  year: number,
  accessToken?: string | null,
): Promise<SeasonalRawAnime[]> {
  const clientId = process.env.MYANIMELIST_CLIENT_ID?.trim() || null;
  if (!accessToken && !clientId) {
    return [];
  }

  const fields =
    'id,title,main_picture,alternative_titles,start_date,mean,status,media_type,rating,num_episodes,genres,studios,synopsis,related_anime';
  let nextUrl: string | null =
    `https://api.myanimelist.net/v2/anime/season/${year}/${season}?limit=250&nsfw=true&sort=anime_num_list_users&fields=${encodeURIComponent(fields)}`;

  const all: SeasonalRawAnime[] = [];
  let useClientIdOnly = !accessToken;

  for (let page = 1; page <= 2 && nextUrl; page += 1) {
    const buildHeaders = (): Record<string, string> =>
      !useClientIdOnly && accessToken
        ? { Authorization: `Bearer ${accessToken}` }
        : { 'X-MAL-CLIENT-ID': clientId! };

    let res = await fetchWithRateLimitRetry(nextUrl, {
      headers: buildHeaders(),
      signal: AbortSignal.timeout(12_000),
    });

    if (!useClientIdOnly && clientId && (res.status === 401 || res.status === 403)) {
      useClientIdOnly = true;
      res = await fetchWithRateLimitRetry(nextUrl, {
        headers: buildHeaders(),
        signal: AbortSignal.timeout(12_000),
      });
    }

    if (!res.ok) {
      throw new Error(`MyAnimeList season query failed (${res.status})`);
    }

    const payload = (await res.json()) as {
      data?: Array<{ node: any }>;
      paging?: { next?: string };
    };

    for (const { node } of payload.data ?? []) {
      if (!node?.id) continue;
      if (String(node.rating ?? '').toLowerCase() === 'rx') continue;

      const prequels: SeasonalPrequelRef[] = (node.related_anime ?? [])
        .filter((rel: any) => rel?.node?.id && PREQUEL_RELATION_KINDS.has(String(rel.relation_type ?? '')))
        .map((rel: any) => ({
          externalAnimeId: String(rel.node.id),
          malId: Number(rel.node.id),
          title: rel.node.title || null,
          url: `https://myanimelist.net/anime/${rel.node.id}`,
          relationKind: rel.relation_type ?? null,
        }));

      const titleAliases = [
        node.title,
        node.alternative_titles?.en,
        node.alternative_titles?.ja,
        ...(Array.isArray(node.alternative_titles?.synonyms) ? node.alternative_titles.synonyms : []),
      ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

      all.push({
        externalAnimeId: String(node.id),
        malId: Number(node.id),
        service: 'myanimelist',
        title: node.title || String(node.id),
        titleSecondary:
          node.alternative_titles?.en && node.alternative_titles.en !== node.title
            ? node.alternative_titles.en
            : null,
        titleAliases,
        coverImage: node.main_picture?.large || node.main_picture?.medium || null,
        kind: node.media_type || null,
        status: node.status || null,
        score: node.mean ? Number(node.mean) : null,
        episodes: node.num_episodes ?? null,
        episodesAired: null,
        airedOn: node.start_date || null,
        url: `https://myanimelist.net/anime/${node.id}`,
        genres: (node.genres ?? []).map((g: any) => g.name).filter(Boolean).slice(0, 4),
        studios: (node.studios ?? []).map((s: any) => s.name).filter(Boolean).slice(0, 2),
        description: stripHtml(node.synopsis),
        prequels,
      });
    }

    nextUrl = payload.paging?.next ?? null;
  }

  return all;
}

function normalizeShikimoriStatus(status: string | null | undefined): LibraryStatus {
  switch ((status || '').toLowerCase()) {
    case 'watching':
      return 'watching';
    case 'planned':
      return 'planned';
    case 'completed':
      return 'completed';
    case 'on_hold':
      return 'on_hold';
    case 'dropped':
      return 'dropped';
    case 'rewatching':
      return 'rewatching';
    default:
      return 'planned';
  }
}

async function fetchWithRateLimitRetry(url: string, init: RequestInit, retries = 2): Promise<Response> {
  let attempt = 0;
  while (true) {
    const res = await fetch(url, init);
    if (res.status !== 429 || attempt >= retries) {
      return res;
    }
    const retryAfter = Number(res.headers.get('retry-after'));
    // Если сервер требует ждать > 10 сек (например AniList Retry-After: 30-60),
    // не долбим его бессмысленными повторами — сразу возвращаем 429 для переключения на fallback/stale-кеш
    if (Number.isFinite(retryAfter) && retryAfter > 10) {
      return res;
    }
    const waitMs =
      Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1000 + 200
        : 1000 * (attempt + 1);
    await new Promise((r) => setTimeout(r, waitMs));
    attempt += 1;
  }
}

async function fetchProviderUserRatesSnapshot(
  userId: number,
  service: IntegrationServiceName,
  integration: { accessToken?: string | null; userIdExternal?: string | null } | null,
  options?: { force?: boolean },
): Promise<LibraryMatchCandidate[]> {
  if (!integration?.accessToken) {
    return [];
  }

  const cacheKey = `anime:season:user_rates:${userId}:${service}:v2`;
  if (!options?.force) {
    const cached = await cacheRead<LibraryMatchCandidate[]>(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const candidates: LibraryMatchCandidate[] = [];
  let incomplete = false;

  try {
    if (service === 'shikimori' && integration.userIdExternal) {
      // REST API v2 возвращает до 1000 записей за 1 запрос по всем статусам сразу (вместо 50 на статус в GraphQL)
      for (let page = 1; page <= 10; page += 1) {
        const url = `${SHIKIMORI_BASE}/api/v2/user_rates?user_id=${encodeURIComponent(integration.userIdExternal)}&target_type=Anime&limit=1000&page=${page}`;
        const res = await fetchWithRateLimitRetry(url, {
          headers: {
            'User-Agent': SHIKIMORI_UA,
            Authorization: `Bearer ${integration.accessToken}`,
          },
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) {
          incomplete = true;
          log.warn({ status: res.status, userId, page }, 'Shikimori v2/user_rates returned non-OK');
          break;
        }
        const rates = (await res.json()) as Array<{
          target_id?: number;
          status?: string;
          score?: number;
          episodes?: number;
        }>;
        if (!Array.isArray(rates) || rates.length === 0) {
          break;
        }
        for (const rate of rates) {
          if (!rate?.target_id) continue;
          candidates.push({
            externalAnimeId: String(rate.target_id),
            malId: Number(rate.target_id),
            title: '',
            titleEn: null,
            watchStatus: normalizeShikimoriStatus(rate.status),
            watchedEpisodes: Number(rate.episodes ?? 0),
            totalEpisodes: null,
            personalRating: rate.score != null && Number(rate.score) > 0 ? Number(rate.score) : null,
          });
        }
        if (rates.length < 1000) {
          break;
        }
        await new Promise((r) => setTimeout(r, 200));
      }
    } else if (service === 'anilist' && integration.userIdExternal) {
      const query = `
        query ($userId: Int) {
          MediaListCollection(userId: $userId, type: ANIME) {
            lists {
              entries {
                status
                score(format: POINT_10)
                progress
                media {
                  id
                  idMal
                  episodes
                  title { romaji english }
                }
              }
            }
          }
        }
      `;
      const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${integration.accessToken}`,
        },
        body: JSON.stringify({ query, variables: { userId: Number(integration.userIdExternal) } }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const payload = (await res.json()) as {
          data?: { MediaListCollection?: { lists?: Array<{ entries?: any[] }> } };
        };
        const entries = payload.data?.MediaListCollection?.lists?.flatMap((l) => l.entries ?? []) ?? [];
        for (const entry of entries) {
          if (!entry?.media?.id) continue;
          candidates.push({
            externalAnimeId: String(entry.media.id),
            malId: entry.media.idMal ? Number(entry.media.idMal) : null,
            title: entry.media.title?.english || entry.media.title?.romaji || String(entry.media.id),
            titleEn: entry.media.title?.romaji || null,
            watchStatus: normalizeAniListStatus(entry.status),
            watchedEpisodes: Number(entry.progress ?? 0),
            totalEpisodes: entry.media.episodes ?? null,
            personalRating: entry.score != null && Number(entry.score) > 0 ? Number(entry.score) : null,
          });
        }
      }
    } else if (service === 'myanimelist') {
      const res = await fetch(
        'https://api.myanimelist.net/v2/users/@me/animelist?fields=list_status,num_episodes&limit=1000',
        {
          headers: { Authorization: `Bearer ${integration.accessToken}` },
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (res.ok) {
        const payload = (await res.json()) as { data?: Array<{ node: any; list_status: any }> };
        for (const row of payload.data ?? []) {
          if (!row?.node?.id) continue;
          candidates.push({
            externalAnimeId: String(row.node.id),
            malId: Number(row.node.id),
            title: row.node.title || String(row.node.id),
            titleEn: row.node.title || null,
            watchStatus: normalizeMalStatus(row.list_status?.status),
            watchedEpisodes: Number(row.list_status?.num_episodes_watched ?? 0),
            totalEpisodes: row.node.num_episodes ?? null,
            personalRating:
              row.list_status?.score != null && Number(row.list_status.score) > 0
                ? Number(row.list_status.score)
                : null,
          });
        }
      }
    }

    if (candidates.length > 0 && !incomplete) {
      await cacheWrite(cacheKey, candidates, USER_RATES_SNAPSHOT_TTL_MS);
    }
  } catch (err) {
    log.warn({ err, userId, service }, 'Failed to fetch provider user rates snapshot for seasonal matching');
  }

  return candidates;
}

export class AnimeSeasonService {
  static async getSeasonCatalog(
    userId: number,
    options: {
      season: AnimeSeasonName;
      year: number;
      primaryService?: IntegrationServiceName | null;
      force?: boolean;
    },
  ): Promise<{
    season: AnimeSeasonName;
    year: number;
    service: IntegrationServiceName;
    catalogSources: IntegrationServiceName[];
    items: SeasonalAnimeItem[];
    counts: {
      total: number;
      watching: number;
      planned: number;
      onHold: number;
      sequels: number;
      droppedPrequel: number;
    };
  }> {
    const rawIntegrations = await IntegrationService.getUserIntegrations(userId);
    const integrations = await Promise.all(
      rawIntegrations.map((row) =>
        row.accessToken ? IntegrationService.refreshTokenIfNeeded(row) : Promise.resolve(row),
      ),
    );
    const connectedByService = new Map(
      integrations
        .filter((row) => Boolean(row.accessToken))
        .map((row) => [row.serviceName, row] as const),
    );

    const preferredService: IntegrationServiceName = options.primaryService ?? 'shikimori';
    const primaryIntegration = connectedByService.get(preferredService) ?? null;

    // Основной источник для данных пользователя (оценки, статусы, брошенные/отложенные)
    const effectivePrimaryService: IntegrationServiceName =
      preferredService === 'myanimelist' && !primaryIntegration?.accessToken
        ? 'shikimori'
        : preferredService;

    // Для каталога сезона собираем ВСЕ подключённые к учётке источники (+ основной)
    const sourcesToFetchSet = new Set<IntegrationServiceName>([effectivePrimaryService]);
    for (const [serviceName] of connectedByService) {
      sourcesToFetchSet.add(serviceName);
    }
    const sourcesToFetch = Array.from(sourcesToFetchSet);

    const fetchForSource = async (
      source: IntegrationServiceName,
    ): Promise<{ service: IntegrationServiceName; items: SeasonalRawAnime[]; rateLimited?: boolean }> => {
      const token = connectedByService.get(source)?.accessToken ?? null;
      const cacheKey = `anime:season:catalog:${source}:${options.season}:${options.year}:v3`;
      const staleKey = `anime:season:catalog:${source}:${options.season}:${options.year}:stale:v3`;
      let list = options.force ? null : await cacheRead<SeasonalRawAnime[]>(cacheKey);

      if (!list) {
        try {
          if (source === 'anilist') {
            const res = await fetchAniListSeason(options.season, options.year, token);
            list = res.items;
            if (list.length > 0) {
              if (!res.partial) {
                await cacheWrite(cacheKey, list, SEASON_CATALOG_TTL_MS);
                await cacheWrite(staleKey, list, SEASON_CATALOG_STALE_TTL_MS);
              } else {
                // Неполная выдача (например 429 на 2-й странице): дополняем из stale-кеша если он полнее
                const stale = await cacheRead<SeasonalRawAnime[]>(staleKey);
                if (stale && stale.length > list.length) {
                  list = stale;
                }
                await cacheWrite(cacheKey, list, SEASON_CATALOG_PARTIAL_TTL_MS);
              }
            }
            return { service: source, items: list, rateLimited: res.rateLimited };
          }

          if (source === 'myanimelist') {
            list = await fetchMalSeason(options.season, options.year, token);
            if (list.length > 0) {
              await cacheWrite(cacheKey, list, SEASON_CATALOG_TTL_MS);
              await cacheWrite(staleKey, list, SEASON_CATALOG_STALE_TTL_MS);
            }
            return { service: source, items: list };
          }

          const shikiRes = await fetchShikimoriSeason(options.season, options.year, token);
          list = shikiRes.items;
          if (list.length > 0) {
            if (!shikiRes.partial) {
              await cacheWrite(cacheKey, list, SEASON_CATALOG_TTL_MS);
              await cacheWrite(staleKey, list, SEASON_CATALOG_STALE_TTL_MS);
            } else {
              await cacheWrite(cacheKey, list, SEASON_CATALOG_PARTIAL_TTL_MS);
            }
          }
          return { service: source, items: list };
        } catch (err) {
          // При временном 429/сбое источника отдаём последний сохранённый stale-снимок, чтобы ссылки не пропадали
          const stale = await cacheRead<SeasonalRawAnime[]>(staleKey);
          if (stale && stale.length > 0) {
            log.warn(
              { err, userId, source, season: options.season, year: options.year, staleCount: stale.length },
              'Source fetch failed; using stale cached seasonal catalog',
            );
            return {
              service: source,
              items: stale,
              rateLimited: err instanceof Error && err.message.includes('(429)'),
            };
          }
          throw err;
        }
      }

      return { service: source, items: list };
    };

    // Параллельно собираем сезоны со всех подключённых источников + данные пользователя строго из основного источника
    const [catalogResults, localEntries, providerRates] = await Promise.all([
      Promise.allSettled(sourcesToFetch.map((source) => fetchForSource(source))),
      LibraryService.listUserLibrary(userId, {}),
      fetchProviderUserRatesSnapshot(userId, effectivePrimaryService, primaryIntegration, {
        force: options.force,
      }),
    ]);

    const batchesBySource: Array<{ service: IntegrationServiceName; items: SeasonalRawAnime[] }> = [];
    const catalogSources: IntegrationServiceName[] = [];
    let anilistRateLimited = false;

    for (let i = 0; i < catalogResults.length; i += 1) {
      const result = catalogResults[i];
      const source = sourcesToFetch[i];
      if (result.status === 'fulfilled') {
        if (source === 'anilist' && result.value.rateLimited) {
          anilistRateLimited = true;
        }
        if (result.value.items.length > 0) {
          batchesBySource.push({ service: source, items: [...result.value.items] });
          catalogSources.push(source);
        }
      } else {
        if (source === 'anilist') {
          anilistRateLimited = true;
        }
        log.warn(
          { err: result.reason, userId, source, season: options.season, year: options.year },
          'Failed to fetch seasonal anime from source; continuing with remaining sources',
        );
      }
    }

    if (batchesBySource.length === 0) {
      throw new Error('Failed to load seasonal anime from connected sources');
    }

    // Batch-дообогащение с Shikimori по malId для тайтлов из AniList/MAL, которых не было в сезонном листинге Shikimori
    if (sourcesToFetchSet.has('shikimori')) {
      const shikiBatch = batchesBySource.find((b) => b.service === 'shikimori');
      const existingShikiMalIds = new Set(
        (shikiBatch?.items ?? [])
          .map((item) => item.malId)
          .filter((id): id is number => id != null && id > 0),
      );
      const missingMalIds: number[] = [];
      for (const batch of batchesBySource) {
        if (batch.service === 'shikimori') continue;
        for (const item of batch.items) {
          if (item.malId && item.malId > 0 && !existingShikiMalIds.has(item.malId)) {
            missingMalIds.push(item.malId);
          }
        }
      }

      if (missingMalIds.length > 0) {
        const enrichedShiki = await fetchShikimoriByMalIds(
          missingMalIds,
          connectedByService.get('shikimori')?.accessToken ?? null,
          { force: options.force },
        );
        if (enrichedShiki.length > 0) {
          if (shikiBatch) {
            shikiBatch.items.push(...enrichedShiki);
          } else {
            batchesBySource.push({ service: 'shikimori', items: enrichedShiki });
            if (!catalogSources.includes('shikimori')) {
              catalogSources.push('shikimori');
            }
          }
        }
      }
    }

    // Batch-дообогащение с AniList по idMal_in для тайтлов из Shikimori/MAL, не попавших в сезонный листинг AniList
    if (sourcesToFetchSet.has('anilist') && !anilistRateLimited) {
      const alBatch = batchesBySource.find((b) => b.service === 'anilist');
      const existingAlMalIds = new Set(
        (alBatch?.items ?? [])
          .map((item) => item.malId)
          .filter((id): id is number => id != null && id > 0),
      );
      const missingAlMalIds: number[] = [];
      for (const batch of batchesBySource) {
        if (batch.service === 'anilist') continue;
        for (const item of batch.items) {
          if (item.malId && item.malId > 0 && !existingAlMalIds.has(item.malId)) {
            missingAlMalIds.push(item.malId);
          }
        }
      }

      if (missingAlMalIds.length > 0) {
        const enrichedAl = await fetchAniListByMalIds(
          missingAlMalIds,
          connectedByService.get('anilist')?.accessToken ?? null,
          { force: options.force },
        );
        if (enrichedAl.length > 0) {
          if (alBatch) {
            alBatch.items.push(...enrichedAl);
          } else {
            batchesBySource.push({ service: 'anilist', items: enrichedAl });
            if (!catalogSources.includes('anilist')) {
              catalogSources.push('anilist');
            }
          }
        }
      }
    }

    // Дозаполняем отсутствующий malId у AniList-карточек из локального animap до дедупликации
    const anilistBatch = batchesBySource.find((b) => b.service === 'anilist');
    if (anilistBatch && anilistBatch.items.length > 0) {
      const missingMalAlIds = anilistBatch.items
        .filter((it) => !it.malId)
        .map((it) => Number.parseInt(it.externalAnimeId, 10))
        .filter((id) => Number.isInteger(id) && id > 0);
      if (missingMalAlIds.length > 0) {
        const animapMalByAl = await lookupAnimapMalIdsByAnilistIds(missingMalAlIds);
        for (const it of anilistBatch.items) {
          if (!it.malId) {
            const alId = Number.parseInt(it.externalAnimeId, 10);
            const mappedMal = animapMalByAl.get(alId);
            if (mappedMal) it.malId = mappedMal;
          }
        }
      }
    }

    const rawItems = mergeAndDeduplicateSeasonalAnime(batchesBySource, effectivePrimaryService);

    // Локальный fallback из БД + animap для ссылок AniList (выручает при временном 429 у AniList API)
    const missingLocalAlMalIds = rawItems
      .filter((raw) => raw.malId != null && raw.malId > 0 && !raw.urls?.anilist)
      .map((raw) => raw.malId as number);
    const [localAlByMal, animapAlByMal] =
      missingLocalAlMalIds.length > 0
        ? await Promise.all([
            lookupLocalAniListIdsByMalId(missingLocalAlMalIds),
            lookupAnimapAniListIdsByMalIds(missingLocalAlMalIds),
          ])
        : [new Map<number, string>(), new Map<number, string>()];

    // Если у тайтла известен malId, всегда сохраняем прямую ссылку на MyAnimeList (+ AniList из локального каталога/animap)
    for (const raw of rawItems) {
      if (raw.malId != null && raw.malId > 0) {
        const localAlId = localAlByMal.get(raw.malId) ?? animapAlByMal.get(raw.malId);
        raw.externalIds = {
          ...(raw.externalIds ?? { [raw.service]: raw.externalAnimeId }),
          myanimelist: raw.externalIds?.myanimelist ?? String(raw.malId),
          ...(localAlId && !raw.externalIds?.anilist ? { anilist: localAlId } : {}),
        };
        raw.urls = {
          ...(raw.urls ?? (raw.url ? { [raw.service]: raw.url } : {})),
          myanimelist: raw.urls?.myanimelist ?? `https://myanimelist.net/anime/${raw.malId}`,
          ...(localAlId && !raw.urls?.anilist ? { anilist: `https://anilist.co/anime/${localAlId}` } : {}),
        };
      }
    }

    // Данные пользователя: снимок основного источника + локальные изменения пользователя (приоритет у локальных)
    const mergedCandidates: LibraryMatchCandidate[] = [...providerRates];
    for (const entry of localEntries) {
      mergedCandidates.push({
        entryId: Number(entry.id),
        externalAnimeId: String(
          entry.serviceLinks?.find((l) => l.service === effectivePrimaryService)?.externalAnimeId ??
            entry.id
        ),
        malId: entry.malId ?? null,
        title: entry.title,
        titleEn: entry.title_en ?? null,
        watchStatus: entry.watch_status as LibraryStatus,
        watchedEpisodes: entry.watched_episodes ?? 0,
        totalEpisodes: entry.episodes > 0 ? entry.episodes : null,
        personalRating: entry.personal_rating != null && entry.personal_rating > 0 ? entry.personal_rating : null,
      });
    }

    const index = buildLibraryMatchIndex(mergedCandidates);
    const items = rawItems.map((raw) => matchSeasonalItemWithLibrary(raw, index));

    const counts = {
      total: items.length,
      watching: items.filter((i) => i.userEntry?.isContinuing).length,
      planned: items.filter((i) => i.userEntry?.watchStatus === 'planned').length,
      onHold: items.filter((i) => i.userEntry?.isOnHold).length,
      sequels: items.filter((i) => i.isSequel).length,
      droppedPrequel: items.filter((i) => i.prequelMatch?.state === 'dropped').length,
    };

    return {
      season: options.season,
      year: options.year,
      service: effectivePrimaryService,
      catalogSources,
      items,
      counts,
    };
  }
}
