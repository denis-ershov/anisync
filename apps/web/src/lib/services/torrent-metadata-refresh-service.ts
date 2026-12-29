import { and, desc, eq, sql } from 'drizzle-orm';

import {
  db,
  torrentMetadataRefreshFields,
  torrentReleases,
  torrentWatchlist,
  userSettings,
  type TorrentMetadataRefreshField,
} from '@/lib/db';
import {
  findContentByImdb,
  getShowEpisodeForDisplay,
  getShowEpisodeProgress,
} from '@/lib/integrations/tmdb/client';
import {
  resolveMediaVisualsByTitle,
  resolveMediaVisualsByTmdbId,
} from '@/lib/integrations/tmdb/backdrops';
import { MovieDigitalReleaseDateService } from '@/lib/services/movie-digital-release-date-service';
import { createLogger } from '@/lib/observability/logger';
import type { TorrentWatchlistItem } from '@/lib/torrents/types';

const log = createLogger('services:torrent-metadata-refresh');

export const STALE_TORRENT_METADATA_MS = Number.parseInt(
  process.env.TORRENT_METADATA_STALE_MS ?? '86400000', // 24 hours
  10
);

export const DEFAULT_TORRENT_METADATA_REFRESH_FIELDS: TorrentMetadataRefreshField[] = [
  ...torrentMetadataRefreshFields,
];

export class NoMetadataFieldsSelectedError extends Error {
  readonly code = 'NO_FIELDS_SELECTED';

  constructor(message = 'Select at least one metadata field to refresh') {
    super(message);
    this.name = 'NoMetadataFieldsSelectedError';
  }
}

export function normalizeRefreshFields(fields?: unknown): TorrentMetadataRefreshField[] {
  if (!Array.isArray(fields)) {
    return [...DEFAULT_TORRENT_METADATA_REFRESH_FIELDS];
  }
  const allowed = new Set<string>(DEFAULT_TORRENT_METADATA_REFRESH_FIELDS);
  return Array.from(
    new Set(fields.filter((f): f is TorrentMetadataRefreshField => typeof f === 'string' && allowed.has(f)))
  );
}

export function computeMetadataUpdate(
  row: typeof torrentWatchlist.$inferSelect,
  metadata: {
    title?: string | null;
    originalTitle?: string | null;
    type?: 'movie' | 'tv' | null;
    posterUrl?: string | null;
    backdropUrl?: string | null;
    logoUrl?: string | null;
    year?: string | null;
    genre?: string | null;
    plot?: string | null;
    rating?: string | null;
    runtime?: string | null;
    totalSeasons?: number | null;
    totalEpisodes?: number | null;
    airedSeason?: number | null;
    airedEpisodes?: number | null;
    seasonEpisodeCount?: number | null;
    tmdbId?: number | null;
  },
  fields: TorrentMetadataRefreshField[]
): Partial<typeof torrentWatchlist.$inferInsert> {
  const update: Partial<typeof torrentWatchlist.$inferInsert> = {};
  const locked = new Set(Array.isArray(row.lockedMetadataFields) ? row.lockedMetadataFields : []);
  const active = new Set(fields.filter((f) => !locked.has(f)));

  if (active.has('posters')) {
    if (metadata.posterUrl !== undefined) {
      update.posterUrl = metadata.posterUrl ?? row.posterUrl;
    }
  }

  if (active.has('backdrops')) {
    if (metadata.backdropUrl !== undefined) {
      update.backdropUrl = metadata.backdropUrl ?? row.backdropUrl;
    }
  }

  if (active.has('logos')) {
    if (metadata.logoUrl !== undefined) {
      update.logoUrl = metadata.logoUrl ?? row.logoUrl;
    }
  }

  if (active.has('ratings')) {
    if (metadata.rating !== undefined) {
      const numericRating = metadata.rating != null ? Number(metadata.rating) : NaN;
      update.rating =
        Number.isFinite(numericRating) && numericRating > 0 ? metadata.rating : row.rating;
    }
  }

  if (active.has('genres')) {
    if (metadata.genre !== undefined) {
      update.genre = metadata.genre ?? row.genre;
    }
  }

  if (active.has('plot')) {
    if (metadata.plot !== undefined) {
      update.plot = metadata.plot ?? row.plot;
    }
  }

  if (active.has('titles')) {
    if (metadata.title) {
      update.title = metadata.title;
    }
    if (metadata.originalTitle !== undefined) {
      update.originalTitle = metadata.originalTitle ?? row.originalTitle;
    }
  }

  if (active.has('details')) {
    if (metadata.year !== undefined) {
      update.year = metadata.year ?? row.year;
    }
    if (metadata.runtime !== undefined) {
      update.runtime = metadata.runtime ?? row.runtime;
    }
    if (metadata.type !== undefined) {
      update.type = metadata.type ?? row.type;
    }
  }

  if (active.has('episodes')) {
    if (metadata.totalSeasons !== undefined) {
      update.totalSeasons = metadata.totalSeasons ?? row.totalSeasons;
    }
    if (metadata.totalEpisodes !== undefined) {
      update.totalEpisodes = metadata.totalEpisodes ?? row.totalEpisodes;
    }
    if (metadata.airedSeason !== undefined) {
      update.airedSeason = metadata.airedSeason ?? row.airedSeason;
    }
    if (metadata.airedEpisodes !== undefined) {
      update.airedEpisodes = metadata.airedEpisodes ?? row.airedEpisodes;
    }
    if (metadata.seasonEpisodeCount !== undefined) {
      update.seasonEpisodeCount = metadata.seasonEpisodeCount ?? row.seasonEpisodeCount;
    }
  }

  // tmdbId — внутренний идентификатор связки; заполняем, если отсутствует
  if (!row.tmdbId && metadata.tmdbId) {
    update.tmdbId = metadata.tmdbId;
  }

  return update;
}

