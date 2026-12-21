import { and, asc, eq } from 'drizzle-orm';

import { db, releaseWatchlistEntries, type ReleaseContentType, type ReleaseWatchlistEntry, type ReleaseWatchlistStatus } from '@/lib/db';
import { isQueuesEnabled } from '@/lib/config';
import { getLocalizedReleaseMetadata, hasCyrillic } from '@/lib/integrations/tmdb';
import { enqueueReleaseWatchlistRefresh } from '@/lib/queue/queues';
import { MovieDigitalReleaseDateService } from '@/lib/services/movie-digital-release-date-service';
import { ReleaseScheduleDateService } from '@/lib/services/release-schedule-date-service';
import { ReleaseWatchlistRefreshService } from '@/lib/services/release-watchlist-refresh-service';
import {
  normalizeWatchedProgress,
  summarizeWatchedProgress,
  type ShowWatchedProgressMap,
} from '@/lib/releases/show-progress';

export type ReleaseWatchlistItemDto = {
  id: number;
  tmdbId: number;
  type: ReleaseContentType;
  title: string;
  titleRu: string | null;
  status: ReleaseWatchlistStatus;
  rating: number | null;
  popularity: number | null;
  posterPath: string | null;
  genre: string | null;
  genreRu: string | null;
  year: number | null;
  releaseDate: string | null;
  nextEpisodeSeason: number | null;
  nextEpisodeNumber: number | null;
  nextEpisodeDate: string | null;
  watchedSeason: number | null;
  watchedEpisodes: number;
  watchedProgress: ShowWatchedProgressMap;
  airedEpisodesTotal: number | null;
  totalSeasons: number | null;
  addedAt: string;
};

export type AddReleaseWatchlistInput = {
  tmdbId: number;
  type: ReleaseContentType;
  status: ReleaseWatchlistStatus;
  title: string;
  titleRu?: string | null;
  rating?: number | null;
  popularity?: number | null;
  posterPath?: string | null;
  genre?: string | null;
  genreRu?: string | null;
  year?: number | null;
  releaseDate?: string | null;
  nextEpisodeSeason?: number | null;
  nextEpisodeNumber?: number | null;
  nextEpisodeDate?: string | null;
};

function toDto(entry: ReleaseWatchlistEntry): ReleaseWatchlistItemDto {
  return {
    id: entry.id,
    watchedSeason: entry.watchedSeason,
    watchedEpisodes: entry.watchedEpisodes,
    watchedProgress: normalizeWatchedProgress(entry.watchedProgress),
    airedEpisodesTotal: entry.airedEpisodesTotal ?? null,
    totalSeasons: entry.totalSeasons ?? null,
    tmdbId: entry.tmdbId,
    type: entry.type,
    title: entry.title,
    titleRu: entry.titleRu,
    status: entry.status,
    rating: entry.rating,
    popularity: entry.popularity,
    posterPath: entry.posterPath,
    genre: entry.genre,
    genreRu: entry.genreRu,
    year: entry.year,
    releaseDate: entry.releaseDate,
    nextEpisodeSeason: entry.nextEpisodeSeason,
    nextEpisodeNumber: entry.nextEpisodeNumber,
    nextEpisodeDate: entry.nextEpisodeDate,
    addedAt: entry.addedAt.toISOString(),
  };
}

export class ReleaseWatchlistService {
  static async listForUser(userId: number, _lang = 'en'): Promise<ReleaseWatchlistItemDto[]> {
    const items = await db
      .select()
      .from(releaseWatchlistEntries)
      .where(eq(releaseWatchlistEntries.userId, userId))
      .orderBy(asc(releaseWatchlistEntries.addedAt));

    return items.map(toDto);
  }

  static async scheduleRefreshIfNeeded() {
    if (!isQueuesEnabled()) {
      return;
    }

    const stale = await ReleaseWatchlistRefreshService.hasStaleShowSchedules();
    if (!stale) {
      return;
    }

    await enqueueReleaseWatchlistRefresh();
  }

  static async getStats(userId: number) {
    const items = await db
      .select()
      .from(releaseWatchlistEntries)
      .where(eq(releaseWatchlistEntries.userId, userId));

    return {
      total: items.length,
      watching: items.filter((item) => item.status === 'watching').length,
      plan: items.filter((item) => item.status === 'plan').length,
      on_hold: items.filter((item) => item.status === 'on_hold').length,
      dropped: items.filter((item) => item.status === 'dropped').length,
      watched: items.filter((item) => item.status === 'watched').length,
      movies: items.filter((item) => item.type === 'movie').length,
      shows: items.filter((item) => item.type === 'show').length,
    };
  }

