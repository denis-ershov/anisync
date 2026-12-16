import { and, eq, inArray, isNull, lt, or } from 'drizzle-orm';

import { db, releaseWatchlistEntries } from '@/lib/db';
import { createLogger } from '@/lib/observability/logger';
import { MovieDigitalReleaseDateService } from '@/lib/services/movie-digital-release-date-service';
import { ReleaseScheduleDateService } from '@/lib/services/release-schedule-date-service';

const log = createLogger('services:release-watchlist-refresh');

export const WATCHLIST_SCHEDULE_STALE_MS = Number.parseInt(
  process.env.RELEASES_WATCHLIST_STALE_MS ?? '3600000',
  10
);

const REFRESH_CONCURRENCY = Number.parseInt(process.env.RELEASES_WATCHLIST_REFRESH_CONCURRENCY ?? '4', 10);

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

export class ReleaseWatchlistRefreshService {
  static isScheduleStale(updatedAt: Date | null, now = Date.now()) {
    if (!updatedAt) {
      return true;
    }

    return now - updatedAt.getTime() > WATCHLIST_SCHEDULE_STALE_MS;
  }

  static async hasStaleShowSchedules() {
    const staleBefore = new Date(Date.now() - WATCHLIST_SCHEDULE_STALE_MS);
    const rows = await db
      .select({ id: releaseWatchlistEntries.id })
      .from(releaseWatchlistEntries)
      .where(
        and(
          or(
            eq(releaseWatchlistEntries.status, 'watching'),
            eq(releaseWatchlistEntries.status, 'plan')
          ),
          or(
            isNull(releaseWatchlistEntries.scheduleUpdatedAt),
            lt(releaseWatchlistEntries.scheduleUpdatedAt, staleBefore)
          )
        )
      )
      .limit(1);

    return rows.length > 0;
  }

  static async refreshSchedules(options?: { onlyStale?: boolean }) {
    const staleBefore = new Date(Date.now() - WATCHLIST_SCHEDULE_STALE_MS);
    const activeCondition = inArray(releaseWatchlistEntries.status, ['watching', 'plan']);
    const whereClause = options?.onlyStale
      ? and(
          activeCondition,
          or(
            isNull(releaseWatchlistEntries.scheduleUpdatedAt),
            lt(releaseWatchlistEntries.scheduleUpdatedAt, staleBefore)
          )
        )
      : activeCondition;

    const rows = await db
      .selectDistinct({
        tmdbId: releaseWatchlistEntries.tmdbId,
        type: releaseWatchlistEntries.type,
      })
      .from(releaseWatchlistEntries)
      .where(whereClause);

    let updatedEntries = 0;
    let errors = 0;

    for (const batch of chunk(rows, Math.max(1, REFRESH_CONCURRENCY))) {
      await Promise.all(
        batch.map(async ({ tmdbId, type }) => {
          const refreshedAt = new Date();

          if (type === 'show') {
            const outcome = await ReleaseScheduleDateService.resolveWithStatus(tmdbId, 'show', 'ru');
            if (outcome.status === 'error') {
              errors += 1;
              log.warn(
                { tmdbId, type, err: outcome.error },
                'Skipping show schedule update after provider error to preserve existing dates',
              );
              return;
            }

            const slot = outcome.slot;
            const updated = await db
              .update(releaseWatchlistEntries)
              .set({
                nextEpisodeSeason: slot?.season ?? null,
                nextEpisodeNumber: slot?.episode ?? null,
                nextEpisodeDate: slot?.instant ?? slot?.calendarDate ?? null,
                scheduleUpdatedAt: refreshedAt,
              })
              .where(
                and(
                  eq(releaseWatchlistEntries.tmdbId, tmdbId),
                  eq(releaseWatchlistEntries.type, 'show'),
                  inArray(releaseWatchlistEntries.status, ['watching', 'plan']),
                  or(
                    isNull(releaseWatchlistEntries.scheduleUpdatedAt),
                    lt(releaseWatchlistEntries.scheduleUpdatedAt, refreshedAt),
                  ),
                )
              )
              .returning({ id: releaseWatchlistEntries.id });
            updatedEntries += updated.length;
            return;
          }

          const movieOutcome = await MovieDigitalReleaseDateService.resolveDisplayWithStatus(tmdbId);
          if (movieOutcome.status === 'error') {
            errors += 1;
            log.warn(
              { tmdbId, type, err: movieOutcome.error },
              'Skipping movie release date update after provider error to preserve existing dates',
            );
            return;
          }

          const updated = await db
            .update(releaseWatchlistEntries)
            .set({
              releaseDate: movieOutcome.date,
              scheduleUpdatedAt: refreshedAt,
            })
            .where(
              and(
                eq(releaseWatchlistEntries.tmdbId, tmdbId),
                eq(releaseWatchlistEntries.type, 'movie'),
                inArray(releaseWatchlistEntries.status, ['watching', 'plan']),
                or(
                  isNull(releaseWatchlistEntries.scheduleUpdatedAt),
                  lt(releaseWatchlistEntries.scheduleUpdatedAt, refreshedAt),
                ),
              )
            )
            .returning({ id: releaseWatchlistEntries.id });
          updatedEntries += updated.length;
        })
      );
    }

    log.info({ items: rows.length, updatedEntries, errors }, 'Release watchlist schedules refreshed');
    return {
      shows: rows.filter((i) => i.type === 'show').length,
      movies: rows.filter((i) => i.type === 'movie').length,
      updatedEntries,
      errors,
    };
  }

  /** @deprecated use refreshSchedules */
  static async refreshShowSchedules() {
    return this.refreshSchedules();
  }
}
