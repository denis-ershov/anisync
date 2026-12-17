import crypto from 'node:crypto';

import { cacheRead, cacheWrite } from '@/lib/cache/store';
import type {
  GameCatalogCardDto,
  GameCatalogSort,
  GameDetailDto,
  GamePlatformRef,
  GameRelatedItemDto,
  GameSystemRequirementsDto,
  GameTimeToBeatDto,
} from '@/lib/games/types';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('integrations:igdb');

const TWITCH_TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const IGDB_API_BASE = 'https://api.igdb.com/v4';
const IGDB_TIMEOUT_MS = 8_000;
const STEAM_TIMEOUT_MS = 4_500;

export interface IgdbCredentials {
  clientId: string;
  clientSecret: string;
  cacheScope: string;
}

export class IgdbApiError extends Error {
  status: number;
  code: 'AUTH_INVALID' | 'RATE_LIMITED' | 'UPSTREAM_ERROR' | 'NETWORK_ERROR';

  constructor(
    message: string,
    status: number,
    code: 'AUTH_INVALID' | 'RATE_LIMITED' | 'UPSTREAM_ERROR' | 'NETWORK_ERROR'
  ) {
    super(message);
    this.name = 'IgdbApiError';
    this.status = status;
    this.code = code;
  }
}

type CachedToken = {
  accessToken: string;
  expiresAtMs: number;
};

const tokenCache = new Map<string, CachedToken>();
const inFlightTokenRequests = new Map<string, Promise<string>>();

// Простой токен-бакет на процесс: IGDB допускает 4 req/s.
let lastRequestTs = 0;
async function throttleIgdbRequest() {
  const now = Date.now();
  const minGapMs = 260;
  const waitMs = Math.max(0, lastRequestTs + minGapMs - now);
  lastRequestTs = now + waitMs;
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}

