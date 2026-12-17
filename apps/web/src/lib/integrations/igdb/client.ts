import crypto from 'node:crypto';

import { checkRateLimit } from '@/lib/api/rate-limit';
import { cacheKey, getRedisClient } from '@/lib/cache/redis-client';
import { cacheRead, cacheWrite } from '@/lib/cache/store';
import type {
  GameCatalogCardDto,
  GameCatalogSort,
  GameDetailDto,
  GameLanguageBreakdownDto,
  GamePlatformRef,
  GamePlatformReleaseDateDto,
  GameRelatedItemDto,
  GameReleaseDatePrecision,
  GameReleaseItemDto,
  GameSystemRequirementsDto,
  GameTimeToBeatDto,
} from '@/lib/games/types';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('integrations:igdb');

const TWITCH_TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const IGDB_API_BASE = 'https://api.igdb.com/v4';
const IGDB_TIMEOUT_MS = 8_000;
const STEAM_TIMEOUT_MS = 4_500;
const MAX_TOKEN_CACHE_ENTRIES = 200;
const MAX_CONCURRENT_PER_APP = 8;

export interface IgdbCredentials {
  clientId: string;
  clientSecret: string;
  cacheScope: string;
}

export type IgdbErrorCode =
  | 'AUTH_INVALID'
  | 'IGDB_DISABLED'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'NETWORK_ERROR';

export class IgdbApiError extends Error {
  status: number;
  code: IgdbErrorCode;

