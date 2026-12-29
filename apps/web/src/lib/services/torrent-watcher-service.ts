import { prepareMessage } from '@/lib/integrations/telegram/prepare';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';

import { db, torrentNotificationLog, torrentReleases, torrentWatchlist, userSettings } from '@/lib/db';
import { ProwlarrClient } from '@/lib/integrations/prowlarr/client';
import {
  sendTelegramRichMessage,
} from '@/lib/integrations/telegram/bot';
import {
  normalizeProgressScale,
  normalizeTelegramStyle,
  type TelegramTorrentEventType,
} from '@/lib/integrations/telegram/layout';
import { buildTelegramBackdropBannerUrl } from '@/lib/integrations/telegram/backdrop-banner';
import {
  resolveMediaVisualsByTitle,
  resolveMediaVisualsByTmdbId,
} from '@/lib/integrations/tmdb/backdrops';
import { isIndexerDownload } from '@/lib/integrations/telegram/download-token';
import { classifyRelease, episodeInfo } from '@/lib/integrations/telegram/episode';
import { env } from '@/lib/config';
import { cacheRead, cacheWrite } from '@/lib/cache/store';
import { createLogger } from '@/lib/observability/logger';
import { NotificationHubService } from '@/lib/services/notification-hub-service';
import {
  buildFallbackSearchQueries,
  buildSearchQueries,
  filterReleasesByPreferences,
  filterResultsByImdbOrTitle,
  filterResultsBySeason,
  hasJunkReleaseMarkers,
  isRussianTitleOrigin,
} from '@/lib/torrents/watcher/filters';
import {
  buildReleaseContentHash,
  computeReleaseIdentity,
  extractInfoHashFromMagnet,
  qualityLabel,
  type ProwlarrRelease,
} from '@/lib/torrents/watcher/identity';
import { extractEpisodeInfo, extractSeasonFromTitle } from '@/lib/torrents/watcher/parsers';
import { resolveReleaseLinks } from '@/lib/torrents/watcher/release-links';
import { torrentBytesToMagnet } from '@/lib/torrents/watcher/torrent-file';
import type { TorrentReleaseCandidate } from '@/lib/torrents/types';

const log = createLogger('torrents:watcher');

const CONCURRENCY = 5;
const TWS_CONCURRENCY = 2;
const TWS_ITEM_DELAY_MS = 1200;
const LAST_WATCHER_RUN_CACHE_KEY = 'torrents:watcher:last-run';
const LAST_WATCHER_RUN_TTL_MS = 24 * 60 * 60 * 1000;

export type WatcherScanStrategy = {
  concurrency: number;
  itemDelayMs: number;
  allowImdbFallback: boolean;
};

/**
 * Стратегия опроса индексатора.
 * Для OpenStream TWS снижаем burst-параллелизм, добавляем мягкий pacing между тайтлами
 * и отключаем пустой `imdbId`-only fallback (трекеры без нативного поиска по IMDb
 * возвращают на него ленту последних раздач и выжигают rate-limit).
 */
export function getWatcherScanStrategy(provider: 'tws' | 'prowlarr'): WatcherScanStrategy {
  if (provider === 'tws') {
    return {
      concurrency: TWS_CONCURRENCY,
      itemDelayMs: TWS_ITEM_DELAY_MS,
      allowImdbFallback: false,
    };
  }
  return {
    concurrency: CONCURRENCY,
    itemDelayMs: 0,
    allowImdbFallback: true,
  };
}

let lastWatcherRunAt: string | null = null;

async function recordLastWatcherRunAt(): Promise<string> {
  const ts = new Date().toISOString();
  lastWatcherRunAt = ts;
  await cacheWrite(LAST_WATCHER_RUN_CACHE_KEY, ts, LAST_WATCHER_RUN_TTL_MS).catch(() => undefined);
  return ts;
}

export function getLastTorrentWatcherRunAt() {
  return lastWatcherRunAt;
}

export async function getLastTorrentWatcherRunAtAsync(): Promise<string | null> {
  const shared = await cacheRead<string>(LAST_WATCHER_RUN_CACHE_KEY).catch(() => null);
  if (shared) {
    lastWatcherRunAt = shared;
    return shared;
  }
  return lastWatcherRunAt;
}

type WatchlistRow = typeof torrentWatchlist.$inferSelect;

