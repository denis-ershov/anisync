import { and, desc, eq, sql } from 'drizzle-orm';

import { db, torrentReleases, torrentWatchlist } from '@/lib/db';
import { buildTelegramBackdropBannerUrl } from '@/lib/integrations/telegram/backdrop-banner';
import {
  resolveMediaVisualsByTitle,
  resolveMediaVisualsByTmdbId,
} from '@/lib/integrations/tmdb/backdrops';
import { findContentByImdb, getShowEpisodeProgress } from '@/lib/integrations/tmdb/client';
import { classifyRelease, episodeInfo } from './episode';
import type {
  FormatTorrentRichMessageInput,
  TelegramProgressScale,
  TelegramRichStyle,
} from './types';

export type WatchlistPreviewSource = {
  id: number;
  title: string;
  type: string;
  year: string | null;
  imdbId: string;
  hasRelease: boolean;
};

export async function listUserWatchlistPreviewSources(
  userId: number,
): Promise<WatchlistPreviewSource[]> {
  const rows = await db
    .select({
      id: torrentWatchlist.id,
      title: torrentWatchlist.title,
      imdbId: torrentWatchlist.imdbId,
      type: torrentWatchlist.type,
      year: torrentWatchlist.year,
      pinnedReleaseTitle: torrentWatchlist.pinnedReleaseTitle,
    })
    .from(torrentWatchlist)
    .where(eq(torrentWatchlist.userId, userId))
    .orderBy(
      desc(torrentWatchlist.enabled),
      desc(sql`COALESCE(${torrentWatchlist.lastChecked}, ${torrentWatchlist.updatedAt})`),
      desc(torrentWatchlist.id),
    )
    .limit(25);

  return rows.map((row) => ({
    id: row.id,
    title: row.title || row.imdbId,
    type: row.type || 'movie',
    year: row.year ?? null,
    imdbId: row.imdbId,
    hasRelease: Boolean(row.pinnedReleaseTitle),
  }));
}