function credsKey(creds: IgdbCredentials): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${creds.clientId}:${creds.clientSecret}`)
    .digest('hex')
    .slice(0, 16);
  return `${creds.cacheScope}:${hash}`;
}

async function fetchTwitchAppToken(creds: IgdbCredentials): Promise<CachedToken> {
  const body = new URLSearchParams({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    grant_type: 'client_credentials',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), IGDB_TIMEOUT_MS);

  try {
    const response = await fetch(TWITCH_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
      signal: controller.signal,
    });

    if (!response.ok) {
      if (response.status === 400 || response.status === 401 || response.status === 403) {
        throw new IgdbApiError('Неверный Twitch Client ID или Client Secret', response.status, 'AUTH_INVALID');
      }
      if (response.status === 429) {
        throw new IgdbApiError('Превышен лимит запросов Twitch OAuth', 429, 'RATE_LIMITED');
      }
      throw new IgdbApiError(`Ошибка авторизации Twitch (${response.status})`, response.status, 'UPSTREAM_ERROR');
    }

    const data = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) {
      throw new IgdbApiError('Twitch не вернул access_token', 502, 'UPSTREAM_ERROR');
    }

    const expiresInSec = Math.max(300, Number(data.expires_in ?? 3600) - 300);
    return {
      accessToken: data.access_token,
      expiresAtMs: Date.now() + expiresInSec * 1000,
    };
  } catch (error) {
    if (error instanceof IgdbApiError) throw error;
    throw new IgdbApiError('Не удалось связаться с Twitch OAuth', 503, 'NETWORK_ERROR');
  } finally {
    clearTimeout(timer);
  }
}

async function getAccessToken(creds: IgdbCredentials, forceRefresh = false): Promise<string> {
  const key = credsKey(creds);
  if (!forceRefresh) {
    const mem = tokenCache.get(key);
    if (mem && mem.expiresAtMs > Date.now() + 30_000) {
      return mem.accessToken;
    }

    const shared = await cacheRead<CachedToken>(`igdb:token:${key}`).catch(() => null);
    if (shared && shared.expiresAtMs > Date.now() + 30_000) {
      tokenCache.set(key, shared);
      return shared.accessToken;
    }
  } else {
    tokenCache.delete(key);
  }

  const existing = inFlightTokenRequests.get(key);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    const token = await fetchTwitchAppToken(creds);
    tokenCache.set(key, token);
    const ttlMs = Math.max(60_000, token.expiresAtMs - Date.now());
    await cacheWrite(`igdb:token:${key}`, token, ttlMs).catch(() => undefined);
    return token.accessToken;
  })();

  inFlightTokenRequests.set(key, promise);
  try {
    return await promise;
  } finally {
    if (inFlightTokenRequests.get(key) === promise) {
      inFlightTokenRequests.delete(key);
    }
  }
}

export function invalidateIgdbTokenCache(creds: IgdbCredentials) {
  tokenCache.delete(credsKey(creds));
}

async function igdbPost<T>(creds: IgdbCredentials, endpoint: string, apicalypseBody: string): Promise<T> {
  const run = async (forceRefresh: boolean): Promise<T> => {
    const token = await getAccessToken(creds, forceRefresh);
    await throttleIgdbRequest();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), IGDB_TIMEOUT_MS);
    try {
      const response = await fetch(`${IGDB_API_BASE}/${endpoint}`, {
        method: 'POST',
        headers: {
          'Client-ID': creds.clientId,
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'text/plain',
        },
        body: apicalypseBody,
        signal: controller.signal,
      });

      if (response.status === 401 && !forceRefresh) {
        return run(true);
      }
      if (response.status === 401 || response.status === 403) {
        throw new IgdbApiError('Доступ к IGDB отклонён (проверьте ключи)', response.status, 'AUTH_INVALID');
      }
      if (response.status === 429) {
        throw new IgdbApiError('Превышен лимит запросов IGDB (4 req/s)', 429, 'RATE_LIMITED');
      }
      if (!response.ok) {
        throw new IgdbApiError(`IGDB вернул статус ${response.status}`, response.status, 'UPSTREAM_ERROR');
      }

      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof IgdbApiError) throw error;
      throw new IgdbApiError('Не удалось получить ответ от IGDB', 503, 'NETWORK_ERROR');
    } finally {
      clearTimeout(timer);
    }
  };

  return run(false);
}

export function buildIgdbImageUrl(
  imageId: string | null | undefined,
  size: 't_cover_big' | 't_cover_big_2x' | 't_screenshot_big' | 't_1080p' = 't_cover_big_2x'
): string | null {
  if (!imageId) return null;
  const clean = String(imageId).trim();
  if (!clean) return null;
  return `https://images.igdb.com/igdb/image/upload/${size}/${clean}.jpg`;
}

function escapeApicalypseString(raw: string): string {
  return raw.replace(/["\\;\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function unixToIsoDate(ts: number | undefined | null): string | null {
  if (!ts || !Number.isFinite(ts)) return null;
  return new Date(ts * 1000).toISOString().slice(0, 10);
}

function unixToYear(ts: number | undefined | null): number | null {
  if (!ts || !Number.isFinite(ts)) return null;
  return new Date(ts * 1000).getUTCFullYear();
}

function normalizePlatformName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('pc (microsoft windows)')) return 'PC';
  if (lower.includes('playstation 5')) return 'PS5';
  if (lower.includes('playstation 4')) return 'PS4';
  if (lower.includes('xbox series')) return 'Xbox Series X|S';
  if (lower.includes('nintendo switch 2')) return 'Switch 2';
  if (lower.includes('nintendo switch')) return 'Switch';
  return name;
}

function mapPlatforms(raw: Array<{ id: number; name?: string; abbreviation?: string }> | undefined): GamePlatformRef[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: GamePlatformRef[] = [];
  for (const p of raw) {
    if (!p || typeof p.id !== 'number' || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push({
      id: p.id,
      name: normalizePlatformName(p.abbreviation || p.name || `Platform ${p.id}`),
    });
  }
  return out;
}

function roundRating(val: number | undefined | null): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return null;
  return Math.round(val);
}

type RawIgdbCard = {
  id: number;
  slug?: string;
  name: string;
  summary?: string;
  cover?: { image_id?: string };
  artworks?: Array<{ image_id?: string }>;
  screenshots?: Array<{ image_id?: string }>;
  genres?: Array<{ id: number; name: string }>;
  platforms?: Array<{ id: number; name?: string; abbreviation?: string }>;
  total_rating?: number;
  total_rating_count?: number;
  rating?: number;
  rating_count?: number;
  first_release_date?: number;
};

