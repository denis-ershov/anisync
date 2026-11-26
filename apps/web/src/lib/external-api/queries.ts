import type { LibraryStatus } from '@/lib/integrations/provider-types';
import type { ReleaseContentType, ReleaseWatchlistStatus } from '@/lib/db/schema';
import { LibraryService } from '@/lib/services/library-service';
import { ReleaseWatchlistService } from '@/lib/services/release-watchlist-service';
import {
  toExternalAnimeItem,
  toExternalReleaseItem,
  type ExternalAnimeItem,
  type ExternalReleaseItem,
} from '@/lib/external-api/formatters';
import {
  isDateInWindow,
  sortByScheduleDate,
  type ResolvedDateWindow,
} from '@/lib/external-api/schedule-window';

export interface ExternalAnimeQueryOptions {
  userId: number;
  statuses: LibraryStatus[];
  timeZone: string;
  window: ResolvedDateWindow | null;
}

export interface ExternalReleasesQueryOptions {
  userId: number;
  statuses: ReleaseWatchlistStatus[];
  type: ReleaseContentType | 'all';
  timeZone: string;
  window: ResolvedDateWindow | null;
}

/** Загружает, фильтрует по статусу/дате выхода и форматирует список аниме пользователя. */
export async function queryExternalAnime(
  options: ExternalAnimeQueryOptions
): Promise<ExternalAnimeItem[]> {
  const entries = await LibraryService.listUserLibrary(options.userId, {
    statuses: options.statuses,
  });

  const mapped = entries
    .map((entry) => toExternalAnimeItem(entry, options.timeZone))
    .filter((item) => isDateInWindow(item.scheduleDate, options.window));

  return sortByScheduleDate(mapped);
}

/** Загружает, фильтрует по типу/статусу/дате выхода и форматирует список фильмов/сериалов пользователя. */
export async function queryExternalReleases(
  options: ExternalReleasesQueryOptions
): Promise<ExternalReleaseItem[]> {
  const entries = await ReleaseWatchlistService.listForUser(options.userId);
  const statusSet = new Set(options.statuses);

  const mapped = entries
    .filter((entry) => {
      if (!statusSet.has(entry.status)) return false;
      if (options.type !== 'all' && entry.type !== options.type) return false;
      return true;
    })
    .map((entry) => toExternalReleaseItem(entry, options.timeZone))
    .filter((item) => isDateInWindow(item.scheduleDate, options.window));

  return sortByScheduleDate(mapped);
}
