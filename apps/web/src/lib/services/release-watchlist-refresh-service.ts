import { and, eq, inArray, isNull, lt, or } from 'drizzle-orm';

import { cacheRead, cacheWrite } from '@/lib/cache/store';
import { db, releaseWatchlistEntries, type ReleaseContentType } from '@/lib/db';
import {
  getLocalizedReleaseMetadata,
  hasCyrillic,
  type LocalizedReleaseMetadataSnapshot,
} from '@/lib/integrations/tmdb';
import { createLogger } from '@/lib/observability/logger';
import { MovieDigitalReleaseDateService } from '@/lib/services/movie-digital-release-date-service';
import { ReleaseScheduleDateService } from '@/lib/services/release-schedule-date-service';

const log = createLogger('services:release-watchlist-refresh');

export const WATCHLIST_SCHEDULE_STALE_MS = Number.parseInt(
  process.env.RELEASES_WATCHLIST_STALE_MS ?? '3600000',
  10
);

const REFRESH_CONCURRENCY = Number.parseInt(process.env.RELEASES_WATCHLIST_REFRESH_CONCURRENCY ?? '4', 10);
const LOCALIZATION_CHECK_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 часов на повторную проверку непереведённых тайтлов
const MAX_INLINE_LOCALIZATION_BACKFILL = 6;

export type WatchlistMetadataPatchInput = Partial<
  Pick<
    LocalizedReleaseMetadataSnapshot,
    'titleRu' | 'genreRu' | 'rating' | 'popularity' | 'posterPath' | 'year'
  >
>;

/**
 * Формирует безопасный патч локализованных метаданных для записи watchlist.
 * Никогда не перезаписывает существующее русское (кириллическое) название некириллическим fallback.
 */