function mapCard(row: RawIgdbCard): Omit<GameCatalogCardDto, 'libraryEntry'> {
  const coverUrl = buildIgdbImageUrl(row.cover?.image_id, 't_cover_big_2x');
  const backdropId = row.artworks?.[0]?.image_id ?? row.screenshots?.[0]?.image_id ?? null;
  const backdropUrl = buildIgdbImageUrl(backdropId, 't_1080p');
  return {
    igdbId: row.id,
    slug: row.slug ?? null,
    title: row.name,
    summary: row.summary?.trim() || null,
    coverUrl,
    backdropUrl,
    releaseYear: unixToYear(row.first_release_date),
    firstReleaseDate: unixToIsoDate(row.first_release_date),
    genres: Array.isArray(row.genres) ? row.genres.map((g) => g.name).filter(Boolean) : [],
    platforms: mapPlatforms(row.platforms),
    igdbRating: roundRating(row.total_rating ?? row.rating),
    igdbRatingCount: row.total_rating_count ?? row.rating_count ?? null,
  };
}

export async function verifyIgdbCredentials(creds: IgdbCredentials): Promise<void> {
  const rows = await igdbPost<Array<{ id: number }>>(creds, 'games', 'fields id; limit 1;');
  if (!Array.isArray(rows)) {
    throw new IgdbApiError('Неожиданный ответ IGDB при проверке доступа', 502, 'UPSTREAM_ERROR');
  }
}

export async function listIgdbGames(
  creds: IgdbCredentials,
  params: {
    q?: string;
    platform?: number | null;
    genre?: number | null;
    sort?: GameCatalogSort;
    page?: number;
    pageSize?: number;
  }
): Promise<Array<Omit<GameCatalogCardDto, 'libraryEntry'>>> {
  const q = params.q ? escapeApicalypseString(params.q) : '';
  const platform = params.platform && Number.isInteger(params.platform) ? params.platform : null;
  const genre = params.genre && Number.isInteger(params.genre) ? params.genre : null;
  const sort: GameCatalogSort = params.sort ?? 'popular';
  const page = Math.max(1, Math.min(20, params.page ?? 1));
  const pageSize = Math.max(6, Math.min(36, params.pageSize ?? 24));
  const offset = (page - 1) * pageSize;

  const cacheId = `igdb:list:${creds.cacheScope}:${q}:${platform ?? ''}:${genre ?? ''}:${sort}:${page}:${pageSize}`;
  const cached = await cacheRead<Array<Omit<GameCatalogCardDto, 'libraryEntry'>>>(cacheId).catch(() => null);
  if (cached) {
    return cached;
  }

  const fields =
    'fields id,slug,name,summary,cover.image_id,artworks.image_id,screenshots.image_id,genres.name,platforms.name,platforms.abbreviation,total_rating,total_rating_count,rating,rating_count,first_release_date;';

  const whereParts: string[] = ['version_parent = null', 'cover != null'];
  if (platform) whereParts.push(`platforms = (${platform})`);
  if (genre) whereParts.push(`genres = (${genre})`);

  const nowSec = Math.floor(Date.now() / 1000);
  let sortClause = '';

  if (q) {
    // В IGDB search нельзя комбинировать с sort, но можно фильтровать where
    const query = [
      fields,
      `search "${q}";`,
      `where ${whereParts.join(' & ')};`,
      `limit ${pageSize};`,
      `offset ${offset};`,
    ].join('\n');

    const rows = await igdbPost<RawIgdbCard[]>(creds, 'games', query);
    const mapped = (Array.isArray(rows) ? rows : []).map(mapCard);
    await cacheWrite(cacheId, mapped, 10 * 60 * 1000).catch(() => undefined);
    return mapped;
  }

  if (sort === 'rating') {
    whereParts.push('total_rating != null', 'total_rating_count >= 50');
    sortClause = 'sort total_rating desc;';
  } else if (sort === 'newest') {
    whereParts.push(`first_release_date != null`, `first_release_date <= ${nowSec}`, 'total_rating_count >= 5');
    sortClause = 'sort first_release_date desc;';
  } else if (sort === 'upcoming') {
    whereParts.push(`first_release_date > ${nowSec}`);
    sortClause = 'sort first_release_date asc;';
  } else {
    // popular
    whereParts.push('total_rating_count >= 25');
    sortClause = 'sort total_rating_count desc;';
  }

  const query = [
    fields,
    `where ${whereParts.join(' & ')};`,
    sortClause,
    `limit ${pageSize};`,
    `offset ${offset};`,
  ].join('\n');

  const rows = await igdbPost<RawIgdbCard[]>(creds, 'games', query);
  const mapped = (Array.isArray(rows) ? rows : []).map(mapCard);
  await cacheWrite(cacheId, mapped, 10 * 60 * 1000).catch(() => undefined);
  return mapped;
}

