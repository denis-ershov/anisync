export type ReleaseContentType = 'movie' | 'show';
export type ReleaseWatchlistStatus = 'watching' | 'plan' | 'watched' | 'on_hold' | 'dropped';

export type ReleaseCatalogItem = {
  tmdbId: number;
  type: ReleaseContentType;
  title: string;
  titleRu: string | null;
  originalTitle?: string | null;
  imdbId?: string | null;
  watchedSeason?: number | null;
  watchedEpisodes?: number;
  rating: number;
  popularity: number;
  posterPath: string | null;
  genre: string | null;
  genreRu: string | null;
  year: number | null;
  overview?: string | null;
  releaseDate: string | null;
  nextEpisode?: {
    season: number;
    episode: number;
    airDate: string | null;
    title: string | null;
  } | null;
};

export type ReleaseCatalogPage = {
  partial?: boolean;
  items: ReleaseCatalogItem[];
  page: number;
  pageSize: number;
  totalPages: number;
  totalResults: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
};

export type ReleaseGenre = {
  id: number;
  name: string;
};

export type ReleaseSeasonStatus = 'aired' | 'airing' | 'announced';

export type ReleaseSeasonSummary = {
  seasonNumber: number;
  name: string;
  episodeCount: number;
  airedEpisodesCount: number;
  airDate: string | null;
  status: ReleaseSeasonStatus;
};

export type ReleaseSeasonEpisode = {
  episodeNumber: number;
  name: string;
  airDate: string | null;
  isAired: boolean;
  runtime: number | null;
};

export type ReleaseSeasonDetail = {
  seasonNumber: number;
  name: string;
  episodes: ReleaseSeasonEpisode[];
};

export type ReleaseWatchlistItem = {
  id: number;
  tmdbId: number;
  type: ReleaseContentType;
  title: string;
  titleRu: string | null;
  watchedEpisodes?: number;
  watchedSeason?: number | null;
  watchedProgress?: Record<string, number[]>;
  airedEpisodesTotal?: number | null;
  totalSeasons?: number | null;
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
  addedAt: string;
};

export type ReleaseWatchlistStats = {
  total: number;
  watching: number;
  plan: number;
  watched: number;
  on_hold?: number;
  dropped?: number;
  movies: number;
  shows: number;
};

export type ReleaseContentDetail = ReleaseCatalogItem & {
  overviewRu?: string | null;
  duration?: string | null;
  cast?: string[];
  trailerKey?: string | null;
  imdbId?: string | null;
  totalSeasons?: number | null;
  totalEpisodes?: number | null;
  airedSeasonsCount?: number;
  announcedSeasonsCount?: number;
  airedEpisodesTotal?: number;
  seasons?: ReleaseSeasonSummary[];
};