export async function buildLiveWatchlistMessageInput(options: {
  userId: number;
  watchlistItemId: number;
  style: TelegramRichStyle;
  progressScale: TelegramProgressScale;
  showMedia: boolean;
  showDescription: boolean;
  appBaseUrl: string;
}): Promise<FormatTorrentRichMessageInput | null> {
  const [item] = await db
    .select()
    .from(torrentWatchlist)
    .where(
      and(
        eq(torrentWatchlist.id, options.watchlistItemId),
        eq(torrentWatchlist.userId, options.userId),
      ),
    )
    .limit(1);

  if (!item) return null;

  const [latestRelease] = await db
    .select()
    .from(torrentReleases)
    .where(eq(torrentReleases.imdbId, item.imdbId))
    .orderBy(desc(sql`COALESCE(${torrentReleases.lastUpdate}, ${torrentReleases.createdAt})`))
    .limit(1);

  const releaseTitle =
    latestRelease?.title?.trim() ||
    item.pinnedReleaseTitle?.trim() ||
    `${item.title || item.imdbId}${item.year ? ` (${item.year})` : ''}`;

  const epInfo = episodeInfo(releaseTitle);
  const isMovie = item.type === 'movie';
  const seasonNumber = isMovie
    ? null
    : (epInfo.season ?? item.targetSeason ?? item.airedSeason ?? 1);

  let tmdbId = item.tmdbId ?? null;
  let plot = item.plot ?? null;
  let rating = item.rating ?? null;
  let genre = item.genre ?? null;
  let year = item.year ?? null;

  if (!tmdbId || (!plot && options.showDescription)) {
    const freshMeta = await findContentByImdb(item.imdbId, 'ru', {
      targetSeason: seasonNumber,
    }).catch(() => null);
    if (freshMeta) {
      tmdbId = freshMeta.tmdbId ?? tmdbId;
      plot = plot || freshMeta.plot || null;
      rating = rating || freshMeta.rating || null;
      genre = genre || freshMeta.genre || null;
      year = year || freshMeta.year || null;
    }
  }

  let seasonTotal =
    seasonNumber != null && seasonNumber === item.airedSeason
      ? (item.seasonEpisodeCount ?? latestRelease?.totalEpisodes ?? null)
      : (latestRelease?.totalEpisodes ?? null);
  let airedEpisodes =
    seasonNumber != null && seasonNumber === item.airedSeason
      ? (item.airedEpisodes ?? null)
      : null;

  // Подтягиваем актуальные данные о вышедших и общих сериях сезона из TMDB
  if (!isMovie && tmdbId && seasonNumber) {
    const progress = await getShowEpisodeProgress(tmdbId, seasonNumber).catch(() => null);
    if (progress?.season === seasonNumber) {
      seasonTotal = progress.totalEpisodes ?? seasonTotal;
      airedEpisodes = progress.airedEpisodes ?? airedEpisodes;

      if (
        progress.airedEpisodes !== item.airedEpisodes ||
        progress.totalEpisodes !== item.seasonEpisodeCount ||
        progress.season !== item.airedSeason ||
        tmdbId !== item.tmdbId
      ) {
        void db
          .update(torrentWatchlist)
          .set({
            tmdbId,
            airedSeason: progress.season,
            airedEpisodes: progress.airedEpisodes ?? item.airedEpisodes,
            seasonEpisodeCount: progress.totalEpisodes ?? item.seasonEpisodeCount,
            ...(plot && !item.plot ? { plot } : {}),
            updatedAt: new Date(),
          })
          .where(eq(torrentWatchlist.id, item.id))
          .catch(() => undefined);
      }
    }
  }

  const mediaType: 'movie' | 'tv' = isMovie ? 'movie' : 'tv';
  const parsedYear = year ? Number.parseInt(String(year), 10) : null;
  const customBackdrop = item.backdropUrl?.trim() || null;
  const customLogo = item.logoUrl?.trim() || null;
  const backdropUrl = options.showMedia
    ? await (async () => {
        const autoVisuals =
          customBackdrop && customLogo
            ? null
            : tmdbId && tmdbId > 0
              ? await resolveMediaVisualsByTmdbId(mediaType, tmdbId)
              : await resolveMediaVisualsByTitle(item.originalTitle || item.title || item.imdbId, {
                  altTitles: item.title ? [item.title] : [],
                  mediaType,
                  year: Number.isFinite(parsedYear) ? parsedYear : null,
                });
        const visuals = {
          backdropUrl: customBackdrop ?? autoVisuals?.backdropUrl ?? null,
          isCleanBackdrop: customBackdrop ? true : (autoVisuals?.isCleanBackdrop ?? true),
          logoUrl: customLogo ?? autoVisuals?.logoUrl ?? null,
          logoLang: customLogo ? 'custom' : (autoVisuals?.logoLang ?? null),
          tmdbId: autoVisuals?.tmdbId ?? tmdbId,
          mediaType: autoVisuals?.mediaType ?? mediaType,
        };
        return buildTelegramBackdropBannerUrl(options.appBaseUrl, visuals, {
          mediaType,
          tmdbId,
          watchlistId: customBackdrop || customLogo ? item.id : null,
          cacheBust: item.updatedAt ? item.updatedAt.getTime() : null,
          title: item.originalTitle || item.title || item.imdbId,
          altTitle: item.title,
          year: Number.isFinite(parsedYear) ? parsedYear : null,
        });
      })().catch(() => null)
    : null;

  const safeDemoUrl = new URL('/torrents', options.appBaseUrl).href;

  return {
    title: item.title || item.imdbId,
    originalTitle: item.originalTitle,
    releaseTitle,
    imdbId: item.imdbId,
    year,
    genre,
    rating,
    plot,
    quality: latestRelease?.quality ?? item.preferredQuality ?? null,
    itemType: isMovie ? 'movie' : 'tv',
    indexer: latestRelease?.tracker ?? null,
    seeders: latestRelease?.seeders ?? null,
    sizeBytes: latestRelease?.size ?? null,
    backdropUrl,
    posterUrl: item.posterUrl,
    seasonNumber,
    seasonTotal,
    airedEpisodes,
    changeType: classifyRelease(releaseTitle),
    style: options.style,
    progressScale: options.progressScale,
    showMedia: options.showMedia,
    showDescription: options.showDescription,
    appBaseUrl: options.appBaseUrl,
    links: {
      downloadUrl: safeDemoUrl,
      infoUrl: safeDemoUrl,
    },
  };
}