function extractSteamAppId(websites?: Array<{ url?: string; category?: number }>): number | null {
  if (!Array.isArray(websites)) return null;
  for (const w of websites) {
    if (!w?.url) continue;
    const match = w.url.match(/store\.steampowered\.com\/app\/(\d+)/i);
    if (match?.[1]) {
      return Number(match[1]);
    }
  }
  return null;
}

function stripSteamHtml(html: string | undefined | null): string | null {
  if (!html) return null;
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractStorageHint(reqText: string | null): string | null {
  if (!reqText) return null;
  const match = reqText.match(/(\d+(?:[.,]\d+)?\s*(?:GB|ГБ|MB|МБ))/i);
  return match?.[1] ?? null;
}

async function fetchSteamEnrichment(
  steamAppId: number,
  locale: 'ru' | 'en'
): Promise<{
  pcRequirements: GameSystemRequirementsDto | null;
  achievementsCount: number | null;
}> {
  const cacheId = `steam:app:${steamAppId}:${locale}`;
  const cached = await cacheRead<{
    pcRequirements: GameSystemRequirementsDto | null;
    achievementsCount: number | null;
  }>(cacheId).catch(() => null);
  if (cached) return cached;

  const lang = locale === 'ru' ? 'russian' : 'english';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), STEAM_TIMEOUT_MS);

  try {
    const res = await fetch(
      `https://store.steampowered.com/api/appdetails?appids=${steamAppId}&l=${lang}`,
      { signal: controller.signal, headers: { Accept: 'application/json' } }
    );
    if (!res.ok) {
      return { pcRequirements: null, achievementsCount: null };
    }
    const json = (await res.json()) as Record<
      string,
      {
        success?: boolean;
        data?: {
          pc_requirements?: { minimum?: string; recommended?: string };
          achievements?: { total?: number };
        };
      }
    >;
    const entry = json[String(steamAppId)];
    if (!entry?.success || !entry.data) {
      return { pcRequirements: null, achievementsCount: null };
    }

    const minimum = stripSteamHtml(entry.data.pc_requirements?.minimum);
    const recommended = stripSteamHtml(entry.data.pc_requirements?.recommended);
    const pcRequirements: GameSystemRequirementsDto | null =
      minimum || recommended
        ? {
            minimum,
            recommended,
            storageHint: extractStorageHint(recommended || minimum),
          }
        : null;

    const achievementsCount =
      typeof entry.data.achievements?.total === 'number' ? entry.data.achievements.total : null;

    const result = { pcRequirements, achievementsCount };
    await cacheWrite(cacheId, result, 24 * 60 * 60 * 1000).catch(() => undefined);
    return result;
  } catch (err) {
    log.debug({ err, steamAppId }, 'Steam enrichment skipped');
    return { pcRequirements: null, achievementsCount: null };
  } finally {
    clearTimeout(timer);
  }
}