  constructor(message: string, status: number, code: IgdbErrorCode) {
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
const inFlightQueries = new Map<string, Promise<unknown>>();

// Семафор на приложение (до 8 одновременно открытых запросов к IGDB, как требует документация IGDB)
type SemaphoreState = { active: number; waiters: Array<() => void> };
const appSemaphores = new Map<string, SemaphoreState>();

async function acquireAppSlot(scope: string): Promise<() => void> {
  let state = appSemaphores.get(scope);
  if (!state) {
    state = { active: 0, waiters: [] };
    appSemaphores.set(scope, state);
  }

  if (state.active >= MAX_CONCURRENT_PER_APP) {
    await new Promise<void>((resolve) => state!.waiters.push(resolve));
  }

  state.active += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const current = appSemaphores.get(scope);
    if (!current) return;
    current.active = Math.max(0, current.active - 1);
    const next = current.waiters.shift();
    if (next) {
      next();
    } else if (current.active === 0) {
      appSemaphores.delete(scope);
    }
  };
}

function setBoundedTokenCache(key: string, value: CachedToken) {
  if (tokenCache.has(key)) {
    tokenCache.delete(key);
  } else if (tokenCache.size >= MAX_TOKEN_CACHE_ENTRIES) {
    const oldestKey = tokenCache.keys().next().value;
    if (oldestKey) tokenCache.delete(oldestKey);
  }
  tokenCache.set(key, value);
}

/**
 * Строгий распределённый (Redis) + локальный ограничитель 4 req/s на конкретное приложение IGDB.
 * Гарантирует получение разрешения до отправки; при исчерпании бюджета ожидания бросает 429.
 */
export async function enforceIgdbRateLimit(
  scope: string,
  options?: { maxWaitMs?: number; limitPerSecond?: number }
): Promise<void> {
  const maxWaitMs = options?.maxWaitMs ?? 4_000;
  const limitPerSecond = options?.limitPerSecond ?? 4;
  const deadline = Date.now() + maxWaitMs;

  while (true) {
    const rate = await checkRateLimit(`igdb:${scope}`, limitPerSecond, 1);
    if (rate.allowed) {
      return;
    }

    const nowMs = Date.now();
    const remainingBudget = deadline - nowMs;
    if (remainingBudget <= 0) {
      throw new IgdbApiError('Превышен лимит запросов IGDB (4 req/s)', 429, 'RATE_LIMITED');
    }

    // Ждём до конца текущего 1-секундного окна с небольшим джиттером, чтобы избежать стадного эффекта
    const resetMs = Math.max(150, rate.resetAtSeconds * 1000 - nowMs);
    const jitterMs = Math.floor(Math.random() * 60);
    const sleepMs = Math.min(remainingBudget, Math.min(1_050, resetMs) + jitterMs);
    await new Promise((resolve) => setTimeout(resolve, sleepMs));
  }
}

async function deduplicateInFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightQueries.get(key) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }
  const promise = fn();
  inFlightQueries.set(key, promise);
  try {
    return await promise;
  } finally {
    if (inFlightQueries.get(key) === promise) {
      inFlightQueries.delete(key);
    }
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
      setBoundedTokenCache(key, shared);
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
    setBoundedTokenCache(key, token);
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

// Слоты истекают даже при аварийном завершении реплики. Время берём с сервера Redis.
const reserveSlot = `
  local t = redis.call('TIME')
  local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
  redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
  if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[1]) then return 0 end
  redis.call('ZADD', KEYS[1], now + tonumber(ARGV[2]), ARGV[3])
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
  return 1
`;

async function acquireSharedSlot(scope: string) {
  const redis = getRedisClient();
  if (!redis) return acquireAppSlot(scope);

  const key = cacheKey('igdb', 'slots', scope);
  const id = crypto.randomUUID();
  const deadline = Date.now() + 4000;
  do {
    const reserved = await redis.eval(reserveSlot, 1, key, MAX_CONCURRENT_PER_APP, IGDB_TIMEOUT_MS + 6000, id)
      .catch(() => { throw new IgdbApiError('Координатор IGDB недоступен', 503, 'NETWORK_ERROR'); });
    if (reserved === 1) {
      return async () => { await redis.zrem(key, id).catch(() => undefined); };
    }
    await new Promise((resolve) => setTimeout(resolve, 120 + Math.random() * 80));
  } while (Date.now() < deadline);
  throw new IgdbApiError('Все соединения IGDB заняты', 429, 'RATE_LIMITED');
}

async function igdbPost<T>(creds: IgdbCredentials, endpoint: string, apicalypseBody: string): Promise<T> {
  const run = async (forceRefresh: boolean): Promise<T> => {
    const token = await getAccessToken(creds, forceRefresh);
    const scope = crypto.createHash('sha256').update(creds.clientId).digest('hex');
    const releaseSlot = await acquireSharedSlot(scope);
    try {
      await enforceIgdbRateLimit(scope);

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
    } finally {
      await releaseSlot();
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

export function normalizePlatformName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('pc (microsoft windows)')) return 'PC';
  if (lower.includes('playstation 5')) return 'PS5';
  if (lower.includes('playstation 4')) return 'PS4';
  if (lower.includes('xbox series') || lower.includes('series x|s') || lower.includes('series x/s')) {
    return 'Xbox Series X|S';
  }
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

type RawIgdbArtwork = {
  image_id?: string;
  width?: number;
  height?: number;
  alpha_channel?: boolean;
  animated?: boolean;
};

type RawIgdbCard = {
  id: number;
  slug?: string;
  name: string;
  summary?: string;
  cover?: { image_id?: string };
  artworks?: RawIgdbArtwork[];
  screenshots?: Array<{ image_id?: string; width?: number; height?: number }>;
  genres?: Array<{ id: number; name: string }>;
  platforms?: Array<{ id: number; name?: string; abbreviation?: string }>;
  total_rating?: number;
  total_rating_count?: number;
  rating?: number;
  rating_count?: number;
  first_release_date?: number;
};

/**
 * Выбирает лучший широкий backdrop из IGDB artworks:
 * 1) широкий горизонтальный арт без прозрачности (исключает логотипы с alpha_channel=true);
 * 2) любой не-прозрачный горизонтальный/квадратный арт;
 * 3) fallback на широкий screenshot (если в artworks только логотипы);
 * 4) последний fallback — первый доступный artwork.
 */
export function pickBestArtworkBackdrop(
  artworks?: RawIgdbArtwork[],
  screenshots?: Array<{ image_id?: string; width?: number; height?: number }>
): string | null {
  const validArtworks = (Array.isArray(artworks) ? artworks : []).filter((a) => Boolean(a?.image_id));

  const opaqueArtworks = validArtworks.filter((a) => !a.alpha_channel && !a.animated);
  const wideOpaque = opaqueArtworks
    .filter((a) => {
      const w = a.width ?? 0;
      const h = a.height ?? 0;
      return w > 0 && h > 0 ? w / h >= 1.25 : true;
    })
    .sort((a, b) => (b.width ?? 0) - (a.width ?? 0));

  if (wideOpaque[0]?.image_id) {
    return buildIgdbImageUrl(wideOpaque[0].image_id, 't_1080p');
  }

  const landscapeOrUnknownOpaque = opaqueArtworks
    .filter((a) => !a.width || !a.height || a.width >= a.height)
    .sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  if (landscapeOrUnknownOpaque[0]?.image_id) {
    return buildIgdbImageUrl(landscapeOrUnknownOpaque[0].image_id, 't_1080p');
  }

  const firstScreenshot = (Array.isArray(screenshots) ? screenshots : []).find((s) => Boolean(s?.image_id));
  if (firstScreenshot?.image_id) {
    return buildIgdbImageUrl(firstScreenshot.image_id, 't_1080p');
  }

  return buildIgdbImageUrl(validArtworks[0]?.image_id, 't_1080p');
}

function mapCard(row: RawIgdbCard): Omit<GameCatalogCardDto, 'libraryEntry'> {
  const coverUrl = buildIgdbImageUrl(row.cover?.image_id, 't_cover_big_2x');
  const backdropUrl = pickBestArtworkBackdrop(row.artworks, row.screenshots);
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
    platforms?: number[];
    genre?: number | null;
    genres?: number[];
    sort?: GameCatalogSort;
    page?: number;
    pageSize?: number;
  }
): Promise<Array<Omit<GameCatalogCardDto, 'libraryEntry'>>> {
  const q = params.q ? escapeApicalypseString(params.q) : '';
  const platformIds = Array.from(
    new Set(
      [...(params.platforms ?? []), ...(params.platform ? [params.platform] : [])].filter(
        (id) => Number.isInteger(id) && id > 0
      )
    )
  ).sort((a, b) => a - b);
  const genreIds = Array.from(
    new Set(
      [...(params.genres ?? []), ...(params.genre ? [params.genre] : [])].filter(
        (id) => Number.isInteger(id) && id > 0
      )
    )
  ).sort((a, b) => a - b);
  const sort: GameCatalogSort = params.sort ?? 'trending';
  const page = Math.max(1, Math.min(20, params.page ?? 1));
  const pageSize = Math.max(6, Math.min(36, params.pageSize ?? 24));
  const offset = (page - 1) * pageSize;

  const cacheId = `igdb:list:v4:${creds.cacheScope}:${q}:${platformIds.join(',')}:${genreIds.join(',')}:${sort}:${page}:${pageSize}`;

  return deduplicateInFlight(cacheId, async () => {
    const cached = await cacheRead<Array<Omit<GameCatalogCardDto, 'libraryEntry'>>>(cacheId).catch(() => null);
    if (cached) {
      return cached;
    }

    const fields =
      'fields id,slug,name,summary,cover.image_id,artworks.image_id,artworks.width,artworks.height,artworks.alpha_channel,artworks.animated,screenshots.image_id,genres.name,platforms.name,platforms.abbreviation,total_rating,total_rating_count,rating,rating_count,first_release_date;';

    const whereParts: string[] = ['version_parent = null', 'cover != null'];
    if (platformIds.length > 0) whereParts.push(`platforms = (${platformIds.join(',')})`);
    if (genreIds.length > 0) whereParts.push(`genres = (${genreIds.join(',')})`);

    const nowSec = Math.floor(Date.now() / 1000);
    let sortClause = '';

    if (q) {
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

    if (sort === 'trending') {
      const yearCutoffSec = nowSec - 365 * 24 * 60 * 60;
      whereParts.push(`first_release_date >= ${yearCutoffSec}`, `first_release_date <= ${nowSec}`, 'total_rating_count >= 5');
      sortClause = 'sort total_rating_count desc;';
    } else if (sort === 'rating') {
      whereParts.push('total_rating != null', 'total_rating_count >= 50');
      sortClause = 'sort total_rating desc;';
    } else if (sort === 'newest') {
      whereParts.push(`first_release_date != null`, `first_release_date <= ${nowSec}`, 'total_rating_count >= 5');
      sortClause = 'sort first_release_date desc;';
    } else if (sort === 'upcoming') {
      whereParts.push(`first_release_date > ${nowSec}`);
      sortClause = 'sort first_release_date asc;';
    } else {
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
  });
}

/**
 * Подборка свежих высокооценённых хитов последних 2–3 месяцев для блока «В центре внимания».
 */
export async function listIgdbSpotlightGames(
  creds: IgdbCredentials
): Promise<Array<Omit<GameCatalogCardDto, 'libraryEntry'>>> {
  const cacheId = `igdb:spotlight:v2:${creds.cacheScope}`;

  return deduplicateInFlight(cacheId, async () => {
    const cached = await cacheRead<Array<Omit<GameCatalogCardDto, 'libraryEntry'>>>(cacheId).catch(() => null);
    if (cached) {
      return cached;
    }

    const fields =
      'fields id,slug,name,summary,cover.image_id,artworks.image_id,artworks.width,artworks.height,artworks.alpha_channel,artworks.animated,screenshots.image_id,genres.name,platforms.name,platforms.abbreviation,total_rating,total_rating_count,rating,rating_count,first_release_date;';
    const nowSec = Math.floor(Date.now() / 1000);
    const recentCutoffSec = nowSec - 90 * 24 * 60 * 60; // 3 месяца

    const recentQuery = [
      fields,
      `where version_parent = null & cover != null & artworks != null & first_release_date >= ${recentCutoffSec} & first_release_date <= ${nowSec} & total_rating >= 70 & total_rating_count >= 5;`,
      'sort total_rating_count desc;',
      'limit 8;',
    ].join('\n');

    let rows = await igdbPost<RawIgdbCard[]>(creds, 'games', recentQuery);
    let mapped = (Array.isArray(rows) ? rows : []).map(mapCard).filter((g) => Boolean(g.backdropUrl));

    if (mapped.length < 3) {
      const widerCutoffSec = nowSec - 180 * 24 * 60 * 60; // fallback: 6 месяцев
      const fallbackQuery = [
        fields,
        `where version_parent = null & cover != null & artworks != null & first_release_date >= ${widerCutoffSec} & first_release_date <= ${nowSec} & total_rating >= 70 & total_rating_count >= 5;`,
        'sort total_rating_count desc;',
        'limit 8;',
      ].join('\n');
      rows = await igdbPost<RawIgdbCard[]>(creds, 'games', fallbackQuery);
      mapped = (Array.isArray(rows) ? rows : []).map(mapCard).filter((g) => Boolean(g.backdropUrl));
    }

    const top = mapped.slice(0, 5);
    await cacheWrite(cacheId, top, 30 * 60 * 1000).catch(() => undefined);
    return top;
  });
}

type RawIgdbMonthlyGame = RawIgdbCard & {
  hypes?: number;
  involved_companies?: Array<{
    developer?: boolean;
    company?: { name?: string };
  }>;
};

type RawIgdbReleaseDateRow = {
  date?: number;
  platform?: { id: number; name?: string; abbreviation?: string };
  game?: RawIgdbMonthlyGame;
};

function pickDeveloperName(
  companies?: Array<{ developer?: boolean; company?: { name?: string } }>
): string | null {
  if (!Array.isArray(companies)) return null;
  const dev = companies.find((c) => c?.developer && c.company?.name);
  if (dev?.company?.name) return dev.company.name;
  return companies.find((c) => c?.company?.name)?.company?.name ?? null;
}

function releaseImportanceScore(item: {
  hypes: number | null;
  igdbRatingCount: number | null;
  igdbRating: number | null;
  backdropUrl: string | null;
}): number {
  return (
    (item.hypes ?? 0) * 3.2 +
    (item.igdbRatingCount ?? 0) * 2 +
    (item.igdbRating ?? 0) * 0.5 +
    (item.backdropUrl ? 8 : 0)
  );
}

/**
 * Календарь значимых игровых релизов за выбранный месяц (новые игры + крупные порты).
 */
export async function listIgdbMonthlyReleases(
  creds: IgdbCredentials,
  params: { year: number; month: number }
): Promise<Array<Omit<GameReleaseItemDto, 'libraryEntry'>>> {
  const year = Math.max(1980, Math.min(2035, Math.floor(params.year)));
  const month = Math.max(1, Math.min(12, Math.floor(params.month)));
  const mm = String(month).padStart(2, '0');
  const cacheId = `igdb:releases:v1:${creds.cacheScope}:${year}-${mm}`;

  return deduplicateInFlight(cacheId, async () => {
    const cached = await cacheRead<Array<Omit<GameReleaseItemDto, 'libraryEntry'>>>(cacheId).catch(
      () => null
    );
    if (cached) {
      return cached;
    }

    const startSec = Math.floor(Date.UTC(year, month - 1, 1, 0, 0, 0) / 1000);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const endSec = Math.floor(Date.UTC(year, month - 1, daysInMonth, 23, 59, 59) / 1000);
    const nowSec = Math.floor(Date.now() / 1000);

    const gameFields =
      'fields id,slug,name,summary,cover.image_id,artworks.image_id,artworks.width,artworks.height,artworks.alpha_channel,artworks.animated,screenshots.image_id,genres.name,platforms.name,platforms.abbreviation,involved_companies.developer,involved_companies.company.name,total_rating,total_rating_count,rating,rating_count,hypes,first_release_date;';

    const sortBy = endSec < nowSec ? 'sort total_rating_count desc;' : 'sort hypes desc;';

    const primaryQuery = [
      gameFields,
      `where version_parent = null & cover != null & first_release_date >= ${startSec} & first_release_date <= ${endSec} & (hypes >= 1 | total_rating_count >= 1);`,
      sortBy,
      'limit 120;',
    ].join('\n');

    let newRows = await igdbPost<RawIgdbMonthlyGame[]>(creds, 'games', primaryQuery);
    if (!Array.isArray(newRows) || newRows.length < 10) {
      const fallbackQuery = [
        gameFields,
        `where version_parent = null & cover != null & first_release_date >= ${startSec} & first_release_date <= ${endSec};`,
        'sort first_release_date asc;',
        'limit 60;',
      ].join('\n');
      const extraRows = await igdbPost<RawIgdbMonthlyGame[]>(creds, 'games', fallbackQuery).catch(
        () => []
      );
      const seenIds = new Set((Array.isArray(newRows) ? newRows : []).map((r) => r.id));
      newRows = [
        ...(Array.isArray(newRows) ? newRows : []),
        ...(Array.isArray(extraRows) ? extraRows.filter((r) => !seenIds.has(r.id)) : []),
      ];
    }

    // Второй запрос — крупные порты / релизы на новые платформы в этом месяце
    const portQuery = [
      'fields date,platform.id,platform.name,platform.abbreviation,game.id,game.slug,game.name,game.summary,game.cover.image_id,game.artworks.image_id,game.artworks.width,game.artworks.height,game.artworks.alpha_channel,game.artworks.animated,game.screenshots.image_id,game.genres.name,game.platforms.name,game.platforms.abbreviation,game.involved_companies.developer,game.involved_companies.company.name,game.total_rating,game.total_rating_count,game.rating,game.rating_count,game.hypes,game.first_release_date;',
      `where date >= ${startSec} & date <= ${endSec} & game.version_parent = null & game.cover != null & game.first_release_date < ${startSec} & (game.total_rating_count >= 15 | game.hypes >= 15);`,
      'sort game.total_rating_count desc;',
      'limit 40;',
    ].join('\n');

    const portRows = await igdbPost<RawIgdbReleaseDateRow[]>(creds, 'release_dates', portQuery).catch(
      () => []
    );

    const byId = new Map<number, Omit<GameReleaseItemDto, 'libraryEntry'>>();

    for (const row of newRows) {
      const iso = unixToIsoDate(row.first_release_date);
      if (!iso || !iso.startsWith(`${year}-${mm}-`)) continue;
      const day = Number(iso.slice(8, 10));
      if (!Number.isInteger(day) || day < 1 || day > daysInMonth) continue;

      const base = mapCard(row);
      byId.set(row.id, {
        ...base,
        releaseDate: iso,
        releaseDay: day,
        isPort: false,
        portPlatforms: [],
        studio: pickDeveloperName(row.involved_companies),
        hypes: typeof row.hypes === 'number' ? row.hypes : null,
        featured: false,
      });
    }

    for (const row of Array.isArray(portRows) ? portRows : []) {
      const g = row.game;
      if (!g || typeof g.id !== 'number' || !row.date) continue;
      if (byId.has(g.id)) continue;

      const iso = unixToIsoDate(row.date);
      if (!iso || !iso.startsWith(`${year}-${mm}-`)) continue;
      const day = Number(iso.slice(8, 10));
      if (!Number.isInteger(day) || day < 1 || day > daysInMonth) continue;

      const platName = row.platform
        ? normalizePlatformName(row.platform.abbreviation || row.platform.name || '')
        : '';

      const existingPort = byId.get(g.id);
      if (existingPort) {
        if (platName && !existingPort.portPlatforms.includes(platName)) {
          existingPort.portPlatforms.push(platName);
        }
        continue;
      }

      const base = mapCard(g);
      byId.set(g.id, {
        ...base,
        releaseDate: iso,
        releaseDay: day,
        isPort: true,
        portPlatforms: platName ? [platName] : [],
        studio: pickDeveloperName(g.involved_companies),
        hypes: typeof g.hypes === 'number' ? g.hypes : null,
        featured: false,
      });
    }

    // Берём топ-60 наиболее значимых релизов месяца (чтобы календарь оставался чистым и информативным)
    const ranked = Array.from(byId.values())
      .sort((a, b) => releaseImportanceScore(b) - releaseImportanceScore(a))
      .slice(0, 60);

    // В каждом дне отмечаем самый значимый релиз как featured
    const bestByDay = new Map<number, Omit<GameReleaseItemDto, 'libraryEntry'>>();
    for (const item of ranked) {
      const prev = bestByDay.get(item.releaseDay);
      if (!prev || releaseImportanceScore(item) > releaseImportanceScore(prev)) {
        bestByDay.set(item.releaseDay, item);
      }
    }
    for (const best of bestByDay.values()) {
      best.featured = true;
    }

    ranked.sort((a, b) => {
      if (a.releaseDay !== b.releaseDay) return a.releaseDay - b.releaseDay;
      return releaseImportanceScore(b) - releaseImportanceScore(a);
    });

    await cacheWrite(cacheId, ranked, 30 * 60 * 1000).catch(() => undefined);
    return ranked;
  });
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

export function stripSteamHtml(html: string | undefined | null): string | null {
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

type SteamEnrichmentResult = {
  pcRequirements: GameSystemRequirementsDto | null;
  achievementsCount: number | null;
  shortDescription: string | null;
  steamReleaseDate: string | null;
  controllerSupport: string | null;
  supportedLanguages: string | null;
};

const EMPTY_STEAM: SteamEnrichmentResult = {
  pcRequirements: null,
  achievementsCount: null,
  shortDescription: null,
  steamReleaseDate: null,
  controllerSupport: null,
  supportedLanguages: null,
};

async function fetchSteamEnrichment(
  steamAppId: number,
  locale: 'ru' | 'en'
): Promise<SteamEnrichmentResult> {
  const cacheId = `steam:app:v2:${steamAppId}:${locale}`;
  const cached = await cacheRead<SteamEnrichmentResult>(cacheId).catch(() => null);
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
      return EMPTY_STEAM;
    }
    const json = (await res.json()) as Record<
      string,
      {
        success?: boolean;
        data?: {
          short_description?: string;
          release_date?: { date?: string; coming_soon?: boolean };
          controller_support?: string;
          supported_languages?: string;
          pc_requirements?: { minimum?: string; recommended?: string };
          achievements?: { total?: number };
        };
      }
    >;
    const entry = json[String(steamAppId)];
    if (!entry?.success || !entry.data) {
      return EMPTY_STEAM;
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
    const shortDescription = stripSteamHtml(entry.data.short_description);
    const steamReleaseDate = entry.data.release_date?.date?.trim() || null;
    const controllerSupport = entry.data.controller_support?.trim() || null;
    const supportedLanguages = stripSteamHtml(entry.data.supported_languages);

    const result: SteamEnrichmentResult = {
      pcRequirements,
      achievementsCount,
      shortDescription,
      steamReleaseDate,
      controllerSupport,
      supportedLanguages,
    };
    await cacheWrite(cacheId, result, 24 * 60 * 60 * 1000).catch(() => undefined);
    return result;
  } catch (err) {
    log.debug({ err, steamAppId }, 'Steam enrichment skipped');
    return EMPTY_STEAM;
  } finally {
    clearTimeout(timer);
  }
}

function resolveAgeRatingLabel(
  ratings?: Array<{ category?: number; rating?: number }>
): string | null {
  if (!Array.isArray(ratings)) return null;
  const pegiMap: Record<number, string> = { 1: 'PEGI 3', 2: 'PEGI 7', 3: 'PEGI 12', 4: 'PEGI 16', 5: 'PEGI 18' };
  const pegi = ratings.find((r) => r.category === 2 && r.rating && pegiMap[r.rating]);
  if (pegi?.rating) return pegiMap[pegi.rating];

  const esrbMap: Record<number, string> = { 8: 'ESRB E', 9: 'ESRB E10+', 10: 'ESRB T', 11: 'ESRB M', 12: 'ESRB AO' };
  const esrb = ratings.find((r) => r.category === 1 && r.rating && esrbMap[r.rating]);
  if (esrb?.rating) return esrbMap[esrb.rating];
  return null;
}

export function buildLanguageBreakdown(
  supports: Array<{ language?: { name?: string }; language_support_type?: { name?: string } }> | undefined,
  steamLanguagesText: string | null
): { russianSupport: string | null; languages: GameLanguageBreakdownDto } {
  const audio = new Set<string>();
  const subtitles = new Set<string>();
  const iface = new Set<string>();

  if (Array.isArray(supports)) {
    for (const entry of supports) {
      const langName = entry?.language?.name?.trim();
      const typeName = (entry?.language_support_type?.name || '').toLowerCase();
      if (!langName) continue;
      if (typeName === 'audio') audio.add(langName);
      else if (typeName === 'subtitles') subtitles.add(langName);
      else if (typeName === 'interface') iface.add(langName);
    }
  }

  let russianSupport: string | null = null;
  const hasRuAudio = audio.has('Russian');
  const hasRuText = subtitles.has('Russian') || iface.has('Russian');
  if (hasRuAudio && hasRuText) russianSupport = 'audio_and_text';
  else if (hasRuAudio) russianSupport = 'audio';
  else if (hasRuText) russianSupport = 'text';

  return {
    russianSupport,
    languages: {
      audio: Array.from(audio),
      subtitles: Array.from(subtitles),
      interface: Array.from(iface),
      steamLanguagesText,
    },
  };
}

const IGDB_DATE_CATEGORY_PRECISION: Record<number, GameReleaseDatePrecision> = {
  0: 'day', // YYYYMMMMDD
  1: 'month', // YYYYMMMM
  2: 'year', // YYYY
  3: 'quarter', // YYYYQ1
  4: 'quarter', // YYYYQ2
  5: 'quarter', // YYYYQ3
  6: 'quarter', // YYYYQ4
  7: 'tba', // TBD
};

const IGDB_REGION_LABELS: Record<number, string> = {
  1: 'Europe',
  2: 'North America',
  3: 'Australia',
  4: 'New Zealand',
  5: 'Japan',
  6: 'China',
  7: 'Asia',
  8: 'Worldwide',
  9: 'Korea',
  10: 'Brazil',
};

export function mapReleaseDatesByPlatform(
  rawDates:
    | Array<{
        date?: number;
        human?: string;
        category?: number;
        region?: number;
        platform?: { name?: string; abbreviation?: string };
      }>
    | undefined
): GamePlatformReleaseDateDto[] {
  if (!Array.isArray(rawDates)) return [];
  const seen = new Map<string, { ts: number; dto: GamePlatformReleaseDateDto }>();

  for (const item of rawDates) {
    const rawName = item?.platform?.abbreviation || item?.platform?.name;
    if (!rawName) continue;
    const platformName = normalizePlatformName(rawName);
    const precision: GameReleaseDatePrecision =
      typeof item.category === 'number' && IGDB_DATE_CATEGORY_PRECISION[item.category]
        ? IGDB_DATE_CATEGORY_PRECISION[item.category]
        : item.date
          ? 'day'
          : 'tba';
    const region =
      typeof item.region === 'number' && IGDB_REGION_LABELS[item.region]
        ? IGDB_REGION_LABELS[item.region]
        : null;
    const isoDate = precision === 'day' ? unixToIsoDate(item.date) : null;
    const human = item.human?.trim() || isoDate || null;
    const ts = typeof item.date === 'number' && Number.isFinite(item.date) ? item.date : Number.MAX_SAFE_INTEGER;

    // Дедуплицируем по (платформа, регион, дата/human), сохраняя региональные релизы и точность
    const dedupKey = `${platformName}::${region ?? ''}::${isoDate ?? human ?? 'tba'}`;
    const existing = seen.get(dedupKey);
    if (!existing || ts < existing.ts) {
      seen.set(dedupKey, {
        ts,
        dto: {
          platformName,
          date: isoDate,
          human,
          precision,
          region,
        },
      });
    }
  }

  return Array.from(seen.values())
    .sort((a, b) => a.ts - b.ts)
    .map((x) => x.dto);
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
  const cacheId = `igdb:detail:v5:${creds.cacheScope}:${igdbId}:${locale}`;

  return deduplicateInFlight(cacheId, async () => {
    const cached = await cacheRead<Omit<GameDetailDto, 'libraryEntry'>>(cacheId).catch(() => null);
    if (cached) {
      return cached;
    }

    const fields = [
      'id,slug,name,summary,storyline,url',
      'cover.image_id,artworks.image_id,artworks.width,artworks.height,artworks.alpha_channel,artworks.animated,screenshots.image_id',
      'genres.name,themes.name,game_modes.name,player_perspectives.name,game_engines.name',
      'platforms.name,platforms.abbreviation',
      'release_dates.date,release_dates.human,release_dates.category,release_dates.region,release_dates.platform.name,release_dates.platform.abbreviation',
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
      : EMPTY_STEAM;

    const { russianSupport, languages } = buildLanguageBreakdown(
      raw.language_supports,
      steamEnrichment.supportedLanguages
    );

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

    const localizedSummary =
      locale === 'ru' && steamEnrichment.shortDescription
        ? steamEnrichment.shortDescription
        : null;

    const detail: Omit<GameDetailDto, 'libraryEntry'> = {
      ...base,
      localizedTitle: null,
      localizedSummary,
      storyline: typeof raw.storyline === 'string' && raw.storyline.trim() ? raw.storyline.trim() : null,
      criticRating: roundRating(raw.aggregated_rating),
      criticRatingCount: typeof raw.aggregated_rating_count === 'number' ? raw.aggregated_rating_count : null,
      ageRatingLabel: resolveAgeRatingLabel(raw.age_ratings),
      themes: Array.isArray(raw.themes) ? raw.themes.map((t: any) => t.name).filter(Boolean) : [],
      gameModes: Array.isArray(raw.game_modes) ? raw.game_modes.map((m: any) => m.name).filter(Boolean) : [],
      playerPerspectives: Array.isArray(raw.player_perspectives)
        ? raw.player_perspectives.map((p: any) => p.name).filter(Boolean)
        : [],
      engines: Array.isArray(raw.game_engines) ? raw.game_engines.map((e: any) => e.name).filter(Boolean) : [],
      developers,
      publishers,
      russianSupport,
      languages,
      releaseDatesByPlatform: mapReleaseDatesByPlatform(raw.release_dates),
      steamReleaseDate: steamEnrichment.steamReleaseDate,
      controllerSupport: steamEnrichment.controllerSupport,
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
  });
}