function mapSize(value: unknown): number | null {
  if (value == null) {
    return null;
  }
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

async function resolveInfoHash(
  client: ProwlarrClient,
  release: ProwlarrRelease
): Promise<string | null> {
  const identity = computeReleaseIdentity(release);
  const magnet = release.magnetUrl || release.magnet || release.magnetLink;
  const fromMagnet = extractInfoHashFromMagnet(magnet);
  if (fromMagnet) {
    return fromMagnet;
  }
  if (release.infoHash || release.info_hash) {
    return String(release.infoHash || release.info_hash);
  }

  if (release.indexerId && release.guid) {
    try {
      const artifact = await client.getDownloadArtifact(release.indexerId, release.guid);
      const magnet =
        artifact.magnet ??
        (artifact.torrentBytes ? torrentBytesToMagnet(artifact.torrentBytes) : null);
      const hash = extractInfoHashFromMagnet(magnet);
      if (hash) {
        return hash;
      }
    } catch (error) {
      log.warn({ err: error, guid: release.guid }, 'Failed to resolve download link');
    }
  }

  return identity.primary;
}

async function resolveShowSearchYear(
  item: WatchlistRow,
  season: number | null
): Promise<string | null> {
  if (!item.tmdbId) {
    return null;
  }
  try {
    const { getShowSeasonAirYear } = await import('@/lib/integrations/tmdb/client');
    return await getShowSeasonAirYear(item.tmdbId, season);
  } catch (error) {
    log.warn({ err: error, itemId: item.id, tmdbId: item.tmdbId }, 'Season year lookup failed');
    return null;
  }
}

class MonitorUnavailable extends Error {}

async function searchForItem(
  client: ProwlarrClient,
  item: WatchlistRow,
  options?: {
    skipPreferencesFilter?: boolean;
  }
): Promise<ProwlarrRelease[]> {
  const effectiveSeason =
    item.targetSeason ??
    (item.type === 'tv'
      ? extractSeasonFromTitle(item.originalTitle) || extractSeasonFromTitle(item.title)
      : null);

  // Один запрос: «оригинальное название + год» без жёсткого фильтра categories,
  // т.к. RuTor/seleZen/NoName Club часто индексируют сериалы в нестандартные категории;
  // не-видео категории (аудио/книги/игры) отсекаются локально в filterResultsByImdbOrTitle.
  const searchYear = item.type === 'tv' ? await resolveShowSearchYear(item, effectiveSeason) : null;
  const queries = buildSearchQueries({
    imdbId: item.imdbId,
    title: item.title,
    originalTitle: item.originalTitle,
    year: item.year,
    searchYear,
  });

  log.info({ itemId: item.id, queries, searchYear }, '[search] Text queries to run');

  const mergeReleases = (found: ProwlarrRelease[]) => {
    for (const release of found) {
      try {
        const identity = computeReleaseIdentity(release);
        const key = identity.primary || release.guid || release.infoHash || release.title;
        if (key) {
          merged.set(String(key).toLowerCase(), release);
        }
      } catch (err) {
        log.warn({ err, title: release.title }, 'Skipping release with invalid identity');
      }
    }
  };

  const applyAllFilters = (pool: ProwlarrRelease[]) => {
    let filtered = filterResultsByImdbOrTitle(
      pool,
      item.imdbId,
      item.title,
      item.originalTitle,
      item.year,
      item.type
    );

    if (item.type === 'tv' && effectiveSeason) {
      filtered = filterResultsBySeason(filtered, effectiveSeason);
    }

    if (!options?.skipPreferencesFilter) {
      filtered = filterReleasesByPreferences(
        filtered,
        item.preferredQuality,
        item.preferredAudio,
        { isRussianOrigin }
      );
    } else {
      filtered = filtered.filter((release) => !hasJunkReleaseMarkers(release));
    }

    return filtered;
  };

  const isRussianOrigin = isRussianTitleOrigin(item.title, item.originalTitle);

  let failedQueries = 0;
  const merged = new Map<string, ProwlarrRelease>();
  for (const query of queries) {
    let found: ProwlarrRelease[] = [];
    try {
      found = await client.searchByQuery(query);
    } catch (err) {
      failedQueries++;
      log.warn(
        {
          itemId: item.id,
          query,
          error: err instanceof Error ? err.message : String(err),
        },
        'Не удалось получить результаты поиска Prowlarr'
      );
      continue;
    }
    mergeReleases(found);
  }

  let primaryFiltered = applyAllFilters(Array.from(merged.values()));

  // Каскадный fallback: если основной запрос не дал подходящих релизов
  // (расхождение года между TMDB и трекером или трекер лучше ищет по RU-названию / S01)
  if (primaryFiltered.length === 0) {
    const fallbackSteps = buildFallbackSearchQueries({
      imdbId: item.imdbId,
      title: item.title,
      originalTitle: item.originalTitle,
      year: item.year,
      searchYear,
      type: item.type,
      targetSeason: effectiveSeason,
    });

    for (const step of fallbackSteps) {
      let found: ProwlarrRelease[] = [];
      try {
        found = await client.searchByQuery(step.query);
      } catch (err) {
        log.warn(
          {
            itemId: item.id,
            query: step.query,
            error: err instanceof Error ? err.message : String(err),
          },
          '[search] Fallback Prowlarr query failed'
        );
        continue;
      }

      if (found.length > 0) {
        mergeReleases(found);
        primaryFiltered = applyAllFilters(Array.from(merged.values()));
        log.info(
          {
            itemId: item.id,
            fallbackQuery: step.query,
            foundRaw: found.length,
            matchedAfterFilters: primaryFiltered.length,
          },
          '[search] Fallback query completed'
        );
        if (primaryFiltered.length > 0) {
          break;
        }
      }
    }

    // Крайний fallback по IMDb ID без жёстких подкатегорий (только для Prowlarr;
    // в OpenStream TWS голый imdbId-запрос без текста возвращает главную страницу трекера и сжигает rate-limit)
    const strategy = getWatcherScanStrategy(client.provider);
    if (strategy.allowImdbFallback && primaryFiltered.length === 0 && /^tt\d+$/i.test(item.imdbId)) {
      try {
        const imdbFound = await client.searchByImdb(item.imdbId, {
          type: item.type === 'tv' ? 'tvsearch' : 'movie',
        });
        if (imdbFound.length > 0) {
          mergeReleases(imdbFound);
          primaryFiltered = applyAllFilters(Array.from(merged.values()));
          log.info(
            {
              itemId: item.id,
              imdbId: item.imdbId,
              foundRaw: imdbFound.length,
              matchedAfterFilters: primaryFiltered.length,
            },
            '[search] Fallback IMDb query completed'
          );
        }
      } catch (err) {
        log.warn(
          {
            itemId: item.id,
            imdbId: item.imdbId,
            error: err instanceof Error ? err.message : String(err),
          },
          '[search] Fallback IMDb query failed'
        );
      }
    }
  }

  if (
    !options?.skipPreferencesFilter &&
    failedQueries > 0 &&
    failedQueries === queries.length &&
    merged.size === 0
  ) {
    throw new MonitorUnavailable();
  }
  const results = Array.from(merged.values());

  log.info(
    {
      itemId: item.id,
      imdbId: item.imdbId,
      title: item.title,
      originalTitle: item.originalTitle,
      type: item.type,
      preferredAudio: item.preferredAudio,
      preferredQuality: item.preferredQuality,
      targetSeason: item.targetSeason,
      year: item.year,
      rawCount: results.length,
      rawTitles: results.map((r) => r.title).slice(0, 20),
    },
    '[search] Raw merged results'
  );

  let filtered = filterResultsByImdbOrTitle(
    results,
    item.imdbId,
    item.title,
    item.originalTitle,
    item.year,
    item.type
  );

  log.info(
    {
      itemId: item.id,
      afterImdbTitleFilter: filtered.length,
      dropped: results.length - filtered.length,
      droppedTitles: results
        .filter((r) => !filtered.includes(r))
        .map((r) => r.title)
        .slice(0, 15),
    },
    '[search] After filterResultsByImdbOrTitle'
  );

  if (item.type === 'tv' && effectiveSeason) {
    const beforeSeason = filtered.length;
    const beforeSeasonList = [...filtered];
    filtered = filterResultsBySeason(filtered, effectiveSeason);
    log.info(
      {
        itemId: item.id,
        targetSeason: effectiveSeason,
        afterSeasonFilter: filtered.length,
        dropped: beforeSeason - filtered.length,
        droppedTitles: beforeSeasonList
          .filter((r) => !filtered.includes(r))
          .map((r) => r.title)
          .slice(0, 15),
      },
      '[search] After filterResultsBySeason'
    );
  }

  if (!options?.skipPreferencesFilter) {
    const beforePrefs = filtered.length;
    const beforePrefsList = [...filtered];

    filtered = filterReleasesByPreferences(
      filtered,
      item.preferredQuality,
      item.preferredAudio,
      { isRussianOrigin }
    );

    log.info(
      {
        itemId: item.id,
        isRussianOrigin,
        preferredAudio: item.preferredAudio,
        preferredQuality: item.preferredQuality,
        afterPreferencesFilter: filtered.length,
        dropped: beforePrefs - filtered.length,
        droppedTitles: beforePrefsList
          .filter((r) => !filtered.includes(r))
          .map((r) => r.title)
          .slice(0, 15),
      },
      '[search] After filterReleasesByPreferences'
    );
  } else {
    // В режиме ручного поиска кандидатов фильтруем CAM/TS мусор, но сохраняем все релизы
    filtered = filtered.filter((release) => !hasJunkReleaseMarkers(release));
  }

  return filtered.sort((a, b) => {
    const seedersDiff = (b.seeders ?? 0) - (a.seeders ?? 0);
    if (seedersDiff !== 0) {
      return seedersDiff;
    }
    return (mapSize(b.size) ?? 0) - (mapSize(a.size) ?? 0);
  });
}

function pinnedIdentities(item: WatchlistRow): Set<string> {
  const values: string[] = item.pinnedReleaseKey ? [item.pinnedReleaseKey] : [];
  if (item.pinnedReleaseAliases) {
    try {
      const aliases: unknown = JSON.parse(item.pinnedReleaseAliases);
      if (Array.isArray(aliases)) {
        values.push(...aliases.filter((value): value is string => typeof value === 'string'));
      }
    } catch {
      // Keep the primary key when legacy aliases are malformed.
    }
  }
  return new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean));
}