const BATCH_RECONCILE_CONCURRENCY = 3;

export interface RefreshSingleOptions {
  fields?: TorrentMetadataRefreshField[];
  /** Принудительно обойти кэш TMDB при ручном обновлении. */
  force?: boolean;
}

export interface RefreshBatchResult {
  total: number;
  updated: number;
  failed: number;
  fields: TorrentMetadataRefreshField[];
}

async function resolveActiveFieldsForUser(
  userId: number,
  explicitFields?: TorrentMetadataRefreshField[]
): Promise<TorrentMetadataRefreshField[]> {
  if (explicitFields !== undefined) {
    return normalizeRefreshFields(explicitFields);
  }
  const [settings] = await db
    .select({ fields: userSettings.torrentMetadataRefreshFields })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  return normalizeRefreshFields(settings?.fields);
}

export class TorrentMetadataRefreshService {
  static async refreshSingle(
    userId: number,
    itemId: number,
    options?: RefreshSingleOptions
  ): Promise<TorrentWatchlistItem> {
    const [row] = await db
      .select()
      .from(torrentWatchlist)
      .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
      .limit(1);

    if (!row) {
      throw new Error('Watchlist item not found');
    }

    const activeFields = await resolveActiveFieldsForUser(userId, options?.fields);
    if (activeFields.length === 0) {
      throw new NoMetadataFieldsSelectedError();
    }

    const metadata = await findContentByImdb(row.imdbId, 'ru', {
      targetSeason: row.targetSeason,
    }).catch((err) => {
      log.error({ err, imdbId: row.imdbId, itemId }, 'Failed to fetch fresh metadata from IMDb/TMDB');
      return null;
    });

    let updatedRow = row;

    const lockedSet = new Set(
      Array.isArray(row.lockedMetadataFields) ? row.lockedMetadataFields : [],
    );
    const shouldRefreshBackdrop = activeFields.includes('backdrops') && !lockedSet.has('backdrops');
    const shouldRefreshLogo = activeFields.includes('logos') && !lockedSet.has('logos');

    let freshVisuals: { backdropUrl?: string | null; logoUrl?: string | null } = {};
    if (shouldRefreshBackdrop || shouldRefreshLogo) {
      const effectiveTmdbId = metadata?.tmdbId ?? row.tmdbId;
      const effectiveType: 'movie' | 'tv' =
        (metadata?.type ?? row.type) === 'movie' ? 'movie' : 'tv';
      const effectiveYear = metadata?.year ?? row.year;
      const parsedYear = effectiveYear ? Number.parseInt(String(effectiveYear), 10) : null;
      const visuals = effectiveTmdbId
        ? await resolveMediaVisualsByTmdbId(effectiveType, effectiveTmdbId, {
            forceRefresh: Boolean(options?.force),
          }).catch(() => null)
        : await resolveMediaVisualsByTitle(
            metadata?.originalTitle || row.originalTitle || metadata?.title || row.title || row.imdbId,
            {
              altTitles: [metadata?.title, row.title].filter(Boolean),
              mediaType: effectiveType,
              year: Number.isFinite(parsedYear) ? parsedYear : null,
              forceRefresh: Boolean(options?.force),
            },
          ).catch(() => null);
      if (visuals) {
        freshVisuals = {
          backdropUrl: visuals.backdropUrl,
          logoUrl: visuals.isCleanBackdrop ? visuals.logoUrl : null,
        };
      }
    }

    if (metadata || freshVisuals.backdropUrl !== undefined || freshVisuals.logoUrl !== undefined) {
      const updateData = computeMetadataUpdate(
        row,
        { ...(metadata ?? {}), ...freshVisuals },
        activeFields,
      );
      if (Object.keys(updateData).length > 0) {
        const [persisted] = await db
          .update(torrentWatchlist)
          .set({
            ...updateData,
            updatedAt: new Date(),
          })
          .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
          .returning();

        if (persisted) {
          updatedRow = persisted;
        }
      }
    }

    let digitalReleaseDate: string | null = updatedRow.digitalReleaseDate ?? null;
    let nextEpisodeSeason: number | null = updatedRow.nextEpisodeSeason ?? null;
    let nextEpisodeNumber: number | null = updatedRow.nextEpisodeNumber ?? null;
    let nextEpisodeDate: string | null = updatedRow.nextEpisodeDate ?? null;
    let airedSeason: number | null = updatedRow.airedSeason ?? null;
    let airedEpisodes: number | null = updatedRow.airedEpisodes ?? null;
    let seasonEpisodeCount: number | null = updatedRow.seasonEpisodeCount ?? null;

    if (updatedRow.tmdbId && activeFields.includes('episodes')) {
      const bypassCache = Boolean(options?.force);
      let shouldPersistSchedule = false;

      if (updatedRow.type === 'tv') {
        const [episodeRes, progressRes] = await Promise.allSettled([
          getShowEpisodeForDisplay(updatedRow.tmdbId, 'en', {
            bypassCache,
            targetSeason: updatedRow.targetSeason,
          }),
          getShowEpisodeProgress(updatedRow.tmdbId, updatedRow.targetSeason, { bypassCache }),
        ]);

        if (episodeRes.status === 'fulfilled') {
          shouldPersistSchedule = true;
          const episode = episodeRes.value;
          if (episode?.airDate) {
            nextEpisodeSeason = episode.season;
            nextEpisodeNumber = episode.episode;
            nextEpisodeDate = episode.airDate;
          } else {
            nextEpisodeSeason = null;
            nextEpisodeNumber = null;
            nextEpisodeDate = null;
          }
        } else {
          log.warn(
            { err: episodeRes.reason, itemId, tmdbId: updatedRow.tmdbId },
            'Failed to refresh TV next episode schedule; keeping previous values'
          );
        }

        if (progressRes.status === 'fulfilled') {
          shouldPersistSchedule = true;
          const progress = progressRes.value;
          if (progress) {
            airedSeason = progress.season;
            airedEpisodes = progress.airedEpisodes;
            seasonEpisodeCount = progress.totalEpisodes;
          }
        } else {
          log.warn(
            { err: progressRes.reason, itemId, tmdbId: updatedRow.tmdbId },
            'Failed to refresh TV season episode progress; keeping previous values'
          );
        }
      } else {
        try {
          digitalReleaseDate = await MovieDigitalReleaseDateService.resolveDisplay(updatedRow.tmdbId);
          shouldPersistSchedule = true;
        } catch (err) {
          log.warn(
            { err, itemId, tmdbId: updatedRow.tmdbId },
            'Failed to refresh movie digital release date; keeping previous value'
          );
        }
      }

      if (shouldPersistSchedule) {
        const [scheduleUpdated] = await db
          .update(torrentWatchlist)
          .set({
            digitalReleaseDate,
            nextEpisodeSeason,
            nextEpisodeNumber,
            nextEpisodeDate,
            airedSeason,
            airedEpisodes,
            seasonEpisodeCount,
            scheduleUpdatedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
          .returning();
        if (scheduleUpdated) {
          updatedRow = scheduleUpdated;
        }
      }
    }

    const [countRow] = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(torrentReleases)
      .where(eq(torrentReleases.imdbId, updatedRow.imdbId));

    const [latest] = await db
      .select()
      .from(torrentReleases)
      .where(eq(torrentReleases.imdbId, updatedRow.imdbId))
      .orderBy(desc(torrentReleases.createdAt))
      .limit(1);

    return {
      id: updatedRow.id,
      imdbId: updatedRow.imdbId,
      tmdbId: updatedRow.tmdbId ?? null,
      title: updatedRow.title ?? updatedRow.imdbId,
      originalTitle: updatedRow.originalTitle,
      type: updatedRow.type ?? 'movie',
      enabled: updatedRow.enabled,
      posterUrl: updatedRow.posterUrl,
      backdropUrl: updatedRow.backdropUrl ?? null,
      logoUrl: updatedRow.logoUrl ?? null,
      lockedMetadataFields: Array.isArray(updatedRow.lockedMetadataFields)
        ? updatedRow.lockedMetadataFields
        : [],
      year: updatedRow.year,
      genre: updatedRow.genre,
      plot: updatedRow.plot ?? null,
      runtime: updatedRow.runtime ?? null,
      rating: updatedRow.rating != null ? Number(updatedRow.rating) : null,
      totalSeasons: updatedRow.totalSeasons ?? null,
      totalEpisodes: updatedRow.totalEpisodes ?? null,
      airedSeason: updatedRow.airedSeason ?? airedSeason,
      airedEpisodes: updatedRow.airedEpisodes ?? airedEpisodes,
      seasonEpisodeCount: updatedRow.seasonEpisodeCount ?? seasonEpisodeCount,
      targetSeason: updatedRow.targetSeason,
      preferredQuality: updatedRow.preferredQuality,
      preferredAudio: updatedRow.preferredAudio,
      maxReleasesCount: updatedRow.maxReleasesCount,
      checkInterval: updatedRow.checkInterval,
      notifyOnce: updatedRow.notifyOnce,
      pinnedReleaseKey: updatedRow.pinnedReleaseKey,
      pinnedReleaseTitle: updatedRow.pinnedReleaseTitle,
      releasesCount: Number(countRow?.c ?? 0),
      lastChecked: updatedRow.lastChecked ? updatedRow.lastChecked.toISOString() : null,
      latestRelease: latest
        ? {
            title: latest.title ?? '',
            quality: latest.quality,
            createdAt: latest.createdAt.toISOString(),
            currentEpisode: latest.currentEpisode,
            totalEpisodes: latest.totalEpisodes,
          }
        : null,
      digitalReleaseDate,
      nextEpisodeSeason,
      nextEpisodeNumber,
      nextEpisodeDate,
    };
  }

  static async refreshAll(
    userId: number,
    options?: RefreshSingleOptions
  ): Promise<RefreshBatchResult> {
    const activeFields = await resolveActiveFieldsForUser(userId, options?.fields);
    if (activeFields.length === 0) {
      throw new NoMetadataFieldsSelectedError();
    }

    const rows = await db
      .select({ id: torrentWatchlist.id })
      .from(torrentWatchlist)
      .where(eq(torrentWatchlist.userId, userId));

    let updated = 0;
    let failed = 0;

    for (let i = 0; i < rows.length; i += BATCH_RECONCILE_CONCURRENCY) {
      const chunk = rows.slice(i, i + BATCH_RECONCILE_CONCURRENCY);
      const results = await Promise.allSettled(
        chunk.map((row) =>
          this.refreshSingle(userId, row.id, {
            fields: activeFields,
            force: options?.force ?? true,
          })
        )
      );
      for (const res of results) {
        if (res.status === 'fulfilled') {
          updated += 1;
        } else {
          failed += 1;
          log.warn({ err: res.reason, userId }, 'Batch torrent metadata refresh item failed');
        }
      }
    }

    return {
      total: rows.length,
      updated,
      failed,
      fields: activeFields,
    };
  }

  static async reconcileStaleIfEnabled(
    userId: number,
    rows: (typeof torrentWatchlist.$inferSelect)[]
  ): Promise<void> {
    const [settings] = await db
      .select({
        autoRefresh: userSettings.autoRefreshTorrentMetadata,
        fields: userSettings.torrentMetadataRefreshFields,
      })
      .from(userSettings)
      .where(eq(userSettings.userId, userId))
      .limit(1);

    if (!settings?.autoRefresh) {
      return;
    }

    const fields = normalizeRefreshFields(settings.fields);
    if (fields.length === 0) {
      return;
    }

    const staleBefore = new Date(Date.now() - STALE_TORRENT_METADATA_MS);
    const staleRows = rows.filter(
      (row) => !row.updatedAt || row.updatedAt < staleBefore
    );

    if (staleRows.length === 0) {
      return;
    }

    // Фоновая сверка без блокировки пользователя
    void (async () => {
      for (let i = 0; i < staleRows.length; i += BATCH_RECONCILE_CONCURRENCY) {
        const chunk = staleRows.slice(i, i + BATCH_RECONCILE_CONCURRENCY);
        await Promise.all(
          chunk.map((row) =>
            this.refreshSingle(userId, row.id, { fields }).catch((err) => {
              log.warn({ err, itemId: row.id }, 'Silent background torrent metadata reconcile failed');
            })
          )
        );
      }
    })();
  }
}