  static async add(userId: number, data: AddReleaseWatchlistInput) {
    const existing = await db
      .select()
      .from(releaseWatchlistEntries)
      .where(
        and(
          eq(releaseWatchlistEntries.userId, userId),
          eq(releaseWatchlistEntries.tmdbId, data.tmdbId),
          eq(releaseWatchlistEntries.type, data.type)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return { conflict: true as const, item: null };
    }

    const [slot, digitalDisplay, localizedMeta] = await Promise.all([
      ReleaseScheduleDateService.resolve(data.tmdbId, data.type, 'ru').catch(() => null),
      data.type === 'movie'
        ? MovieDigitalReleaseDateService.resolveDisplay(data.tmdbId).catch(() => null)
        : Promise.resolve(null),
      !hasCyrillic(data.titleRu)
        ? getLocalizedReleaseMetadata(data.tmdbId, data.type).catch(() => null)
        : Promise.resolve(null),
    ]);

    const resolvedTitleRu =
      (hasCyrillic(localizedMeta?.titleRu) ? localizedMeta?.titleRu : null) ??
      data.titleRu ??
      localizedMeta?.titleRu ??
      null;

    const [inserted] = await db
      .insert(releaseWatchlistEntries)
      .values({
        userId,
        tmdbId: data.tmdbId,
        type: data.type,
        status: data.status,
        title: data.title,
        titleRu: resolvedTitleRu,
        rating: data.rating ?? localizedMeta?.rating ?? null,
        popularity: data.popularity ?? localizedMeta?.popularity ?? null,
        posterPath: data.posterPath ?? localizedMeta?.posterPath ?? null,
        genre: data.genre ?? null,
        genreRu: data.genreRu ?? localizedMeta?.genreRu ?? null,
        year: data.year ?? localizedMeta?.year ?? null,
        releaseDate:
          data.type === 'movie'
            ? (digitalDisplay ?? slot?.calendarDate ?? data.releaseDate ?? null)
            : (data.releaseDate ?? null),
        nextEpisodeSeason:
          data.type === 'show' ? (slot?.season ?? data.nextEpisodeSeason ?? null) : (data.nextEpisodeSeason ?? null),
        nextEpisodeNumber:
          data.type === 'show' ? (slot?.episode ?? data.nextEpisodeNumber ?? null) : (data.nextEpisodeNumber ?? null),
        nextEpisodeDate:
          data.type === 'show'
            ? (slot?.instant ?? slot?.calendarDate ?? data.nextEpisodeDate ?? null)
            : (data.nextEpisodeDate ?? null),
        scheduleUpdatedAt: (slot || digitalDisplay) ? new Date() : null,
      })
      .returning();

    if (inserted && isQueuesEnabled()) {
      await enqueueReleaseWatchlistRefresh().catch(() => undefined);
    }

    return { conflict: false as const, item: inserted ? toDto(inserted) : null };
  }

  static async updateProgress(userId: number, id: number, watchedSeason: number, watchedEpisodes: number) {
    const [row] = await db.update(releaseWatchlistEntries)
      .set({ watchedSeason, watchedEpisodes })
      .where(and(eq(releaseWatchlistEntries.userId, userId), eq(releaseWatchlistEntries.id, id),
        eq(releaseWatchlistEntries.type, 'show')))
      .returning();
    return row ? toDto(row) : null;
  }

  static async updateWatchedProgress(
    userId: number,
    id: number,
    input: {
      watchedProgress: ShowWatchedProgressMap;
      airedEpisodesTotal?: number | null;
      totalSeasons?: number | null;
    },
  ) {
    const normalized = normalizeWatchedProgress(input.watchedProgress);
    const summary = summarizeWatchedProgress(normalized);
    const setPayload: Partial<typeof releaseWatchlistEntries.$inferInsert> = {
      watchedProgress: normalized,
      watchedSeason: summary.latestSeason ?? 1,
      watchedEpisodes: summary.latestSeasonWatchedCount,
    };
    if (
      typeof input.airedEpisodesTotal === 'number' &&
      Number.isInteger(input.airedEpisodesTotal) &&
      input.airedEpisodesTotal >= 0
    ) {
      setPayload.airedEpisodesTotal = input.airedEpisodesTotal;
    }
    if (
      typeof input.totalSeasons === 'number' &&
      Number.isInteger(input.totalSeasons) &&
      input.totalSeasons >= 0
    ) {
      setPayload.totalSeasons = input.totalSeasons;
    }

    const [row] = await db
      .update(releaseWatchlistEntries)
      .set(setPayload)
      .where(
        and(
          eq(releaseWatchlistEntries.userId, userId),
          eq(releaseWatchlistEntries.id, id),
          eq(releaseWatchlistEntries.type, 'show'),
        ),
      )
      .returning();

    return row ? toDto(row) : null;
  }

  static async updateStatus(userId: number, id: number, status: ReleaseWatchlistStatus) {
    const [updated] = await db
      .update(releaseWatchlistEntries)
      .set({ status })
      .where(and(eq(releaseWatchlistEntries.id, id), eq(releaseWatchlistEntries.userId, userId)))
      .returning();

    return updated ? toDto(updated) : null;
  }

  static async remove(userId: number, id: number) {
    const deleted = await db
      .delete(releaseWatchlistEntries)
      .where(and(eq(releaseWatchlistEntries.id, id), eq(releaseWatchlistEntries.userId, userId)))
      .returning({ id: releaseWatchlistEntries.id });

    return deleted.length > 0;
  }
}