function releaseMatchesPinned(release: ProwlarrRelease, pinned: Set<string>) {
  return computeReleaseIdentity(release).aliases.some((alias) => pinned.has(alias));
}

async function notifyChannels(input: {
  userId: number;
  item: WatchlistRow;
  release: ProwlarrRelease;
  releaseTitle: string;
  quality: string | null;
  size: number | null;
  seeders: number | null;
  changeType: TelegramTorrentEventType;
  /** Для ручной отправки: не писать in-app, если Telegram не сконфигурирован — всё равно логируем. */
  manual?: boolean;
}) {
  const [settings] = await db.select({ prefs: userSettings.notificationPreferences })
    .from(userSettings).where(eq(userSettings.userId, input.userId)).limit(1);
  if (!input.manual && settings?.prefs.torrents === false) return false;
  const links = resolveReleaseLinks(input.release);
  if (links.downloadUrl && !isIndexerDownload(links.downloadUrl)) links.downloadUrl = null;
  let plot = input.item.plot;
  if (input.changeType !== 'error' && !plot && settings?.prefs.telegramShowDescription !== false && input.item.imdbId) {
    try {
      const { findContentByImdb } = await import('@/lib/integrations/tmdb/client');
      const meta = await findContentByImdb(input.item.imdbId).catch(() => null);
      if (meta?.plot) {
        plot = meta.plot;
        void db
          .update(torrentWatchlist)
          .set({ plot: meta.plot })
          .where(eq(torrentWatchlist.id, input.item.id))
          .catch(() => undefined);
      }
    } catch {
      // noop
    }
  }

  const prefs = settings?.prefs;
  const telegramStyle = normalizeTelegramStyle(prefs?.telegramStyle);
  const telegramProgressScale = normalizeProgressScale(prefs?.telegramProgressScale);
  const sendTelegram = input.manual || prefs?.telegram !== false;
  const showMedia = sendTelegram && prefs?.telegramShowMedia !== false && input.changeType !== 'error';
  const showDescription = prefs?.telegramShowDescription !== false;

  const appBaseUrl = env.APP_BASE_URL || env.NEXT_PUBLIC_BASE_URL || null;
  const itemMediaType: 'movie' | 'tv' = input.item.type === 'movie' ? 'movie' : 'tv';
  const itemYear = input.item.year ? Number.parseInt(String(input.item.year), 10) : null;
  const customBackdrop = input.item.backdropUrl?.trim() || null;
  const customLogo = input.item.logoUrl?.trim() || null;
  const backdropUrl = showMedia
    ? await (async () => {
        const autoVisuals =
          customBackdrop && customLogo
            ? null
            : input.item.tmdbId && input.item.tmdbId > 0
              ? await resolveMediaVisualsByTmdbId(itemMediaType, input.item.tmdbId)
              : await resolveMediaVisualsByTitle(
                  input.item.originalTitle || input.item.title || input.item.imdbId,
                  {
                    altTitles: input.item.title ? [input.item.title] : [],
                    mediaType: itemMediaType,
                    year: Number.isFinite(itemYear) ? itemYear : null,
                  },
                );
        const visuals = {
          backdropUrl: customBackdrop ?? autoVisuals?.backdropUrl ?? null,
          isCleanBackdrop: customBackdrop ? true : (autoVisuals?.isCleanBackdrop ?? true),
          logoUrl: customLogo ?? autoVisuals?.logoUrl ?? null,
          logoLang: customLogo ? 'custom' : (autoVisuals?.logoLang ?? null),
          tmdbId: autoVisuals?.tmdbId ?? input.item.tmdbId,
          mediaType: autoVisuals?.mediaType ?? itemMediaType,
        };
        return buildTelegramBackdropBannerUrl(appBaseUrl, visuals, {
          mediaType: itemMediaType,
          tmdbId: input.item.tmdbId,
          watchlistId: customBackdrop || customLogo ? input.item.id : null,
          cacheBust: input.item.updatedAt ? input.item.updatedAt.getTime() : null,
          title: input.item.originalTitle || input.item.title || input.item.imdbId,
          altTitle: input.item.title,
          year: Number.isFinite(itemYear) ? itemYear : null,
        });
      })().catch(() => null)
    : null;

  const epInfo = episodeInfo(input.releaseTitle);
  const seasonNumber =
    input.item.type === 'movie' || input.changeType === 'error'
      ? null
      : (epInfo.season ?? input.item.targetSeason ?? input.item.airedSeason);
  const matches = seasonNumber != null && seasonNumber === input.item.airedSeason;
  let seasonTotal = matches ? input.item.seasonEpisodeCount : null;
  let airedEpisodes = matches ? input.item.airedEpisodes : null;

  const progressStaleMs = 6 * 60 * 60 * 1000;
  const isScheduleStale =
    !input.item.updatedAt || Date.now() - input.item.updatedAt.getTime() > progressStaleMs;
  const releaseAheadOfStoredAired =
    epInfo.end != null && airedEpisodes != null && epInfo.end > airedEpisodes;

  if (
    sendTelegram &&
    seasonNumber &&
    input.item.tmdbId &&
    (seasonTotal == null || airedEpisodes == null || isScheduleStale || releaseAheadOfStoredAired)
  ) {
    const { getShowEpisodeProgress } = await import('@/lib/integrations/tmdb/client');
    const progress = await getShowEpisodeProgress(input.item.tmdbId, seasonNumber).catch(() => null);
    if (progress?.season === seasonNumber) {
      seasonTotal = progress.totalEpisodes ?? seasonTotal;
      airedEpisodes = progress.airedEpisodes ?? airedEpisodes;
      // Сохраняем актуальный прогресс сезона обратно в torrent_watchlist
      if (
        progress.airedEpisodes !== input.item.airedEpisodes ||
        progress.totalEpisodes !== input.item.seasonEpisodeCount ||
        progress.season !== input.item.airedSeason
      ) {
        void db
          .update(torrentWatchlist)
          .set({
            airedSeason: progress.season,
            airedEpisodes: progress.airedEpisodes ?? input.item.airedEpisodes,
            seasonEpisodeCount: progress.totalEpisodes ?? input.item.seasonEpisodeCount,
            updatedAt: new Date(),
          })
          .where(eq(torrentWatchlist.id, input.item.id))
          .catch(() => undefined);
      }
    }
  }

  const richInput = {
    title: input.item.title || input.item.imdbId,
    originalTitle: input.item.originalTitle,
    releaseTitle: input.releaseTitle,
    imdbId: input.item.imdbId,
    year: input.item.year,
    genre: input.item.genre,
    rating: input.item.rating,
    plot,
    quality: input.quality,
    itemType: input.item.type,
    indexer: input.release.indexer ?? null,
    seeders: input.seeders,
    seasonNumber,
    seasonTotal,
    airedEpisodes,
    sizeBytes: input.size,
    backdropUrl,
    posterUrl: input.item.posterUrl,
    changeType: input.changeType,
    style: telegramStyle,
    progressScale: telegramProgressScale,
    showMedia,
    showDescription,
    appBaseUrl,
    links,
  };

  const delivery = await prepareMessage(richInput);

  const telegramOk =
    sendTelegram &&
    (await sendTelegramRichMessage({
      ...delivery,
      chatId: input.item.telegramChatId || prefs?.telegramChatId,
    }));

  await db.insert(torrentNotificationLog).values({
    userId: input.userId,
    imdbId: input.item.imdbId,
    releaseTitle: input.releaseTitle,
    notificationText: delivery.fallbackText,
    success: telegramOk,
  });

  await NotificationHubService.create({
    userId: input.userId,
    type: 'system',
    module: 'torrents',
    channel: 'in_app',
    title: `Torrent: ${input.item.title || input.item.imdbId}`,
    message: input.releaseTitle,
    payload: {
      imdbId: input.item.imdbId,
      releaseTitle: input.releaseTitle,
      changeType: input.changeType,
      manual: Boolean(input.manual),
    },
  });

  if (input.manual) {
    return telegramOk;
  }

  // Авто-watcher: in-app уже записан — считаем доставку успешной для счётчика.
  return true;
}