export function buildLocalizedMetadataPatch(
  existing: {
    titleRu?: string | null;
    genreRu?: string | null;
    rating?: number | null;
    popularity?: number | null;
    posterPath?: string | null;
    year?: number | null;
  },
  incoming: WatchlistMetadataPatchInput | null | undefined,
): Partial<typeof releaseWatchlistEntries.$inferInsert> {
  if (!incoming) return {};
  const patch: Partial<typeof releaseWatchlistEntries.$inferInsert> = {};

  const nextTitleRu = incoming.titleRu?.trim() || null;
  if (nextTitleRu) {
    const existingHasCyrillic = hasCyrillic(existing.titleRu);
    const nextHasCyrillic = hasCyrillic(nextTitleRu);
    if (
      (nextHasCyrillic && nextTitleRu !== existing.titleRu) ||
      (!existingHasCyrillic && !existing.titleRu?.trim())
    ) {
      patch.titleRu = nextTitleRu;
    }
  }

  const nextGenreRu = incoming.genreRu?.trim() || null;
  if (nextGenreRu && nextGenreRu !== existing.genreRu) {
    patch.genreRu = nextGenreRu;
  }

  if (typeof incoming.rating === 'number' && incoming.rating > 0 && incoming.rating !== existing.rating) {
    patch.rating = incoming.rating;
  }

  if (
    typeof incoming.popularity === 'number' &&
    incoming.popularity > 0 &&
    incoming.popularity !== existing.popularity
  ) {
    patch.popularity = incoming.popularity;
  }

  if (incoming.posterPath && !existing.posterPath) {
    patch.posterPath = incoming.posterPath;
  }

  if (typeof incoming.year === 'number' && incoming.year > 1800 && existing.year == null) {
    patch.year = incoming.year;
  }

  return patch;
}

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

  /**
   * Синхронизирует локализованные RU-метаданные (название, жанры, рейтинг, постер)
   * для всех записей `(tmdbId, type)` в `release_watchlist_entries`.
   */
  static async syncLocalizedMetadata(
    tmdbId: number,
    type: ReleaseContentType,
    incoming: WatchlistMetadataPatchInput | null | undefined,
  ): Promise<number> {
    if (!incoming) return 0;

    const rows = await db
      .select({
        id: releaseWatchlistEntries.id,
        titleRu: releaseWatchlistEntries.titleRu,
        genreRu: releaseWatchlistEntries.genreRu,
        rating: releaseWatchlistEntries.rating,
        popularity: releaseWatchlistEntries.popularity,
        posterPath: releaseWatchlistEntries.posterPath,
        year: releaseWatchlistEntries.year,
      })
      .from(releaseWatchlistEntries)
      .where(
        and(
          eq(releaseWatchlistEntries.tmdbId, tmdbId),
          eq(releaseWatchlistEntries.type, type),
        ),
      );

    let updatedCount = 0;
    for (const row of rows) {
      const patch = buildLocalizedMetadataPatch(row, incoming);
      if (Object.keys(patch).length === 0) continue;
      await db
        .update(releaseWatchlistEntries)
        .set(patch)
        .where(eq(releaseWatchlistEntries.id, row.id));
      updatedCount += 1;
    }
    return updatedCount;
  }

  /**
   * Подтягивает появившуюся на TMDB русскую локализацию для записей пользователя без кириллического `titleRu`.
   * Защищено 6-часовым cooldown в кеше, чтобы не перегружать TMDB на каждом запросе.
   */
  static async refreshMissingLocalizationsForUser(userId: number): Promise<number> {
    const entries = await db
      .select({
        id: releaseWatchlistEntries.id,
        tmdbId: releaseWatchlistEntries.tmdbId,
        type: releaseWatchlistEntries.type,
        titleRu: releaseWatchlistEntries.titleRu,
        genreRu: releaseWatchlistEntries.genreRu,
        rating: releaseWatchlistEntries.rating,
        popularity: releaseWatchlistEntries.popularity,
        posterPath: releaseWatchlistEntries.posterPath,
        year: releaseWatchlistEntries.year,
      })
      .from(releaseWatchlistEntries)
      .where(eq(releaseWatchlistEntries.userId, userId));

    const candidates: Array<{ tmdbId: number; type: ReleaseContentType }> = [];
    const seen = new Set<string>();

    for (const entry of entries) {
      if (hasCyrillic(entry.titleRu)) continue;
      const key = `${entry.type}:${entry.tmdbId}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const cooldownKey = `tmdb:ru-backfill:v1:${entry.type}:${entry.tmdbId}`;
      const recentlyChecked = await cacheRead<{ checkedAt: number }>(cooldownKey);
      if (recentlyChecked) continue;

      candidates.push({ tmdbId: entry.tmdbId, type: entry.type });
      if (candidates.length >= MAX_INLINE_LOCALIZATION_BACKFILL) break;
    }

    if (candidates.length === 0) return 0;

    let updatedTotal = 0;
    await Promise.all(
      candidates.map(async ({ tmdbId, type }) => {
        const cooldownKey = `tmdb:ru-backfill:v1:${type}:${tmdbId}`;
        try {
          const meta = await getLocalizedReleaseMetadata(tmdbId, type);
          await cacheWrite(cooldownKey, { checkedAt: Date.now() }, LOCALIZATION_CHECK_COOLDOWN_MS);
          if (meta) {
            updatedTotal += await this.syncLocalizedMetadata(tmdbId, type, meta);
          }
        } catch (err) {
          log.warn({ tmdbId, type, err }, 'Failed to backfill Russian localization from TMDB');
        }
      }),
    );

    return updatedTotal;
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
          const localizedMetaPromise = getLocalizedReleaseMetadata(tmdbId, type).catch(() => null);

          if (type === 'show') {
            const [outcome, localizedMeta] = await Promise.all([
              ReleaseScheduleDateService.resolveWithStatus(tmdbId, 'show', 'ru'),
              localizedMetaPromise,
            ]);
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
            if (localizedMeta) {
              await this.syncLocalizedMetadata(tmdbId, 'show', localizedMeta).catch(() => undefined);
            }
            updatedEntries += updated.length;
            return;
          }

          const [movieOutcome, localizedMeta] = await Promise.all([
            MovieDigitalReleaseDateService.resolveDisplayWithStatus(tmdbId),
            localizedMetaPromise,
          ]);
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
          if (localizedMeta) {
            await this.syncLocalizedMetadata(tmdbId, 'movie', localizedMeta).catch(() => undefined);
          }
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
