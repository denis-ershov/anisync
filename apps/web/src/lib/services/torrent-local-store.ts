import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import {
  db,
  torrentReleases,
  torrentWatchlist,
  userSettings,
  type TorrentMetadataRefreshField,
} from '@/lib/db';
import { MovieDigitalReleaseDateService } from '@/lib/services/movie-digital-release-date-service';
import {
  findContentByImdb,
  getShowEpisodeForDisplay,
  getShowEpisodeProgress,
} from '@/lib/integrations/tmdb/client';
import { createLogger } from '@/lib/observability/logger';
import { extractEpisodeInfo } from '@/lib/torrents/watcher/parsers';

const log = createLogger('services:torrent-local-store');
import type {
  TorrentHealthSnapshot,
  TorrentReleaseItem,
  TorrentWatchlistItem,
  TorrentWatchlistUpdateInput,
} from '@/lib/torrents/types';

const SCHEDULE_ENRICH_CONCURRENCY = 4;
const inFlightScheduleReconciles = new Map<number, Promise<Map<number, TorrentScheduleMeta>>>();

type TorrentScheduleMeta = Pick<
  TorrentWatchlistItem,
  | 'digitalReleaseDate'
  | 'nextEpisodeSeason'
  | 'nextEpisodeNumber'
  | 'nextEpisodeDate'
  | 'airedSeason'
  | 'airedEpisodes'
  | 'seasonEpisodeCount'
>;