export function shouldAdoptExistingRelease(input: {
  huntingMode: boolean;
  sameContent: boolean;
  notificationCount: number;
}) {
  return input.huntingMode && input.sameContent && input.notificationCount === 0;
}

async function persistPinnedReleaseState(
  item: WatchlistRow,
  release: ProwlarrRelease,
  infoHash: string,
  title: string
) {
  const identity = computeReleaseIdentity(release);
  const existingAliases = Array.from(pinnedIdentities(item));
  const aliases = Array.from(
    new Set([infoHash.toLowerCase(), ...identity.aliases, ...existingAliases].filter(Boolean))
  );
  await db
    .update(torrentWatchlist)
    .set({
      pinnedReleaseKey: infoHash.toLowerCase(),
      pinnedReleaseAliases: JSON.stringify(aliases),
      pinnedReleaseTitle: title,
      updatedAt: new Date(),
    })
    .where(eq(torrentWatchlist.id, item.id));
}

async function findExistingRelease(
  imdbId: string,
  infoHash: string,
  candidateAliases: string[],
  pinnedAliases: Set<string>,
  isPinnedMatch: boolean
) {
  const [byExactHash] = await db
    .select()
    .from(torrentReleases)
    .where(and(eq(torrentReleases.imdbId, imdbId), eq(torrentReleases.infoHash, infoHash)))
    .limit(1);
  if (byExactHash) return byExactHash;

  // При обновлении раздачи на трекере (добавлены серии) btih меняется,
  // но trackerIdentity / закреплённые алиасы остаются прежними — ищем по ним.
  const lookupKeys = Array.from(
    new Set(
      [
        infoHash.toLowerCase(),
        ...candidateAliases.map((a) => a.toLowerCase()),
        ...(isPinnedMatch ? Array.from(pinnedAliases) : []),
      ].filter(Boolean)
    )
  );
  if (!lookupKeys.length) return undefined;

  const [byAlias] = await db
    .select()
    .from(torrentReleases)
    .where(and(eq(torrentReleases.imdbId, imdbId), inArray(torrentReleases.infoHash, lookupKeys)))
    .orderBy(desc(sql`COALESCE(${torrentReleases.lastUpdate}, ${torrentReleases.createdAt})`))
    .limit(1);
  return byAlias;
}

