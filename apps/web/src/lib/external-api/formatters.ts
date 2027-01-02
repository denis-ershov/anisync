import type { LibraryEntryView } from '@/lib/services/library-types';
import type { ReleaseWatchlistItemDto } from '@/lib/services/release-watchlist-service';
import type { LibraryStatus } from '@/lib/integrations/provider-types';
import type { ReleaseContentType, ReleaseWatchlistStatus } from '@/lib/db/schema';
import {
  getAnimeExternalScheduleDate,
  getReleaseExternalScheduleDate,
} from '@/lib/external-api/schedule-window';

export interface ExternalAnimeItem {
  id: number;
  animeId: number;
  malId: number | null;
  title: string;
  titleEn: string | null;
  titleRu: string | null;
  status: LibraryStatus;
  kind: string | null;
  score: number | null;
  episodes: number;
  episodesAired: number;
  watchedEpisodes: number;
  nextEpisodeDate: string | null;
  airedOn: string | null;
  /** Нормализованный календарный день выхода (YYYY-MM-DD) в часовом поясе запроса. */
  scheduleDate: string | null;
  coverImage: string | null;
  url: string | null;
  genres: string[];
  sourceService: string;
}

export interface ExternalReleaseItem {
  id: number;
  tmdbId: number;
  type: ReleaseContentType;
  title: string;
  titleRu: string | null;
  status: ReleaseWatchlistStatus;
  rating: number | null;
  year: number | null;
  releaseDate: string | null;
  nextEpisodeDate: string | null;
  nextEpisodeSeason: number | null;
  nextEpisodeNumber: number | null;
  /** Нормализованный календарный день выхода (YYYY-MM-DD) в часовом поясе запроса. */
  scheduleDate: string | null;
  posterPath: string | null;
  genre: string | null;
  genreRu: string | null;
}

export function toExternalAnimeItem(
  entry: LibraryEntryView,
  timeZone: string
): ExternalAnimeItem {
  const watchStatus = entry.watch_status as LibraryStatus;
  const scheduleDate = getAnimeExternalScheduleDate(
    {
      watchStatus,
      nextEpisodeDate: entry.next_episode_date,
      airedOn: entry.aired_on ?? null,
      status: entry.status ?? null,
    },
    timeZone
  );

  return {
    id: entry.id,
    animeId: entry.animeId,
    malId: entry.malId,
    title: entry.title,
    titleEn: entry.title_en ?? null,
    titleRu: entry.license_name_ru ?? null,
    status: watchStatus,
    kind: entry.kind ?? null,
    score: entry.score > 0 ? entry.score : null,
    episodes: entry.episodes,
    episodesAired: entry.episodes_aired,
    watchedEpisodes: entry.watched_episodes,
    nextEpisodeDate: entry.next_episode_date,
    airedOn: entry.aired_on ?? null,
    scheduleDate,
    coverImage: entry.cover_image || null,
    url: entry.url ?? null,
    genres: entry.genres.map((g) => g.name),
    sourceService: entry.sourceService,
  };
}

export function toExternalReleaseItem(
  entry: ReleaseWatchlistItemDto,
  timeZone: string
): ExternalReleaseItem {
  const scheduleDate = getReleaseExternalScheduleDate(
    {
      type: entry.type,
      nextEpisodeDate: entry.nextEpisodeDate,
      releaseDate: entry.releaseDate,
    },
    timeZone
  );

  return {
    id: entry.id,
    tmdbId: entry.tmdbId,
    type: entry.type,
    title: entry.title,
    titleRu: entry.titleRu,
    status: entry.status,
    rating: entry.rating,
    year: entry.year,
    releaseDate: entry.releaseDate,
    nextEpisodeDate: entry.nextEpisodeDate,
    nextEpisodeSeason: entry.nextEpisodeSeason,
    nextEpisodeNumber: entry.nextEpisodeNumber,
    scheduleDate,
    posterPath: entry.posterPath,
    genre: entry.genre,
    genreRu: entry.genreRu,
  };
}