async function mapPool<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const current = index;
      index += 1;
      results[current] = await fn(items[current]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

async function resolveTmdbId(row: typeof torrentWatchlist.$inferSelect): Promise<number | null> {
  if (row.tmdbId) {
    return row.tmdbId;
  }

  const metadata = await findContentByImdb(row.imdbId).catch(() => null);
  if (!metadata?.tmdbId) {
    return null;
  }

  await db
    .update(torrentWatchlist)
    .set({ tmdbId: metadata.tmdbId, updatedAt: new Date() })
    .where(eq(torrentWatchlist.id, row.id));

  return metadata.tmdbId;
}

async function enrichTorrentSchedule(row: typeof torrentWatchlist.$inferSelect): Promise<TorrentScheduleMeta> {
  const empty: TorrentScheduleMeta = {
    digitalReleaseDate: null,
    nextEpisodeSeason: null,
    nextEpisodeNumber: null,
    nextEpisodeDate: null,
    airedSeason: null,
    airedEpisodes: null,
    seasonEpisodeCount: null,
  };

  const tmdbId = await resolveTmdbId(row);
  if (!tmdbId) {
    return empty;
  }

  if (row.type === 'tv') {
    const [episode, progress] = await Promise.all([
      getShowEpisodeForDisplay(tmdbId, 'en', { targetSeason: row.targetSeason }).catch(() => null),
      getShowEpisodeProgress(tmdbId, row.targetSeason).catch(() => null),
    ]);

    return {
      digitalReleaseDate: null,
      nextEpisodeSeason: episode?.airDate ? episode.season : null,
      nextEpisodeNumber: episode?.airDate ? episode.episode : null,
      nextEpisodeDate: episode?.airDate ?? null,
      airedSeason: progress?.season ?? null,
      airedEpisodes: progress?.airedEpisodes ?? null,
      seasonEpisodeCount: progress?.totalEpisodes ?? null,
    };
  }

  const digitalReleaseDate = await MovieDigitalReleaseDateService.resolveDisplay(tmdbId).catch(() => null);
  return {
    digitalReleaseDate,
    nextEpisodeSeason: null,
    nextEpisodeNumber: null,
    nextEpisodeDate: null,
    airedSeason: null,
    airedEpisodes: null,
    seasonEpisodeCount: null,
  };
}

function parsePinnedAliases(raw: string | null | undefined): string[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((value): value is string => typeof value === 'string')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function deletePinnedReleases(imdbId: string, releaseKey: string | null, aliasesRaw?: string | null) {
  if (!releaseKey?.trim()) {
    return;
  }
  const keys = Array.from(
    new Set(
      [releaseKey, ...parsePinnedAliases(aliasesRaw)]
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean)
    )
  );
  if (!keys.length) {
    return;
  }
  await db
    .delete(torrentReleases)
    .where(and(eq(torrentReleases.imdbId, imdbId), inArray(torrentReleases.infoHash, keys)));
}
function mapRow(
  row: typeof torrentWatchlist.$inferSelect,
  releasesCount = 0,
  latest: TorrentWatchlistItem['latestRelease'] = null,
  scheduleOverride?: TorrentScheduleMeta
): TorrentWatchlistItem {
  return {
    id: row.id,
    imdbId: row.imdbId,
    tmdbId: row.tmdbId ?? null,
    title: row.title ?? row.imdbId,
    originalTitle: row.originalTitle,
    type: row.type ?? 'movie',
    enabled: row.enabled,
    posterUrl: row.posterUrl,
    backdropUrl: row.backdropUrl ?? null,
    logoUrl: row.logoUrl ?? null,
    lockedMetadataFields: Array.isArray(row.lockedMetadataFields)
      ? row.lockedMetadataFields
      : [],
    year: row.year,
    genre: row.genre,
    plot: row.plot ?? null,
    runtime: row.runtime ?? null,
    rating: row.rating != null ? Number(row.rating) : null,
    totalSeasons: row.totalSeasons ?? null,
    totalEpisodes: row.totalEpisodes ?? null,
    airedSeason: scheduleOverride ? scheduleOverride.airedSeason : (row.airedSeason ?? null),
    airedEpisodes: scheduleOverride ? scheduleOverride.airedEpisodes : (row.airedEpisodes ?? null),
    seasonEpisodeCount: scheduleOverride
      ? scheduleOverride.seasonEpisodeCount
      : (row.seasonEpisodeCount ?? null),
    targetSeason: row.targetSeason,
    preferredQuality: row.preferredQuality,
    preferredAudio: row.preferredAudio,
    maxReleasesCount: row.maxReleasesCount,
    checkInterval: row.checkInterval,
    notifyOnce: row.notifyOnce,
    pinnedReleaseKey: row.pinnedReleaseKey,
    pinnedReleaseTitle: row.pinnedReleaseTitle,
    releasesCount,
    lastChecked: row.lastChecked ? row.lastChecked.toISOString() : null,
    latestRelease: latest,
    digitalReleaseDate: scheduleOverride
      ? scheduleOverride.digitalReleaseDate
      : (row.digitalReleaseDate ?? null),
    nextEpisodeSeason: scheduleOverride
      ? scheduleOverride.nextEpisodeSeason
      : (row.nextEpisodeSeason ?? null),
    nextEpisodeNumber: scheduleOverride
      ? scheduleOverride.nextEpisodeNumber
      : (row.nextEpisodeNumber ?? null),
    nextEpisodeDate: scheduleOverride
      ? scheduleOverride.nextEpisodeDate
      : (row.nextEpisodeDate ?? null),
  };
}

async function resolveReleaseSummary(imdbId: string): Promise<{
  releasesCount: number;
  latest: TorrentWatchlistItem['latestRelease'];
}> {
  const [countRow] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(torrentReleases)
    .where(eq(torrentReleases.imdbId, imdbId));
  const [latest] = await db
    .select()
    .from(torrentReleases)
    .where(eq(torrentReleases.imdbId, imdbId))
    .orderBy(desc(sql`COALESCE(${torrentReleases.lastUpdate}, ${torrentReleases.createdAt})`))
    .limit(1);

  return {
    releasesCount: Number(countRow?.c ?? 0),
    latest: latest
      ? {
          title: latest.title ?? '',
          quality: latest.quality,
          createdAt: latest.createdAt.toISOString(),
          currentEpisode: latest.currentEpisode,
          totalEpisodes: latest.totalEpisodes,
        }
      : null,
  };
}

export class TorrentLocalStore {
  static async reconcileStaleSchedules(
    userId: number,
    rows: (typeof torrentWatchlist.$inferSelect)[],
    sharedOverrides?: Map<number, TorrentScheduleMeta>
  ): Promise<Map<number, TorrentScheduleMeta>> {
    const existingInFlight = inFlightScheduleReconciles.get(userId);
    if (existingInFlight) {
      const result = await existingInFlight;
      if (sharedOverrides && sharedOverrides !== result) {
        for (const [id, meta] of result.entries()) {
          sharedOverrides.set(id, meta);
        }
      }
      return sharedOverrides ?? result;
    }

    const runPromise = (async () => {
      const updatedMap = sharedOverrides ?? new Map<number, TorrentScheduleMeta>();

      const [settings] = await db
        .select({ fields: userSettings.torrentMetadataRefreshFields })
        .from(userSettings)
        .where(eq(userSettings.userId, userId))
        .limit(1);

      const { normalizeRefreshFields } = await import(
        '@/lib/services/torrent-metadata-refresh-service'
      );
      const activeFields = normalizeRefreshFields(settings?.fields);
      if (!activeFields.includes('episodes')) {
        return updatedMap;
      }

      const STALE_SCHEDULE_MS = 12 * 60 * 60 * 1000; // 12 hours
      const staleBefore = new Date(Date.now() - STALE_SCHEDULE_MS);
      const today = new Date().toISOString().slice(0, 10);

      const candidates = rows
        .filter(
          (r) =>
            !r.scheduleUpdatedAt ||
            r.scheduleUpdatedAt < staleBefore ||
            (r.type === 'tv' &&
              (r.airedEpisodes == null ||
                r.seasonEpisodeCount == null ||
                (r.nextEpisodeDate != null && r.nextEpisodeDate < today)))
        )
        // Сериалы с отсутствующим прогрессом или прошедшей датой серии обновляем в первую очередь
        .sort((a, b) => {
          const aPriority = a.type === 'tv' ? 0 : 1;
          const bPriority = b.type === 'tv' ? 0 : 1;
          return aPriority - bPriority;
        });

      if (candidates.length === 0) {
        return updatedMap;
      }

      for (let i = 0; i < candidates.length; i += SCHEDULE_ENRICH_CONCURRENCY) {
        const batch = candidates.slice(i, i + SCHEDULE_ENRICH_CONCURRENCY);
        await Promise.allSettled(
          batch.map(async (row) => {
            try {
              const schedule = await enrichTorrentSchedule(row);
              const merged: TorrentScheduleMeta = {
                digitalReleaseDate: schedule.digitalReleaseDate,
                nextEpisodeSeason: schedule.nextEpisodeSeason,
                nextEpisodeNumber: schedule.nextEpisodeNumber,
                nextEpisodeDate: schedule.nextEpisodeDate,
                airedSeason: schedule.airedSeason ?? row.airedSeason ?? null,
                airedEpisodes: schedule.airedEpisodes ?? row.airedEpisodes ?? null,
                seasonEpisodeCount: schedule.seasonEpisodeCount ?? row.seasonEpisodeCount ?? null,
              };
              await db
                .update(torrentWatchlist)
                .set({
                  digitalReleaseDate: merged.digitalReleaseDate,
                  nextEpisodeSeason: merged.nextEpisodeSeason,
                  nextEpisodeNumber: merged.nextEpisodeNumber,
                  nextEpisodeDate: merged.nextEpisodeDate,
                  airedSeason: merged.airedSeason,
                  airedEpisodes: merged.airedEpisodes,
                  seasonEpisodeCount: merged.seasonEpisodeCount,
                  scheduleUpdatedAt: new Date(),
                })
                .where(eq(torrentWatchlist.id, row.id));
              updatedMap.set(row.id, merged);
            } catch (err) {
              log.warn({ err, itemId: row.id, imdbId: row.imdbId }, 'Failed to reconcile torrent schedule');
            }
          })
        );
      }

      return updatedMap;
    })();

    inFlightScheduleReconciles.set(userId, runPromise);
    try {
      return await runPromise;
    } finally {
      if (inFlightScheduleReconciles.get(userId) === runPromise) {
        inFlightScheduleReconciles.delete(userId);
      }
    }
  }

  static async list(userId: number): Promise<TorrentWatchlistItem[]> {
    const rows = await db
      .select()
      .from(torrentWatchlist)
      .where(eq(torrentWatchlist.userId, userId))
      .orderBy(desc(torrentWatchlist.createdAt));

    if (rows.length === 0) {
      return [];
    }

    // Фоновая сверка метаданных и ограниченная по времени сверка расписаний/прогресса серий
    const { TorrentMetadataRefreshService } = await import(
      '@/lib/services/torrent-metadata-refresh-service'
    );
    void TorrentMetadataRefreshService.reconcileStaleIfEnabled(userId, rows).catch(() => undefined);

    const scheduleOverrides = new Map<number, TorrentScheduleMeta>();
    const scheduleReconcilePromise = this.reconcileStaleSchedules(
      userId,
      rows,
      scheduleOverrides
    ).catch((err) => {
      log.warn({ err, userId }, 'Torrent schedule reconciliation failed');
      return scheduleOverrides;
    });
    await Promise.race([
      scheduleReconcilePromise,
      new Promise<void>((resolve) => setTimeout(resolve, 2_500)),
    ]);

    const imdbIds = Array.from(new Set(rows.map((r) => r.imdbId).filter(Boolean)));
    const countsMap = new Map<string, number>();
    const latestMap = new Map<string, TorrentWatchlistItem['latestRelease']>();

    if (imdbIds.length > 0) {
      const [countRows, latestRows] = await Promise.all([
        db
          .select({
            imdbId: torrentReleases.imdbId,
            c: sql<number>`count(*)::int`,
          })
          .from(torrentReleases)
          .where(inArray(torrentReleases.imdbId, imdbIds))
          .groupBy(torrentReleases.imdbId),
        db.execute<{
          imdb_id: string;
          title: string | null;
          quality: string | null;
          created_at: Date | string;
          current_episode: number | null;
          total_episodes: number | null;
        }>(sql`
          SELECT DISTINCT ON (imdb_id)
            imdb_id,
            title,
            quality,
            created_at,
            current_episode,
            total_episodes
          FROM ${torrentReleases}
          WHERE ${inArray(torrentReleases.imdbId, imdbIds)}
          ORDER BY imdb_id, ${torrentReleases.createdAt} DESC
        `),
      ]);

      for (const c of countRows) {
        countsMap.set(c.imdbId, Number(c.c ?? 0));
      }

      const rowsArray = (Array.isArray(latestRows)
        ? latestRows
        : (latestRows as unknown as { rows?: unknown[] })?.rows ?? []) as Array<{
        imdb_id: string;
        title: string | null;
        quality: string | null;
        created_at: Date | string;
        current_episode: number | null;
        total_episodes: number | null;
      }>;

      for (const l of rowsArray) {
        const createdAtStr =
          l.created_at instanceof Date
            ? l.created_at.toISOString()
            : l.created_at
            ? new Date(l.created_at).toISOString()
            : new Date().toISOString();

        latestMap.set(l.imdb_id, {
          title: l.title ?? '',
          quality: l.quality,
          createdAt: createdAtStr,
          currentEpisode: l.current_episode,
          totalEpisodes: l.total_episodes,
        });
      }
    }

    return rows.map((row) =>
      mapRow(
        row,
        countsMap.get(row.imdbId) ?? 0,
        latestMap.get(row.imdbId) ?? null,
        scheduleOverrides.get(row.id)
      )
    );
  }

  static async refreshMetadata(
    userId: number,
    itemId: number,
    fields?: TorrentMetadataRefreshField[],
    options?: { force?: boolean }
  ): Promise<TorrentWatchlistItem> {
    const { TorrentMetadataRefreshService } = await import(
      '@/lib/services/torrent-metadata-refresh-service'
    );
    return TorrentMetadataRefreshService.refreshSingle(userId, itemId, {
      fields,
      force: options?.force,
    });
  }

  static async refreshAllMetadata(
    userId: number,
    fields?: TorrentMetadataRefreshField[],
    options?: { force?: boolean }
  ) {
    const { TorrentMetadataRefreshService } = await import(
      '@/lib/services/torrent-metadata-refresh-service'
    );
    return TorrentMetadataRefreshService.refreshAll(userId, {
      fields,
      force: options?.force ?? true,
    });
  }

  static async add(
    userId: number,
    imdbId: string,
    options?: { title?: string; telegramChatId?: string | null; targetSeason?: number | null }
  ): Promise<TorrentWatchlistItem> {
    const existing = await db
      .select()
      .from(torrentWatchlist)
      .where(and(eq(torrentWatchlist.userId, userId), eq(torrentWatchlist.imdbId, imdbId)))
      .limit(1);

    if (existing[0]) {
      const summary = await resolveReleaseSummary(existing[0].imdbId);
      return mapRow(existing[0], summary.releasesCount, summary.latest);
    }

    const metadata = await findContentByImdb(imdbId, 'ru', {
      targetSeason: options?.targetSeason ?? null,
    }).catch(() => null);

    let schedule: TorrentScheduleMeta = {
      digitalReleaseDate: null,
      nextEpisodeSeason: null,
      nextEpisodeNumber: null,
      nextEpisodeDate: null,
      airedSeason: null,
      airedEpisodes: null,
      seasonEpisodeCount: null,
    };
    if (metadata?.tmdbId) {
      try {
        schedule = await enrichTorrentSchedule({
          imdbId,
          type: metadata.type,
          tmdbId: metadata.tmdbId,
          targetSeason: options?.targetSeason ?? null,
        } as typeof torrentWatchlist.$inferSelect);
      } catch {
        // noop
      }
    }

    let autoBackdropUrl: string | null = null;
    let autoLogoUrl: string | null = null;
    if (metadata?.tmdbId) {
      try {
        const { resolveMediaVisualsByTmdbId } = await import('@/lib/integrations/tmdb/backdrops');
        const visuals = await resolveMediaVisualsByTmdbId(
          metadata.type === 'movie' ? 'movie' : 'tv',
          metadata.tmdbId,
        );
        autoBackdropUrl = visuals.backdropUrl;
        autoLogoUrl = visuals.isCleanBackdrop ? visuals.logoUrl : null;
      } catch {
        // noop
      }
    }

    const [row] = await db
      .insert(torrentWatchlist)
      .values({
        userId,
        imdbId,
        title: metadata?.title ?? options?.title ?? imdbId,
        originalTitle: metadata?.originalTitle,
        type: metadata?.type,
        posterUrl: metadata?.posterUrl,
        backdropUrl: autoBackdropUrl,
        logoUrl: autoLogoUrl,
        year: metadata?.year,
        genre: metadata?.genre,
        plot: metadata?.plot,
        rating: metadata?.rating,
        runtime: metadata?.runtime,
        totalSeasons: metadata?.totalSeasons,
        totalEpisodes: metadata?.totalEpisodes,
        tmdbId: metadata?.tmdbId,
        airedSeason: schedule.airedSeason,
        airedEpisodes: schedule.airedEpisodes,
        seasonEpisodeCount: schedule.seasonEpisodeCount,
        targetSeason: options?.targetSeason ?? null,
        preferredQuality: '1080p',
        preferredAudio: 'russian',
        maxReleasesCount: 1,
        enabled: true,
        telegramChatId: options?.telegramChatId ?? null,
        digitalReleaseDate: schedule.digitalReleaseDate,
        nextEpisodeSeason: schedule.nextEpisodeSeason,
        nextEpisodeNumber: schedule.nextEpisodeNumber,
        nextEpisodeDate: schedule.nextEpisodeDate,
        scheduleUpdatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();

    return mapRow(row, 0, null, schedule);
  }

  static async updatePreferences(
    userId: number,
    itemId: number,
    input: TorrentWatchlistUpdateInput
  ): Promise<TorrentWatchlistItem> {
    const [existing] = await db
      .select()
      .from(torrentWatchlist)
      .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
      .limit(1);

    if (!existing) {
      throw new Error('Watchlist item not found');
    }

    // Автоматически фиксируем поля, отредактированные пользователем вручную,
    // чтобы автообновление метаданных их не затирало. Очистка URL снимает фиксацию.
    const locked = new Set(
      Array.isArray(existing.lockedMetadataFields) ? existing.lockedMetadataFields : [],
    );

    if (
      (input.title !== undefined && input.title !== (existing.title ?? existing.imdbId)) ||
      (input.originalTitle !== undefined && input.originalTitle !== (existing.originalTitle ?? null))
    ) {
      locked.add('titles');
    }
    if (input.year !== undefined && input.year !== (existing.year ?? null)) {
      locked.add('details');
    }
    if (input.genre !== undefined && input.genre !== (existing.genre ?? null)) {
      locked.add('genres');
    }
    if (input.posterUrl !== undefined && input.posterUrl !== (existing.posterUrl ?? null)) {
      if (input.posterUrl) locked.add('posters');
      else locked.delete('posters');
    }
    if (input.backdropUrl !== undefined && input.backdropUrl !== (existing.backdropUrl ?? null)) {
      if (input.backdropUrl) locked.add('backdrops');
      else locked.delete('backdrops');
    }
    if (input.logoUrl !== undefined && input.logoUrl !== (existing.logoUrl ?? null)) {
      if (input.logoUrl) locked.add('logos');
      else locked.delete('logos');
    }
    if (Array.isArray(input.unlockMetadataFields)) {
      for (const field of input.unlockMetadataFields) {
        locked.delete(field);
      }
    }

    const [row] = await db
      .update(torrentWatchlist)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.originalTitle !== undefined ? { originalTitle: input.originalTitle } : {}),
        ...(input.year !== undefined ? { year: input.year } : {}),
        ...(input.genre !== undefined ? { genre: input.genre } : {}),
        ...(input.posterUrl !== undefined ? { posterUrl: input.posterUrl } : {}),
        ...(input.backdropUrl !== undefined ? { backdropUrl: input.backdropUrl } : {}),
        ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
        lockedMetadataFields: Array.from(locked),
        ...(input.targetSeason !== undefined ? { targetSeason: input.targetSeason } : {}),
        ...(input.preferredQuality !== undefined
          ? { preferredQuality: input.preferredQuality }
          : {}),
        ...(input.preferredAudio !== undefined ? { preferredAudio: input.preferredAudio } : {}),
        ...(input.maxReleasesCount !== undefined
          ? { maxReleasesCount: input.maxReleasesCount }
          : {}),
        ...(input.checkInterval !== undefined ? { checkInterval: input.checkInterval } : {}),
        ...(input.notifyOnce !== undefined ? { notifyOnce: input.notifyOnce } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
      .returning();

    if (!row) {
      throw new Error('Watchlist item not found');
    }

    let finalRow = row;
    if (input.targetSeason !== undefined && row.type === 'tv' && row.tmdbId) {
      const [progress, nextEp] = await Promise.all([
        getShowEpisodeProgress(row.tmdbId, row.targetSeason).catch(() => null),
        getShowEpisodeForDisplay(row.tmdbId, 'en', { targetSeason: row.targetSeason }).catch(() => null),
      ]);
      const [progressUpdated] = await db
        .update(torrentWatchlist)
        .set({
          ...(progress
            ? {
                airedSeason: progress.season,
                airedEpisodes: progress.airedEpisodes,
                seasonEpisodeCount: progress.totalEpisodes,
              }
            : {}),
          nextEpisodeSeason: nextEp?.airDate ? nextEp.season : null,
          nextEpisodeNumber: nextEp?.airDate ? nextEp.episode : null,
          nextEpisodeDate: nextEp?.airDate ?? null,
          scheduleUpdatedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
        .returning();
      if (progressUpdated) {
        finalRow = progressUpdated;
      }
    }

    const summary = await resolveReleaseSummary(finalRow.imdbId);
    return mapRow(finalRow, summary.releasesCount, summary.latest);
  }

  static async pinRelease(
    userId: number,
    itemId: number,
    releaseKey: string,
    aliases: string[],
    title: string
  ): Promise<TorrentWatchlistItem> {
    const [current] = await db
      .select()
      .from(torrentWatchlist)
      .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
      .limit(1);
    if (!current) {
      throw new Error('Watchlist item not found');
    }

    const previousKey = current.pinnedReleaseKey?.trim().toLowerCase() || null;
    const nextKey = releaseKey.trim().toLowerCase();

    // Смена pin = отвязка предыдущей раздачи → удаляем её из torrent_releases.
    if (previousKey && previousKey !== nextKey) {
      await deletePinnedReleases(
        current.imdbId,
        current.pinnedReleaseKey,
        current.pinnedReleaseAliases
      );
    }

    const [row] = await db
      .update(torrentWatchlist)
      .set({
        pinnedReleaseKey: nextKey,
        pinnedReleaseAliases: JSON.stringify(
          Array.from(new Set([nextKey, ...aliases.map((a) => a.trim().toLowerCase()).filter(Boolean)]))
        ),
        pinnedReleaseTitle: title,
        updatedAt: new Date(),
      })
      .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
      .returning();
    if (!row) {
      throw new Error('Watchlist item not found');
    }
    const parsedEpisode = extractEpisodeInfo(title);
    await db
      .insert(torrentReleases)
      .values({
        imdbId: row.imdbId,
        title,
        infoHash: nextKey,
        currentEpisode: parsedEpisode?.current ?? null,
        totalEpisodes: parsedEpisode?.total ?? row.seasonEpisodeCount ?? null,
      })
      .onConflictDoNothing();
    const summary = await resolveReleaseSummary(row.imdbId);
    return mapRow(row, summary.releasesCount, summary.latest);
  }

  static async unpinRelease(userId: number, itemId: number): Promise<TorrentWatchlistItem> {
    const [current] = await db
      .select()
      .from(torrentWatchlist)
      .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
      .limit(1);
    if (!current) {
      throw new Error('Watchlist item not found');
    }

    await deletePinnedReleases(
      current.imdbId,
      current.pinnedReleaseKey,
      current.pinnedReleaseAliases
    );

    const [row] = await db
      .update(torrentWatchlist)
      .set({
        pinnedReleaseKey: null,
        pinnedReleaseAliases: null,
        pinnedReleaseTitle: null,
        updatedAt: new Date(),
      })
      .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
      .returning();
    if (!row) {
      throw new Error('Watchlist item not found');
    }
    const summary = await resolveReleaseSummary(row.imdbId);
    return mapRow(row, summary.releasesCount, summary.latest);
  }

  static async toggle(userId: number, itemId: number): Promise<TorrentWatchlistItem> {
    const [row] = await db
      .select()
      .from(torrentWatchlist)
      .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)))
      .limit(1);

    if (!row) {
      throw new Error('Watchlist item not found');
    }

    const [updated] = await db
      .update(torrentWatchlist)
      .set({ enabled: !row.enabled, updatedAt: new Date() })
      .where(eq(torrentWatchlist.id, itemId))
      .returning();

    const summary = await resolveReleaseSummary(updated.imdbId);
    return mapRow(updated, summary.releasesCount, summary.latest);
  }

  static async remove(userId: number, itemId: number): Promise<void> {
    await db
      .delete(torrentWatchlist)
      .where(and(eq(torrentWatchlist.id, itemId), eq(torrentWatchlist.userId, userId)));
  }

  static async listReleases(userId: number, imdbId: string): Promise<TorrentReleaseItem[]> {
    const [owned] = await db.select({ id: torrentWatchlist.id }).from(torrentWatchlist)
      .where(and(eq(torrentWatchlist.userId, userId), eq(torrentWatchlist.imdbId, imdbId))).limit(1);
    if (!owned) return [];
    const rows = await db
      .select()
      .from(torrentReleases)
      .where(eq(torrentReleases.imdbId, imdbId))
      .orderBy(desc(torrentReleases.createdAt))
      .limit(50);

    return rows.map((row) => ({
      id: row.id,
      magnet: /^(?:[a-f0-9]{40}|[a-z2-7]{32})$/i.test(row.infoHash) ? 'magnet:?xt=urn:btih:' + row.infoHash : null,
      title: row.title ?? '',
      quality: row.quality,
      size: row.size != null ? String(row.size) : null,
      seeders: row.seeders,
      tracker: row.tracker,
      createdAt: row.createdAt.toISOString(),
      lastUpdate: row.lastUpdate.toISOString(),
    }));
  }

  static async syncTelegramChatId(userId: number, telegramChatId: string | null) {
    const result = await db
      .update(torrentWatchlist)
      .set({ telegramChatId, updatedAt: new Date() })
      .where(eq(torrentWatchlist.userId, userId))
      .returning({ id: torrentWatchlist.id });

    return { success: true as const, updated: result.length, skipped: false as const };
  }

  static async health(): Promise<TorrentHealthSnapshot & { mode: 'local' }> {
    const { checkProwlarrHealth } = await import('@/lib/integrations/prowlarr/health');
    const { getLastTorrentWatcherRunAtAsync } = await import(
      '@/lib/services/torrent-watcher-service'
    );
    const bounded = <T>(promise: Promise<T>) =>
      Promise.race([
        promise,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Torrent health check timed out')), 6_000)
        ),
      ]);
    const [[total, enabled], prowlarr, lastWatcherRun] = await Promise.all([
      bounded(
        Promise.all([
          db.select({ c: sql<number>`count(*)::int` }).from(torrentWatchlist),
          db
            .select({ c: sql<number>`count(*)::int` })
            .from(torrentWatchlist)
            .where(eq(torrentWatchlist.enabled, true)),
        ]).then(([totalRows, enabledRows]) => [totalRows[0], enabledRows[0]] as const)
      ),
      checkProwlarrHealth(),
      getLastTorrentWatcherRunAtAsync(),
    ]);
    const telegramConfigured = Boolean(process.env.TELEGRAM_BOT_TOKEN);

    return {
      mode: 'local',
      dbOk: true,
      prowlarrOk: prowlarr.configured ? prowlarr.ok : null,
      telegramOk: telegramConfigured ? true : null,
      prowlarrUrl: prowlarr.url,
      telegramUsername: null,
      totalItems: Number(total?.c ?? 0),
      enabledItems: Number(enabled?.c ?? 0),
      lastWatcherRun,
    };
  }
}