async function processItem(client: ProwlarrClient, item: WatchlistRow): Promise<number> {
  let releases = await searchForItem(client, item);
  const maxNotify = item.maxReleasesCount && item.maxReleasesCount > 0 ? item.maxReleasesCount : 1;
  const pinned = pinnedIdentities(item);
  const pinOnlyMode = pinned.size > 0 && maxNotify === 1;
  const huntingMode = pinned.size === 0 && maxNotify === 1;
  if (pinOnlyMode) {
    releases = releases.filter((release) => releaseMatchesPinned(release, pinned));
  } else if (pinned.size > 0) {
    releases.sort(
      (a, b) =>
        Number(releaseMatchesPinned(b, pinned)) - Number(releaseMatchesPinned(a, pinned))
    );
  }
  let notified = 0;
  const seenKeys = new Set<string>();

  for (const release of releases) {
    if (notified >= maxNotify) {
      break;
    }

    const infoHash = await resolveInfoHash(client, release);
    if (!infoHash || seenKeys.has(infoHash.toLowerCase())) {
      continue;
    }
    seenKeys.add(infoHash.toLowerCase());

    const title = release.title || infoHash;
    const size = mapSize(release.size);
    const quality = qualityLabel(release);
    const seeders = release.seeders ?? null;
    const tracker = release.indexer || release.tracker || null;
    const { contentHash, legacyHash } = buildReleaseContentHash(size, title);
    const episode = extractEpisodeInfo(title);
    const publishedAt = release.publishDate ? new Date(release.publishDate) : null;

    const identity = computeReleaseIdentity(release);
    const isPinnedMatch = pinned.size > 0 && releaseMatchesPinned(release, pinned);
    const existing = await findExistingRelease(
      item.imdbId,
      infoHash,
      identity.aliases,
      pinned,
      isPinnedMatch
    );

    let changeType: TelegramTorrentEventType | null = null;
    let persistedReleaseId: number | null = existing?.id ?? null;

    if (!existing) {
      const [inserted] = await db
        .insert(torrentReleases)
        .values({
          imdbId: item.imdbId,
          title,
          infoHash,
          quality,
          size: size ?? undefined,
          seeders: seeders ?? undefined,
          tracker,
          publishedAt: publishedAt && !Number.isNaN(publishedAt.getTime()) ? publishedAt : undefined,
          contentHash,
          currentEpisode: episode?.current,
          totalEpisodes: episode?.total ?? item.seasonEpisodeCount ?? undefined,
        })
        .returning({ id: torrentReleases.id });
      persistedReleaseId = inserted?.id ?? null;
      changeType = classifyRelease(title);
    } else {
      const sameContent =
        existing.contentHash === contentHash || existing.contentHash === legacyHash;
      if (sameContent) {
        if (
          shouldAdoptExistingRelease({
            huntingMode,
            sameContent,
            notificationCount: existing.notificationCount,
          })
        ) {
          const delivered = await notifyChannels({
            userId: item.userId,
            item,
            release,
            releaseTitle: title,
            quality,
            size,
            seeders,
            changeType: classifyRelease(title),
          });
          if (delivered) {
            await db
              .update(torrentReleases)
              .set({
                notificationCount: sql`${torrentReleases.notificationCount} + 1`,
                lastNotifiedAt: new Date(),
              })
              .where(eq(torrentReleases.id, existing.id));
            notified += 1;
            await persistPinnedReleaseState(item, release, infoHash, title);
          }
        }
        continue;
      }
      await db
        .update(torrentReleases)
        .set({
          infoHash,
          title,
          quality,
          size: size ?? existing.size,
          seeders: seeders ?? existing.seeders,
          tracker: tracker ?? existing.tracker,
          lastUpdate: new Date(),
          contentHash,
          currentEpisode: episode?.current ?? existing.currentEpisode,
          totalEpisodes: episode?.total ?? item.seasonEpisodeCount ?? existing.totalEpisodes,
        })
        .where(eq(torrentReleases.id, existing.id));
      changeType = classifyRelease(title, existing.title, existing.currentEpisode);
    }

    const delivered = await notifyChannels({
      userId: item.userId,
      item,
      release,
      releaseTitle: title,
      quality,
      size,
      seeders,
      changeType,
    });

    if (delivered) {
      if (persistedReleaseId != null) {
        await db
          .update(torrentReleases)
          .set({
            notificationCount: sql`${torrentReleases.notificationCount} + 1`,
            lastNotifiedAt: new Date(),
          })
          .where(eq(torrentReleases.id, persistedReleaseId));
      }
      notified += 1;
      if ((huntingMode && notified === 1) || isPinnedMatch) {
        await persistPinnedReleaseState(item, release, infoHash, title);
      }
    }
  }

  const now = new Date();
  const disable = item.notifyOnce && item.type === 'movie' && notified > 0;
  await db
    .update(torrentWatchlist)
    .set({
      lastChecked: now,
      updatedAt: now,
      ...(disable ? { enabled: false } : {}),
    })
    .where(eq(torrentWatchlist.id, item.id));

  return notified;
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
  delayMs = 0
): Promise<R[]> {
  const results: R[] = [];
  let index = 0;

  async function next(): Promise<void> {
    while (index < items.length) {
      const current = index;
      index += 1;
      results[current] = await worker(items[current]);
      if (delayMs > 0 && index < items.length) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(runners);
  return results;
}

export class TorrentWatcherService {
  static async listReleaseCandidates(
    userId: number,
    itemId: number
  ): Promise<TorrentReleaseCandidate[]> {
    const [item] = await db
      .select()
      .from(torrentWatchlist)
      .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
      .limit(1);
    if (!item) throw new Error('Watchlist item not found');
    const client = ProwlarrClient.fromEnv();
    if (!client) throw new Error('Prowlarr is not configured');

    const pinned = pinnedIdentities(item);
    const releases = await searchForItem(client, item, { skipPreferencesFilter: true });

    const seenPrimary = new Set<string>();
    const deduplicated: ProwlarrRelease[] = [];

    for (const release of releases) {
      try {
        const id = computeReleaseIdentity(release).primary;
        if (id && !seenPrimary.has(id)) {
          seenPrimary.add(id);
          deduplicated.push(release);
        }
      } catch {
        // Skip releases with uncomputable identity
      }
    }

    const isRussianOrigin = isRussianTitleOrigin(item.title, item.originalTitle);

    // Сортируем ВЕСЬ найденный пул: сначала закрепленные, затем подходящие по предпочтениям, затем по сидерам и размеру
    deduplicated.sort((a, b) => {
      const pinA = Number(releaseMatchesPinned(a, pinned));
      const pinB = Number(releaseMatchesPinned(b, pinned));
      if (pinA !== pinB) return pinB - pinA;

      const prefMatchA = Number(
        filterReleasesByPreferences([a], item.preferredQuality, item.preferredAudio, {
          isRussianOrigin,
        }).length > 0
      );
      const prefMatchB = Number(
        filterReleasesByPreferences([b], item.preferredQuality, item.preferredAudio, {
          isRussianOrigin,
        }).length > 0
      );
      if (prefMatchA !== prefMatchB) return prefMatchB - prefMatchA;

      const seedersDiff = (b.seeders ?? 0) - (a.seeders ?? 0);
      if (seedersDiff !== 0) return seedersDiff;
      return (mapSize(b.size) ?? 0) - (mapSize(a.size) ?? 0);
    });

    const CANDIDATES_DISPLAY_LIMIT = 100;
    const selected = deduplicated.slice(0, CANDIDATES_DISPLAY_LIMIT);

    return selected.flatMap((release) => {
      try {
        const identity = computeReleaseIdentity(release);
        if (!identity.primary) return [];
        const links = resolveReleaseLinks(release);
        return [
          {
            releaseKey: identity.primary,
            aliases: identity.aliases,
            title: release.title ?? identity.primary,
            quality: qualityLabel(release),
            size: mapSize(release.size),
            seeders: release.seeders ?? null,
            tracker: release.indexer || release.tracker || null,
            pinned: releaseMatchesPinned(release, pinned),
            magnetUrl: links.magnet,
            downloadUrl: links.downloadUrl,
            infoUrl: links.infoUrl,
            indexerId: release.indexerId,
            guid: release.guid,
          },
        ];
      } catch (err) {
        log.warn({ err, releaseTitle: release.title }, 'Candidate mapping error');
        return [];
      }
    });
  }

  static async notifyRelease(
    userId: number,
    itemId: number,
    input: {
      releaseKey: string;
      aliases?: string[];
      title?: string;
      quality?: string | null;
      size?: number | null;
      seeders?: number | null;
      tracker?: string | null;
      magnetUrl?: string | null;
      downloadUrl?: string | null;
      infoUrl?: string | null;
      indexerId?: number;
      guid?: string;
    }
  ): Promise<{ ok: boolean; telegramOk: boolean; reason?: string }> {
    const [item] = await db
      .select()
      .from(torrentWatchlist)
      .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
      .limit(1);
    if (!item) throw new Error('Watchlist item not found');

    let chatId = item.telegramChatId?.trim() || null;
    if (!chatId) {
      try {
        const [settings] = await db
          .select()
          .from(userSettings)
          .where(eq(userSettings.userId, userId))
          .limit(1);
        chatId = settings?.notificationPreferences?.telegramChatId?.trim() || null;
        if (chatId) {
          void db
            .update(torrentWatchlist)
            .set({ telegramChatId: chatId })
            .where(eq(torrentWatchlist.id, itemId))
            .catch(() => undefined);
        }
      } catch {
        // userSettings lookup failure shouldn't crash
      }
    }

    const finalChatId = chatId || process.env.TELEGRAM_CHAT_ID?.trim() || null;
    if (!process.env.TELEGRAM_BOT_TOKEN) {
      log.warn('Manual notify skipped: TELEGRAM_BOT_TOKEN is not configured');
      return { ok: false, telegramOk: false, reason: 'telegram_bot_not_configured' };
    }
    if (!finalChatId) {
      log.warn({ itemId, userId }, 'Manual notify skipped: Telegram chat ID is not configured');
      return { ok: false, telegramOk: false, reason: 'telegram_chat_not_configured' };
    }

    const wanted = new Set(
      [input.releaseKey, ...(input.aliases ?? [])]
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean)
    );
    if (!wanted.size) {
      throw new Error('Invalid release candidate');
    }

    let magnetUrl = input.magnetUrl?.trim() || null;
    let downloadUrl = input.downloadUrl?.trim() || null;
    let infoUrl = input.infoUrl?.trim() || null;
    let title = input.title?.trim() || input.releaseKey;
    let quality = input.quality ?? null;
    let size = input.size ?? null;
    let seeders = input.seeders ?? null;

    // 1. Если magnet отсутствует, но есть indexerId + guid — пытаемся точечно дотянуть артефакт (1 быстрый запрос)
    if (!magnetUrl && input.indexerId && input.guid) {
      try {
        const client = ProwlarrClient.fromEnv();
        if (client) {
          const artifact = await client.getDownloadArtifact(input.indexerId, input.guid);
          if (artifact.magnet) {
            magnetUrl = artifact.magnet;
          } else if (artifact.torrentBytes) {
            const parsed = torrentBytesToMagnet(artifact.torrentBytes);
            if (parsed) magnetUrl = parsed;
          }
        }
      } catch (error) {
        log.warn({ err: error, guid: input.guid }, 'Manual notify: magnet resolve artifact failed');
      }
    }

    // 2. Если ссылки или данные отсутствуют, ищем в локальной таблице torrentReleases
    if (!magnetUrl || !downloadUrl) {
      const dbReleases = await db
        .select()
        .from(torrentReleases)
        .where(eq(torrentReleases.imdbId, item.imdbId));

      const matched = dbReleases.find(
        (r) =>
          wanted.has(r.infoHash.toLowerCase()) ||
          Boolean(r.title && wanted.has(r.title.toLowerCase()))
      );

      if (matched) {
        if (!magnetUrl && /^(?:[a-f0-9]{40}|[a-z2-7]{32})$/i.test(matched.infoHash)) {
          magnetUrl = `magnet:?xt=urn:btih:${matched.infoHash}`;
        }
        title = input.title?.trim() || matched.title || input.releaseKey;
        quality = quality ?? matched.quality;
        size = size ?? matched.size;
        seeders = seeders ?? matched.seeders;
      }
    }

    // 3. Крайний fallback: если совсем нет данных о названии/ссылках, только тогда ищем через searchForItem
    if (!magnetUrl && !downloadUrl && !infoUrl && (!input.title || input.title === input.releaseKey)) {
      try {
        const client = ProwlarrClient.fromEnv();
        if (client) {
          const releases = await searchForItem(client, item, { skipPreferencesFilter: true });
          const release = releases.find((candidate) =>
            computeReleaseIdentity(candidate).aliases.some((alias) => wanted.has(alias))
          );
          if (release) {
            const resolved = resolveReleaseLinks(release);
            magnetUrl = resolved.magnet;
            downloadUrl = resolved.downloadUrl;
            infoUrl = resolved.infoUrl;
            title = release.title || title;
            quality = quality ?? qualityLabel(release);
            size = size ?? mapSize(release.size);
            seeders = seeders ?? release.seeders ?? null;
          }
        }
      } catch (err) {
        log.warn({ err }, 'Manual notify: fallback searchForItem failed, proceeding with available data');
      }
    }

    const manualReleaseObj: ProwlarrRelease = {
      title,
      magnetUrl: magnetUrl || undefined,
      downloadUrl: downloadUrl || undefined,
      link: infoUrl || undefined,
      indexer: input.tracker || undefined,
      size: size ?? undefined,
      seeders: seeders ?? undefined,
    };

    const telegramOk = await notifyChannels({
      userId,
      item: { ...item, telegramChatId: finalChatId },
      release: manualReleaseObj,
      releaseTitle: title,
      quality,
      size,
      seeders,
      changeType: classifyRelease(title),
      manual: true,
    });

    // Синхронизируем отправленный вручную релиз в torrent_releases и pinnedReleaseTitle
    try {
      const manualInfoHash =
        extractInfoHashFromMagnet(magnetUrl) || input.releaseKey.trim().toLowerCase();
      if (manualInfoHash) {
        const pinned = pinnedIdentities(item);
        const isPinned =
          pinned.size > 0 &&
          Array.from(wanted).some((key) => pinned.has(key));
        const existing = await findExistingRelease(
          item.imdbId,
          manualInfoHash,
          Array.from(wanted),
          pinned,
          isPinned
        );
        const { contentHash } = buildReleaseContentHash(size, title);
        const episode = extractEpisodeInfo(title);
        const now = new Date();
        if (existing) {
          await db
            .update(torrentReleases)
            .set({
              infoHash: manualInfoHash,
              title,
              quality: quality ?? existing.quality,
              size: size ?? existing.size,
              seeders: seeders ?? existing.seeders,
              tracker: input.tracker ?? existing.tracker,
              lastUpdate: now,
              contentHash,
              currentEpisode: episode?.current ?? existing.currentEpisode,
              totalEpisodes: episode?.total ?? item.seasonEpisodeCount ?? existing.totalEpisodes,
              ...(telegramOk
                ? {
                    notificationCount: sql`${torrentReleases.notificationCount} + 1`,
                    lastNotifiedAt: now,
                  }
                : {}),
            })
            .where(eq(torrentReleases.id, existing.id));
        } else {
          await db.insert(torrentReleases).values({
            imdbId: item.imdbId,
            title,
            infoHash: manualInfoHash,
            quality,
            size: size ?? undefined,
            seeders: seeders ?? undefined,
            tracker: input.tracker ?? null,
            contentHash,
            currentEpisode: episode?.current,
            totalEpisodes: episode?.total ?? item.seasonEpisodeCount ?? undefined,
            lastUpdate: now,
            notificationCount: telegramOk ? 1 : 0,
            lastNotifiedAt: telegramOk ? now : null,
          });
        }
        if (isPinned) {
          await persistPinnedReleaseState(item, manualReleaseObj, manualInfoHash, title);
        }
      }
    } catch (err) {
      log.warn({ err, itemId }, 'Manual notify: failed to sync release state to DB');
    }

    return { ok: telegramOk, telegramOk };
  }

  static async scanDueItems(): Promise<{
    scanned: number;
    notified: number;
    skipped: boolean;
    reason?: string;
  }> {
    const client = ProwlarrClient.fromEnv();
    if (!client) {
      await recordLastWatcherRunAt();
      return { scanned: 0, notified: 0, skipped: true, reason: 'prowlarr_not_configured' };
    }

    const rows = await db
      .select()
      .from(torrentWatchlist)
      .where(
        and(
          eq(torrentWatchlist.enabled, true),
          sql`(
            ${torrentWatchlist.checkInterval} IS NULL
            OR ${torrentWatchlist.lastChecked} IS NULL
            OR ${torrentWatchlist.lastChecked} <= NOW() - (${torrentWatchlist.checkInterval} * INTERVAL '1 minute')
          )`
        )
      )
      .orderBy(sql`${torrentWatchlist.lastChecked} ASC NULLS FIRST`, asc(torrentWatchlist.id))
      .limit(200);
    if (!rows.length) {
      await recordLastWatcherRunAt();
      return { scanned: 0, notified: 0, skipped: false };
    }

    const strategy = getWatcherScanStrategy(client.provider);
    const counts = await mapPool(
      rows,
      strategy.concurrency,
      async (item) => {
        try {
          return await processItem(client, item);
        } catch (error) {
          if (error instanceof MonitorUnavailable) {
            log.warn({ id: item.id }, 'Индексатор недоступен при проверке записи мониторинга');
          } else {
            log.error({ id: item.id }, 'Не удалось обработать запись мониторинга');
          }
          await db
            .update(torrentWatchlist)
            .set({ lastChecked: new Date(), updatedAt: new Date() })
            .where(eq(torrentWatchlist.id, item.id));
          return 0;
        }
      },
      strategy.itemDelayMs
    );

    await recordLastWatcherRunAt();
    return {
      scanned: rows.length,
      notified: counts.reduce((sum, value) => sum + value, 0),
      skipped: false,
    };
  }
}