function resolveAgeRatingLabel(
  ratings?: Array<{ category?: number; rating?: number }>
): string | null {
  if (!Array.isArray(ratings)) return null;
  // PEGI (category 2): 1=3, 2=7, 3=12, 4=16, 5=18
  const pegiMap: Record<number, string> = { 1: 'PEGI 3', 2: 'PEGI 7', 3: 'PEGI 12', 4: 'PEGI 16', 5: 'PEGI 18' };
  const pegi = ratings.find((r) => r.category === 2 && r.rating && pegiMap[r.rating]);
  if (pegi?.rating) return pegiMap[pegi.rating];

  // ESRB (category 1): 6=RP, 7=EC, 8=E, 9=E10+, 10=T, 11=M, 12=AO
  const esrbMap: Record<number, string> = { 8: 'ESRB E', 9: 'ESRB E10+', 10: 'ESRB T', 11: 'ESRB M', 12: 'ESRB AO' };
  const esrb = ratings.find((r) => r.category === 1 && r.rating && esrbMap[r.rating]);
  if (esrb?.rating) return esrbMap[esrb.rating];
  return null;
}

function resolveRussianSupport(
  supports?: Array<{ language?: { name?: string }; language_support_type?: { name?: string } }>
): string | null {
  if (!Array.isArray(supports)) return null;
  const ruEntries = supports.filter((s) => s.language?.name?.toLowerCase() === 'russian');
  if (ruEntries.length === 0) return null;
  const types = new Set(ruEntries.map((s) => (s.language_support_type?.name || '').toLowerCase()));
  const hasAudio = types.has('audio');
  const hasSub = types.has('subtitles') || types.has('interface');
  if (hasAudio && hasSub) return 'audio_and_text';
  if (hasAudio) return 'audio';
  return 'text';
}

function secToHours(seconds: number | undefined | null): number | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.round((seconds / 3600) * 10) / 10;
}

export async function getIgdbGameDetails(
  creds: IgdbCredentials,
  igdbId: number,
  locale: 'ru' | 'en' = 'ru'
): Promise<Omit<GameDetailDto, 'libraryEntry'> | null> {
  const cacheId = `igdb:detail:${creds.cacheScope}:${igdbId}:${locale}`;
  const cached = await cacheRead<Omit<GameDetailDto, 'libraryEntry'>>(cacheId).catch(() => null);
  if (cached) {
    return cached;
  }

  const fields = [
    'id,slug,name,summary,storyline,url',
    'cover.image_id,artworks.image_id,screenshots.image_id',
    'genres.name,themes.name,game_modes.name,game_engines.name',
    'platforms.name,platforms.abbreviation',
    'involved_companies.developer,involved_companies.publisher,involved_companies.company.name',
    'language_supports.language.name,language_supports.language_support_type.name',
    'videos.name,videos.video_id',
    'websites.url,websites.category',
    'age_ratings.category,age_ratings.rating',
    'total_rating,total_rating_count,rating,rating_count,aggregated_rating,aggregated_rating_count,first_release_date',
    'dlcs.id,dlcs.slug,dlcs.name,dlcs.cover.image_id,dlcs.first_release_date,dlcs.total_rating',
    'expansions.id,expansions.slug,expansions.name,expansions.cover.image_id,expansions.first_release_date,expansions.total_rating',
    'similar_games.id,similar_games.slug,similar_games.name,similar_games.cover.image_id,similar_games.first_release_date,similar_games.total_rating',
  ].join(',');

  const [gameRows, ttbRows] = await Promise.all([
    igdbPost<Array<Record<string, any>>>(creds, 'games', `fields ${fields}; where id = ${igdbId}; limit 1;`),
    igdbPost<Array<{ hastily?: number; normally?: number; completely?: number; count?: number }>>(
      creds,
      'game_time_to_beats',
      `fields hastily,normally,completely,count; where game_id = ${igdbId}; limit 1;`
    ).catch(() => []),
  ]);

  const raw = gameRows?.[0];
  if (!raw) {
    return null;
  }

  const base = mapCard(raw as RawIgdbCard);
  const companies = Array.isArray(raw.involved_companies) ? raw.involved_companies : [];
  const developers = Array.from(
    new Set(
      companies
        .filter((c: any) => c?.developer && c?.company?.name)
        .map((c: any) => String(c.company.name))
    )
  ) as string[];
  const publishers = Array.from(
    new Set(
      companies
        .filter((c: any) => c?.publisher && c?.company?.name)
        .map((c: any) => String(c.company.name))
    )
  ) as string[];

  const websitesList = Array.isArray(raw.websites) ? raw.websites : [];
  const steamAppId = extractSteamAppId(websitesList);
  const officialUrl =
    websitesList.find((w: any) => w?.category === 1 && typeof w?.url === 'string')?.url ?? null;
  const steamUrl = steamAppId ? `https://store.steampowered.com/app/${steamAppId}` : null;

  const steamEnrichment = steamAppId
    ? await fetchSteamEnrichment(steamAppId, locale)
    : { pcRequirements: null, achievementsCount: null };

  const ttbRaw = ttbRows?.[0];
  const timeToBeat: GameTimeToBeatDto | null =
    ttbRaw && (ttbRaw.hastily || ttbRaw.normally || ttbRaw.completely)
      ? {
          hastilyHours: secToHours(ttbRaw.hastily),
          normallyHours: secToHours(ttbRaw.normally),
          completelyHours: secToHours(ttbRaw.completely),
          count: typeof ttbRaw.count === 'number' ? ttbRaw.count : null,
        }
      : null;

  const mapRelated = (items: any[]): GameRelatedItemDto[] =>
    (Array.isArray(items) ? items : [])
      .filter((item) => item && typeof item.id === 'number' && item.name)
      .slice(0, 12)
      .map((item) => ({
        igdbId: item.id,
        slug: item.slug ?? null,
        title: String(item.name),
        coverUrl: buildIgdbImageUrl(item.cover?.image_id, 't_cover_big'),
        releaseYear: unixToYear(item.first_release_date),
        igdbRating: roundRating(item.total_rating),
      }));

  const detail: Omit<GameDetailDto, 'libraryEntry'> = {
    ...base,
    storyline: typeof raw.storyline === 'string' && raw.storyline.trim() ? raw.storyline.trim() : null,
    criticRating: roundRating(raw.aggregated_rating),
    criticRatingCount: typeof raw.aggregated_rating_count === 'number' ? raw.aggregated_rating_count : null,
    ageRatingLabel: resolveAgeRatingLabel(raw.age_ratings),
    themes: Array.isArray(raw.themes) ? raw.themes.map((t: any) => t.name).filter(Boolean) : [],
    gameModes: Array.isArray(raw.game_modes) ? raw.game_modes.map((m: any) => m.name).filter(Boolean) : [],
    engines: Array.isArray(raw.game_engines) ? raw.game_engines.map((e: any) => e.name).filter(Boolean) : [],
    developers,
    publishers,
    russianSupport: resolveRussianSupport(raw.language_supports),
    screenshots: (Array.isArray(raw.screenshots) ? raw.screenshots : [])
      .map((s: any) => buildIgdbImageUrl(s?.image_id, 't_screenshot_big'))
      .filter((u: string | null): u is string => Boolean(u))
      .slice(0, 12),
    artworks: (Array.isArray(raw.artworks) ? raw.artworks : [])
      .map((a: any) => buildIgdbImageUrl(a?.image_id, 't_1080p'))
      .filter((u: string | null): u is string => Boolean(u))
      .slice(0, 6),
    videos: (Array.isArray(raw.videos) ? raw.videos : [])
      .filter((v: any) => v?.video_id)
      .slice(0, 4)
      .map((v: any) => ({ name: String(v.name || 'Trailer'), videoId: String(v.video_id) })),
    timeToBeat,
    steamAppId,
    steamAchievementsCount: steamEnrichment.achievementsCount,
    pcRequirements: steamEnrichment.pcRequirements,
    dlcs: mapRelated([...(raw.dlcs ?? []), ...(raw.expansions ?? [])]),
    similarGames: mapRelated(raw.similar_games ?? []),
    websites: {
      igdb: typeof raw.url === 'string' ? raw.url : base.slug ? `https://www.igdb.com/games/${base.slug}` : null,
      steam: steamUrl,
      official: officialUrl,
    },
  };

  await cacheWrite(cacheId, detail, 6 * 60 * 60 * 1000).catch(() => undefined);
  return detail;
}
