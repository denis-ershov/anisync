import { env } from '@/lib/config';
import { cacheRead, cacheWrite } from '@/lib/cache/store';
import { createLogger } from '@/lib/observability/logger';
import { MovieDigitalReleaseDateService } from '@/lib/services/movie-digital-release-date-service';
import { MediaExternalIdsService } from '@/lib/services/media-external-ids-service';
import {
  buildDetailCacheKey,
  buildMovieReleaseDateCacheKey,
  buildShowScheduleCacheKey,
  buildUpcomingCacheKey,
} from '@/lib/integrations/tmdb/cache-keys';
import {
  pickCanonicalDigitalReleaseDate,
  pickDigitalReleaseDate,
  pickEarliestDigitalReleaseDate,
  type TmdbMovieReleaseDates,
} from '@/lib/integrations/tmdb/digital-release-dates';

export { pickCanonicalDigitalReleaseDate, pickDigitalReleaseDate } from '@/lib/integrations/tmdb/digital-release-dates';

const log = createLogger('integrations:tmdb');

const BASE = "https://api.themoviedb.org/3";

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

const TMDB_TIMEOUT_MS = envInt("TMDB_TIMEOUT_MS", 5000);
const TMDB_RETRIES = envInt("TMDB_RETRIES", 1);
const GENRE_CACHE_TTL_MS = envInt("TMDB_GENRE_CACHE_TTL_MS", 21600000); // 6h
const DETAIL_CACHE_TTL_MS = envInt("TMDB_DETAIL_CACHE_TTL_MS", 300000); // 5m
const RELEASE_DATES_CACHE_TTL_MS = envInt("TMDB_RELEASE_DATES_CACHE_TTL_MS", 3600000); // 1h
const UPCOMING_CACHE_TTL_MS = envInt("TMDB_UPCOMING_CACHE_TTL_MS", 1800000); // 30m
const SCHEDULE_CACHE_TTL_MS = envInt("TMDB_SCHEDULE_CACHE_TTL_MS", 3600000); // 1h
const UPCOMING_SHOW_DETAIL_LIMIT = envInt("TMDB_UPCOMING_SHOW_DETAIL_LIMIT", 12);
const UPCOMING_SHOW_SCAN_PAGES = envInt("TMDB_UPCOMING_SHOW_SCAN_PAGES", 6);
const UPCOMING_MOVIE_SCAN_PAGES = envInt("TMDB_UPCOMING_MOVIE_SCAN_PAGES", 6);
const UPCOMING_MOVIE_RELEASE_DATES_CONCURRENCY = envInt("TMDB_UPCOMING_MOVIE_RELEASE_DATES_CONCURRENCY", 4);
const TMDB_PAGE_SIZE = 20;
const UPCOMING_SCAN_SAFETY_MULTIPLIER = 3;

function apiKey() {
  const key = env.TMDB_API_KEY;
  if (!key) throw new Error('TMDB_API_KEY is not configured');
  return key;
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function timeoutWithJitter(attempt: number): number {
  const base = 200 * Math.max(attempt, 1);
  const jitter = Math.floor(Math.random() * 100);
  return base + jitter;
}

async function get<T>(path: string, params: Record<string, string> = {}, signal?: AbortSignal): Promise<T> {
  const url = new URL(`${BASE}${path}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }

  for (let attempt = 0; attempt <= Math.max(0, TMDB_RETRIES); attempt += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TMDB_TIMEOUT_MS);

    try {
      const res = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${apiKey()}` },
        signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
      });

      if (!res.ok) {
        log.error(
          { status: res.status, path, attempt, url: url.pathname },
          "TMDB request failed",
        );
        if (res.status >= 500 && attempt < TMDB_RETRIES) {
          await sleep(timeoutWithJitter(attempt + 1));
          continue;
        }
        throw new Error(`TMDB error ${res.status}`);
      }

      return await res.json() as T;
    } catch (err) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      log.error(
        { err, path, attempt, timeoutMs: TMDB_TIMEOUT_MS, aborted: isAbort },
        "TMDB request exception",
      );
      if (!signal?.aborted && attempt < TMDB_RETRIES) {
        await sleep(timeoutWithJitter(attempt + 1));
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw new Error("TMDB request failed after retries");
}

interface TmdbMovie {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  poster_path?: string | null;
  vote_average?: number;
  release_date?: string;
  first_air_date?: string;
  media_type?: string;
  genre_ids?: number[];
  overview?: string;
  popularity?: number;
}

interface TmdbPage<T> {
  page: number;
  results: T[];
  total_pages: number;
  total_results: number;
}

interface TmdbGenre {
  id: number;
  name: string;
}

interface TmdbEpisode {
  season_number: number;
  episode_number: number;
  air_date: string | null;
  name: string | null;
}

interface TmdbSeason {
  air_date?: string | null;
  episode_count?: number;
  season_number: number;
  poster_path?: string | null;
  overview?: string | null;
  name?: string | null;
  vote_average?: number | null;
}

interface TmdbSeasonDetails {
  air_date?: string | null;
  episodes?: TmdbEpisode[];
}

interface TmdbTranslationEntry {
  iso_639_1?: string;
  iso_3166_1?: string;
  data?: {
    title?: string;
    name?: string;
    overview?: string;
  };
}

interface TmdbAlternativeTitleEntry {
  iso_3166_1?: string;
  title?: string;
}

interface TmdbDetail extends TmdbMovie {
  runtime?: number;
  episode_run_time?: number[];
  genres?: TmdbGenre[];
  credits?: { cast?: Array<{ name: string; order: number }> };
  videos?: { results?: Array<{ key: string; site: string; type: string }> };
  translations?: { translations?: TmdbTranslationEntry[] };
  alternative_titles?: {
    titles?: TmdbAlternativeTitleEntry[];
    results?: TmdbAlternativeTitleEntry[];
  };
  last_air_date?: string | null;
  last_episode_to_air?: TmdbEpisode | null;
  next_episode_to_air?: TmdbEpisode | null;
  seasons?: TmdbSeason[];
  number_of_seasons?: number;
  number_of_episodes?: number;
}

interface TmdbExternalIds {
  imdb_id?: string | null;
}

const genreMapEn: Record<number, string> = {};
const genreMapRu: Record<number, string> = {};
let genresLoadedAt = 0;

async function ensureGenres(signal?: AbortSignal) {
  if (Date.now() - genresLoadedAt < GENRE_CACHE_TTL_MS && Object.keys(genreMapEn).length > 0) {
    return;
  }
  try {
    const [movEn, tvEn, movRu, tvRu] = await Promise.all([
      get<{ genres: TmdbGenre[] }>("/genre/movie/list", { language: "en-US" }, signal),
      get<{ genres: TmdbGenre[] }>("/genre/tv/list", { language: "en-US" }, signal),
      get<{ genres: TmdbGenre[] }>("/genre/movie/list", { language: "ru-RU" }, signal),
      get<{ genres: TmdbGenre[] }>("/genre/tv/list", { language: "ru-RU" }, signal),
    ]);
    for (const g of [...movEn.genres, ...tvEn.genres]) genreMapEn[g.id] = g.name;
    for (const g of [...movRu.genres, ...tvRu.genres]) genreMapRu[g.id] = g.name;
    genresLoadedAt = Date.now();
  } catch (e) {
    log.error({ err: e }, "Failed to load genres");
  }
}

function genreFromIds(ids: number[] = [], map: Record<number, string>): string {
  return ids.slice(0, 2).map(id => map[id]).filter(Boolean).join(", ");
}

function dateOnly(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function lastDayOfMonth(year: number, month: number): string {
  return dateOnly(new Date(year, month + 1, 0));
}

function inDateRange(value: string | null | undefined, from: string, toExclusive: string): boolean {
  return Boolean(value && value >= from && value < toExclusive);
}

const EXCLUDED_MOVIE_GENRE_IDS = new Set([16, 99, 10402, 10770]);
const EXCLUDED_SHOW_GENRE_IDS = new Set([16, 99, 10762, 10763, 10764, 10766, 10767]);
const EXCLUDED_CATALOG_GENRE_IDS = new Set([
  ...EXCLUDED_MOVIE_GENRE_IDS,
  ...EXCLUDED_SHOW_GENRE_IDS,
]);

function toDateOnly(value: string | undefined): string | null {
  if (!value) return null;
  const [date] = value.split("T");
  return date ?? null;
}

export function isAllowedCatalogGenreIds(type: "movie" | "show", genreIds: number[] = []): boolean {
  const excluded = type === "movie" ? EXCLUDED_MOVIE_GENRE_IDS : EXCLUDED_SHOW_GENRE_IDS;
  return !genreIds.some(id => excluded.has(id));
}

function excludedGenresParam(type: "movie" | "show"): string {
  const excluded = type === "movie" ? EXCLUDED_MOVIE_GENRE_IDS : EXCLUDED_SHOW_GENRE_IDS;
  return [...excluded].join(",");
}

async function getCachedShowDetail(tmdbId: number, tmdbLang: string, signal?: AbortSignal): Promise<TmdbDetail> {
  const key = buildDetailCacheKey(tmdbId, tmdbLang);
  const cached = await cacheRead<TmdbDetail>(key);
  if (cached) {
    return cached;
  }

  const detail = await get<TmdbDetail>(`/tv/${tmdbId}`, { language: tmdbLang }, signal);
  await cacheWrite(key, detail, DETAIL_CACHE_TTL_MS);
  return detail;
}

export function mappedGenreIdForType(type: "movie" | "show", genreId: number | null): number | null {
  if (!genreId) return null;
  if (type === "show") {
    const movieToShow: Record<number, number> = {
      12: 10759,
      14: 10765,
      28: 10759,
      878: 10765,
      10752: 10768,
    };
    return movieToShow[genreId] ?? genreId;
  }

  const showToMovie: Record<number, number> = {
    10759: 28,
    10765: 878,
    10768: 10752,
  };
  return showToMovie[genreId] ?? genreId;
}

export async function fetchMovieReleaseDatesPayload(
  movieId: number,
  options?: { throwOnError?: boolean },
): Promise<TmdbMovieReleaseDates | null> {
  try {
    return await get<TmdbMovieReleaseDates>(`/movie/${movieId}/release_dates`);
  } catch (e) {
    log.error({ err: e, tmdbId: movieId }, 'Failed to load movie release dates payload');
    if (options?.throwOnError) {
      throw e;
    }
    return null;
  }
}

export async function getMovieDigitalReleaseDate(movieId: number, from: string, toExclusive: string): Promise<string | null> {
  const key = buildMovieReleaseDateCacheKey(movieId, from, toExclusive);
  const cached = await cacheRead<{ value: string | null }>(key);
  if (cached) {
    return cached.value;
  }

  try {
    const result = await MovieDigitalReleaseDateService.resolveInWindow(movieId, from, toExclusive);
    const digitalDate = result?.date ?? null;
    await cacheWrite(key, { value: digitalDate }, RELEASE_DATES_CACHE_TTL_MS);
    return digitalDate;
  } catch (e) {
    log.error({ err: e, tmdbId: movieId }, "Failed to load movie release dates");
    return null;
  }
}

export async function getMovieDigitalReleaseDateDisplay(movieId: number): Promise<string | null> {
  const key = `tmdb:movie:${movieId}:digital_display_v3`;
  const cached = await cacheRead<{ value: string | null }>(key);
  if (cached) {
    return cached.value;
  }

  try {
    const value = await MovieDigitalReleaseDateService.resolveDisplay(movieId);
    await cacheWrite(key, { value }, RELEASE_DATES_CACHE_TTL_MS);
    return value;
  } catch (e) {
    log.error({ err: e, tmdbId: movieId }, 'Failed to load movie digital release date for display');
    return null;
  }
}

async function getCatalogMovieDigitalDate(movieId: number, signal: AbortSignal): Promise<string | null> {
  const key = `tmdb:movie:${movieId}:catalog-digital:v1`;
  const cached = await cacheRead<{ value: string | null }>(key);
  if (cached) return cached.value;

  // Холодный каталог проверяет TMDB; дополнительные источники собирает фоновый агрегатор.
  const payload = await get<TmdbMovieReleaseDates>(`/movie/${movieId}/release_dates`, {}, signal);
  const value = pickEarliestDigitalReleaseDate(payload);
  await cacheWrite(key, { value }, RELEASE_DATES_CACHE_TTL_MS);
  return value;
}

function normalizeItem(item: TmdbMovie, type: "movie" | "show", lang: string) {
  const isRu = lang.startsWith("ru");
  const title = (type === "movie" ? item.title : item.name) ?? "";
  const originalTitle = type === "movie" ? item.original_title : item.original_name;
  const releaseDate = type === "movie" ? item.release_date : item.first_air_date;
  const year = releaseDate ? new Date(releaseDate).getFullYear() : null;

  return {
    tmdbId: item.id,
    type,
    title: isRu && item.title ? item.title : title,
    titleRu: item.name ?? item.title ?? null,
    originalTitle: originalTitle ?? null,
    rating: Math.round((item.vote_average ?? 0) * 10) / 10,
    popularity: item.popularity ?? 0,
    posterPath: item.poster_path ?? null,
    genre: genreFromIds(item.genre_ids, genreMapEn) || null,
    genreRu: genreFromIds(item.genre_ids, genreMapRu) || null,
    year: year ?? null,
    overview: item.overview ?? null,
    releaseDate: releaseDate ?? null,
    nextEpisode: null as null | { season: number; episode: number; airDate: string | null; title: string | null },
  };
}

type EpisodeWindowMatch = { season: number; episode: number; airDate: string | null; title: string | null };

async function getShowEpisodeInRange(
  tmdbId: number,
  detail: TmdbDetail,
  lang: string,
  from: string,
  toExclusive: string,
): Promise<EpisodeWindowMatch | null> {
  const seasonNumbers = [
    ...(detail.seasons ?? [])
      .filter(season => season.season_number > 0)
      .filter(season => {
        if (!season.air_date) return false;
        return inDateRange(season.air_date, from, toExclusive);
      })
      .map(season => season.season_number),
    detail.last_episode_to_air?.season_number,
    detail.next_episode_to_air?.season_number,
    ...(detail.seasons ?? [])
      .filter(season => season.season_number > 0)
      .sort((a, b) => b.season_number - a.season_number)
      .slice(0, 2)
      .map(season => season.season_number),
  ]
    .filter((seasonNumber): seasonNumber is number => Boolean(seasonNumber && seasonNumber > 0))
    .filter((seasonNumber, index, all) => all.indexOf(seasonNumber) === index)
    .sort((a, b) => b - a);

  if (seasonNumbers.length === 0) {
    return null;
  }

  const tmdbLang = lang === "ru" ? "ru-RU" : "en-US";
  const matchedEpisodes: TmdbEpisode[] = [];

  for (const seasonNumber of seasonNumbers) {
    try {
      const season = await get<TmdbSeasonDetails>(`/tv/${tmdbId}/season/${seasonNumber}`, {
        language: tmdbLang,
      });
      matchedEpisodes.push(
        ...(season.episodes ?? []).filter(ep => inDateRange(ep.air_date, from, toExclusive)),
      );
    } catch (e) {
      log.error({ err: e, tmdbId, seasonNumber }, "Failed to load TV season for schedule");
    }
  }

  const selected = matchedEpisodes
    .sort((a, b) => {
      // В Releases приоритет — премьера сезона (E1), затем ближайшая дата.
      const aPremiere = a.episode_number === 1 ? 0 : 1;
      const bPremiere = b.episode_number === 1 ? 0 : 1;
      if (aPremiere !== bPremiere) return aPremiere - bPremiere;
      const dateCompare = (a.air_date ?? "9999").localeCompare(b.air_date ?? "9999");
      if (dateCompare !== 0) return dateCompare;
      if (a.season_number !== b.season_number) return a.season_number - b.season_number;
      return a.episode_number - b.episode_number;
    })[0];

  if (!selected) return null;

  return {
    season: selected.season_number,
    episode: selected.episode_number,
    airDate: selected.air_date ?? null,
    title: selected.name ?? null,
  };
}

function normalizeShowDetail(detail: TmdbDetail, lang: string) {
  const releaseDate = detail.last_air_date ?? null;
  const item = normalizeItem(
    {
      ...detail,
      first_air_date: releaseDate ?? undefined,
      genre_ids: undefined,
    },
    "show",
    lang,
  );

  const genres = detail.genres ?? [];
  const genre = genres.map(g => g.name).slice(0, 2).join(", ") || null;
  return {
    ...item,
    year: item.year ?? (detail.first_air_date ? new Date(detail.first_air_date).getFullYear() : null),
    title: detail.name ?? item.title,
    titleRu: detail.name ?? null,
    originalTitle: detail.original_name ?? null,
    genre,
    genreRu: lang === "ru" ? genre : item.genreRu,
    releaseDate,
    nextEpisode: null as null | { season: number; episode: number; airDate: string | null; title: string | null },
  };
}

export async function getTrending(lang = "en") {
  await ensureGenres();
  const tmdbLang = lang === "ru" ? "ru-RU" : "en-US";
  const [movies, shows] = await Promise.all([
    get<{ results: TmdbMovie[] }>("/trending/movie/week", { language: tmdbLang }),
    get<{ results: TmdbMovie[] }>("/trending/tv/week", { language: tmdbLang }),
  ]);

  const filteredMovies = movies.results
    .filter(movie => isAllowedCatalogGenreIds("movie", movie.genre_ids))
    .slice(0, 10);

  const normalizedMovies = await Promise.all(
    filteredMovies.map(async movie => {
      const digitalDate = await getMovieDigitalReleaseDateDisplay(movie.id).catch(() => null);
      return normalizeItem(
        {
          ...movie,
          release_date: digitalDate ?? movie.release_date,
        },
        "movie",
        lang,
      );
    }),
  );

  const items = [
    ...normalizedMovies,
    ...shows.results
      .filter(show => isAllowedCatalogGenreIds("show", show.genre_ids))
      .slice(0, 10)
      .map(show => normalizeItem(show, "show", lang)),
  ];
  items.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  return items;
}

export type CatalogTypeFilter = "all" | "movie" | "show";
export type CatalogSort = "popularity" | "releaseDate" | "rating" | "title";

export interface CatalogOptions {
  page?: number;
  pageSize?: number;
  type?: CatalogTypeFilter;
  sort?: CatalogSort;
  genreId?: number;
  genreIds?: number[];
  /** Inclusive YYYY-MM-DD; defaults to getCurrentCatalogWindow().from */
  from?: string;
  /** Exclusive YYYY-MM-DD; defaults to getCurrentCatalogWindow().toExclusive */
  toExclusive?: string;
}

function buildWithGenresParam(type: "movie" | "show", genreIds: number[]): string | null {
  if (!genreIds.length) return null;
  const mapped = Array.from(
    new Set(
      genreIds
        .map((id) => mappedGenreIdForType(type, id))
        .filter((id): id is number => id != null && id > 0),
    ),
  );
  return mapped.length > 0 ? mapped.join("|") : null;
}

async function loadUpcomingShows(
  tmdbLang: string,
  lang: string,
  from: string,
  toInclusive: string,
  toExclusive: string,
  sort: CatalogSort,
  genreIds: number[],
  startPage: number,
  minItems: number,
  signal: AbortSignal,
) {
  const shows: ReturnType<typeof normalizeShowDetail>[] = [];
  let failedDetails = 0;
  let currentPage = startPage;
  let pagesScanned = 0;
  let totalPages = startPage;
  let totalResults = 0;
  const tmdbRankSort = sort === "rating" ? "vote_average.desc" : "popularity.desc";
  const detailsPerPage = Math.max(UPCOMING_SHOW_DETAIL_LIMIT, minItems);
  const maxPagesToScan = scanPageLimit(UPCOMING_SHOW_SCAN_PAGES, minItems);

  while (!signal.aborted && shows.length < minItems && pagesScanned < maxPagesToScan && currentPage <= totalPages) {
    const tvPage = await get<TmdbPage<TmdbMovie>>("/discover/tv", {
      language: tmdbLang,
      "air_date.gte": from,
      "air_date.lte": toInclusive,
      sort_by: sort === "releaseDate" ? "first_air_date.asc" : tmdbRankSort,
      include_adult: "false",
      include_null_first_air_dates: "false",
      ...(buildWithGenresParam("show", genreIds)
        ? { with_genres: buildWithGenresParam("show", genreIds)! }
        : {}),
      without_genres: excludedGenresParam("show"),
      page: String(currentPage),
    }, signal);
    totalPages = tvPage.total_pages;
    totalResults = tvPage.total_results;

    const showDetails = await Promise.all(
      tvPage.results.slice(0, detailsPerPage).map(async show => {
        try {
          return await getCachedShowDetail(show.id, tmdbLang, signal);
        } catch (e) {
          failedDetails += 1;
          log.error({ err: e, tmdbId: show.id, page: currentPage }, "Failed to load TV details for upcoming");
          return null;
        }
      }),
    );

    const normalizedShows = showDetails
      .filter((detail): detail is TmdbDetail => Boolean(detail))
      .filter(detail => [detail.next_episode_to_air?.air_date, detail.last_air_date, detail.first_air_date]
        .some(date => inDateRange(date, from, toExclusive)))
      .filter(detail => isAllowedCatalogGenreIds("show", detail.genres?.map(genre => genre.id)))
      .map(detail => {
        const item = normalizeShowDetail(detail, lang);
        const episode = detail.next_episode_to_air;
        if (episode && inDateRange(episode.air_date, from, toExclusive)) {
          item.nextEpisode = {
            season: episode.season_number,
            episode: episode.episode_number,
            airDate: episode.air_date,
            title: episode.name,
          };
          item.releaseDate = episode.air_date;
        } else if (!inDateRange(item.releaseDate, from, toExclusive)) {
          item.releaseDate = detail.first_air_date ?? null;
        }
        return item;
      });

    shows.push(...normalizedShows);

    currentPage += 1;
    pagesScanned += 1;
  }

  return { shows, totalResults, partial: failedDetails > 0 || signal.aborted };
}

async function loadUpcomingMovies(
  tmdbLang: string,
  _lang: string,
  from: string,
  toInclusive: string,
  toExclusive: string,
  sort: CatalogSort,
  genreIds: number[],
  startPage: number,
  minItems: number,
  signal: AbortSignal,
) {
  const movies: ReturnType<typeof normalizeItem>[] = [];
  let failedDetails = 0;
  let currentPage = startPage;
  let pagesScanned = 0;
  let totalPages = startPage;
  let totalResults = 0;
  const tmdbRankSort = sort === "rating" ? "vote_average.desc" : "popularity.desc";
  const releaseDatesConcurrency = Math.max(1, Math.min(UPCOMING_MOVIE_RELEASE_DATES_CONCURRENCY, 10));
  const maxPagesToScan = scanPageLimit(UPCOMING_MOVIE_SCAN_PAGES, minItems);

  while (!signal.aborted && movies.length < minItems && pagesScanned < maxPagesToScan && currentPage <= totalPages) {
    const moviePage = await get<TmdbPage<TmdbMovie>>("/discover/movie", {
      language: tmdbLang,
      with_release_type: "4",
      "release_date.gte": from,
      "release_date.lte": toInclusive,
      sort_by: sort === "releaseDate" ? "release_date.asc" : tmdbRankSort,
      include_adult: "false",
      ...(buildWithGenresParam("movie", genreIds)
        ? { with_genres: buildWithGenresParam("movie", genreIds)! }
        : {}),
      without_genres: excludedGenresParam("movie"),
      page: String(currentPage),
    }, signal);
    totalPages = moviePage.total_pages;
    totalResults = moviePage.total_results;

    for (let i = 0; !signal.aborted && i < moviePage.results.length; i += releaseDatesConcurrency) {
      const chunk = moviePage.results.slice(i, i + releaseDatesConcurrency);
      const normalizedChunk = await Promise.all(
        chunk.filter(movie => isAllowedCatalogGenreIds("movie", movie.genre_ids)).map(async movie => {
          const canonicalDate = await getCatalogMovieDigitalDate(movie.id, signal).catch(() => {
            failedDetails += 1;
            return null;
          });

          // Вариант А: Если фильм уже вышел в цифре ранее начала текущего окна каталога,
          // он не считается предстоящим релизом для этого окна.
          if (canonicalDate && canonicalDate < from) {
            return null;
          }

          const digitalDate =
            canonicalDate && inDateRange(canonicalDate, from, toExclusive)
              ? canonicalDate
              : null;

          if (!digitalDate) {
            return null;
          }

          return normalizeItem(
            {
              ...movie,
              release_date: digitalDate,
            },
            "movie",
            _lang,
          );
        }),
      );

      movies.push(
        ...normalizedChunk.filter((item): item is ReturnType<typeof normalizeItem> => Boolean(item)),
      );

      if (movies.length >= minItems) {
        break;
      }
    }

    if (movies.length >= minItems) {
      break;
    }

    currentPage += 1;
    pagesScanned += 1;
  }

  return { movies, totalResults, partial: failedDetails > 0 || signal.aborted };
}

type NormalizedItem = ReturnType<typeof normalizeItem>;

export type UpcomingCatalogResult = {
  partial?: boolean;
  items: NormalizedItem[];
  page: number;
  pageSize: number;
  totalPages: number;
  totalResults: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
};

function clampPage(value: number | undefined): number {
  if (!value || Number.isNaN(value) || value < 1) return 1;
  return Math.floor(value);
}

function clampPageSize(value: number | undefined): number {
  if (!value || Number.isNaN(value)) return 25;
  return Math.min(Math.max(Math.floor(value), 1), 100);
}

function clampGenreId(value: number | undefined): number | null {
  if (!value || Number.isNaN(value) || value <= 0) return null;
  return Math.floor(value);
}

function compareCatalogItems(sort: CatalogSort, lang: string) {
  return (a: NormalizedItem, b: NormalizedItem) => {
    if (sort === "releaseDate") {
      const dateCompare = (a.releaseDate ?? "9999").localeCompare(b.releaseDate ?? "9999");
      if (dateCompare !== 0) return dateCompare;
    } else if (sort === "title") {
      return ((lang === 'ru' && a.titleRu) || a.title).localeCompare((lang === 'ru' && b.titleRu) || b.title, lang);
    } else if (sort === "rating") {
      const ratingCompare = (b.rating ?? 0) - (a.rating ?? 0);
      if (ratingCompare !== 0) return ratingCompare;
    } else {
      const popularityCompare = (b.popularity ?? 0) - (a.popularity ?? 0);
      if (popularityCompare !== 0) return popularityCompare;
    }

    return (b.popularity ?? 0) - (a.popularity ?? 0);
  };
}

export function paginateCatalogItems<T>(items: T[], page: number, pageSize: number): T[] {
  const offset = (page - 1) * pageSize;
  return items.slice(offset, offset + pageSize);
}

function scanPageLimit(baseLimit: number, minItems: number): number {
  return Math.max(
    baseLimit,
    Math.ceil(minItems / TMDB_PAGE_SIZE) * UPCOMING_SCAN_SAFETY_MULTIPLIER,
  );
}

export function getCurrentCatalogWindow(now = new Date()) {
  const from = dateOnly(new Date(now.getFullYear(), now.getMonth(), 1));
  const toInclusive = lastDayOfMonth(now.getFullYear(), now.getMonth() + 1);
  const toExclusive = dateOnly(new Date(now.getFullYear(), now.getMonth() + 2, 1));
  return { from, toInclusive, toExclusive };
}

function resolveUpcomingWindow(options: CatalogOptions) {
  if (options.from && options.toExclusive && options.from < options.toExclusive) {
    const exclusive = new Date(`${options.toExclusive}T00:00:00`);
    exclusive.setDate(exclusive.getDate() - 1);
    return {
      from: options.from,
      toInclusive: dateOnly(exclusive),
      toExclusive: options.toExclusive,
    };
  }
  return getCurrentCatalogWindow();
}

export function getScheduleWindow(now = new Date()) {
  const fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const toExclusiveDate = new Date(fromDate);
  toExclusiveDate.setDate(fromDate.getDate() + 7);
  const toInclusiveDate = new Date(fromDate);
  toInclusiveDate.setDate(fromDate.getDate() + 6);

  return {
    from: dateOnly(fromDate),
    toInclusive: dateOnly(toInclusiveDate),
    toExclusive: dateOnly(toExclusiveDate),
  };
}

/** Окно для UI (карточки torrent/releases): −30…+120 дней от сегодня. */
export function getDisplayScheduleWindow(now = new Date()) {
  const fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  fromDate.setDate(fromDate.getDate() - 30);
  const toExclusiveDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  toExclusiveDate.setDate(toExclusiveDate.getDate() + 120);

  return {
    from: dateOnly(fromDate),
    toExclusive: dateOnly(toExclusiveDate),
  };
}

export type ShowEpisodeProgress = {
  season: number;
  airedEpisodes: number | null;
  totalEpisodes: number | null;
};

export function pickTrackedSeasonNumber(
  detail: Pick<TmdbDetail, 'seasons' | 'last_episode_to_air' | 'next_episode_to_air'>,
  targetSeason: number | null = null,
  today: string = new Date().toISOString().slice(0, 10),
): number | null {
  if (targetSeason != null && Number.isFinite(targetSeason) && targetSeason > 0) {
    return targetSeason;
  }

  const regularSeasons = (detail.seasons ?? []).filter((s) => s.season_number > 0);

  if (detail.last_episode_to_air && detail.last_episode_to_air.season_number > 0) {
    return detail.last_episode_to_air.season_number;
  }

  const latestAiredSeason = regularSeasons
    .filter((s) => s.air_date && s.air_date <= today)
    .reduce<number | null>(
      (max, s) => (max == null || s.season_number > max ? s.season_number : max),
      null,
    );
  if (latestAiredSeason != null) {
    return latestAiredSeason;
  }

  if (detail.next_episode_to_air && detail.next_episode_to_air.season_number > 0) {
    return detail.next_episode_to_air.season_number;
  }

  return regularSeasons.reduce<number | null>(
    (max, s) => (max == null || s.season_number > max ? s.season_number : max),
    null,
  );
}

export function computeSeasonEpisodeProgress(
  detail: Pick<TmdbDetail, 'seasons' | 'last_episode_to_air' | 'next_episode_to_air'>,
  seasonEpisodes: TmdbEpisode[] | null | undefined,
  targetSeason: number | null = null,
  today: string = new Date().toISOString().slice(0, 10),
): ShowEpisodeProgress | null {
  const season = pickTrackedSeasonNumber(detail, targetSeason, today);
  if (season == null) {
    return null;
  }

  const seasonMeta = (detail.seasons ?? []).find((s) => s.season_number === season);
  const metaCount =
    typeof seasonMeta?.episode_count === 'number' && seasonMeta.episode_count > 0
      ? seasonMeta.episode_count
      : null;

  if (Array.isArray(seasonEpisodes) && seasonEpisodes.length > 0) {
    const regularEpisodes = seasonEpisodes.filter((ep) => ep.episode_number > 0);
    const totalEpisodes = Math.max(regularEpisodes.length, metaCount ?? 0) || null;
    const rawAired = regularEpisodes.filter(
      (ep) => Boolean(ep.air_date && ep.air_date <= today),
    ).length;
    const airedEpisodes =
      totalEpisodes != null ? Math.min(rawAired, totalEpisodes) : rawAired;

    return {
      season,
      airedEpisodes,
      totalEpisodes,
    };
  }

  let airedEpisodes: number | null = null;
  const lastEp = detail.last_episode_to_air;
  if (lastEp && lastEp.season_number > 0) {
    if (lastEp.season_number === season) {
      airedEpisodes =
        metaCount != null ? Math.min(lastEp.episode_number, metaCount) : lastEp.episode_number;
    } else if (lastEp.season_number > season) {
      airedEpisodes = metaCount;
    } else {
      airedEpisodes = 0;
    }
  } else if (seasonMeta?.air_date && seasonMeta.air_date > today) {
    airedEpisodes = 0;
  }

  return {
    season,
    airedEpisodes,
    totalEpisodes: metaCount,
  };
}

export async function getShowEpisodeProgress(
  tmdbId: number,
  targetSeason: number | null = null,
  options?: { bypassCache?: boolean },
): Promise<ShowEpisodeProgress | null> {
  const cacheKey = `tmdb:show:${tmdbId}:season:${targetSeason ?? 'auto'}:progress_v2`;
  if (!options?.bypassCache) {
    const cached = await cacheRead<{ value: ShowEpisodeProgress | null }>(cacheKey);
    if (cached) {
      return cached.value;
    }
  }

  const detail = options?.bypassCache
    ? await get<TmdbDetail>(`/tv/${tmdbId}`, { language: 'en-US' })
    : await getCachedShowDetail(tmdbId, 'en-US');

  const today = dateOnly(new Date());
  const seasonNumber = pickTrackedSeasonNumber(detail, targetSeason, today);
  let seasonEpisodes: TmdbEpisode[] | null = null;

  if (seasonNumber != null) {
    try {
      const seasonDetail = await get<TmdbSeasonDetails>(`/tv/${tmdbId}/season/${seasonNumber}`, {
        language: 'en-US',
      });
      seasonEpisodes = seasonDetail.episodes ?? null;
    } catch (e) {
      log.warn({ err: e, tmdbId, seasonNumber }, 'Failed to load TV season for episode progress');
    }
  }

  const progress = computeSeasonEpisodeProgress(detail, seasonEpisodes, targetSeason, today);
  if (progress) {
    await cacheWrite(cacheKey, { value: progress }, SCHEDULE_CACHE_TTL_MS);
  }
  return progress;
}

export function pickNextUpcomingEpisode(
  detail: Pick<TmdbDetail, 'next_episode_to_air'>,
  seasonEpisodes: TmdbEpisode[] | null | undefined,
  targetSeason: number | null = null,
  today: string = new Date().toISOString().slice(0, 10),
): EpisodeWindowMatch | null {
  if (Array.isArray(seasonEpisodes) && seasonEpisodes.length > 0) {
    const upcoming = seasonEpisodes
      .filter(
        (ep) =>
          ep.episode_number > 0 &&
          Boolean(ep.air_date && ep.air_date >= today) &&
          (targetSeason == null || ep.season_number === targetSeason),
      )
      .sort((a, b) => {
        const dateCmp = (a.air_date ?? '9999').localeCompare(b.air_date ?? '9999');
        if (dateCmp !== 0) return dateCmp;
        return a.episode_number - b.episode_number;
      })[0];

    if (upcoming) {
      return {
        season: upcoming.season_number,
        episode: upcoming.episode_number,
        airDate: upcoming.air_date ?? null,
        title: upcoming.name ?? null,
      };
    }

    if (targetSeason != null) {
      return null;
    }
  }

  const next = detail.next_episode_to_air;
  if (
    next &&
    next.season_number > 0 &&
    next.episode_number > 0 &&
    next.air_date &&
    next.air_date >= today &&
    (targetSeason == null || next.season_number === targetSeason)
  ) {
    return {
      season: next.season_number,
      episode: next.episode_number,
      airDate: next.air_date,
      title: next.name ?? null,
    };
  }

  return null;
}

export async function getShowEpisodeForDisplay(
  tmdbId: number,
  lang = 'en',
  options?: { bypassCache?: boolean; targetSeason?: number | null },
): Promise<EpisodeWindowMatch | null> {
  const targetSeason = options?.targetSeason ?? null;
  const cacheKey = `tmdb:show:${tmdbId}:${lang}:season:${targetSeason ?? 'auto'}:next_episode_v2`;
  if (!options?.bypassCache) {
    const cached = await cacheRead<{ value: EpisodeWindowMatch | null }>(cacheKey);
    if (cached) {
      return cached.value;
    }
  }

  const tmdbLang = lang === 'ru' ? 'ru-RU' : 'en-US';
  const detail = options?.bypassCache
    ? await get<TmdbDetail>(`/tv/${tmdbId}`, { language: tmdbLang })
    : await getCachedShowDetail(tmdbId, tmdbLang);

  const today = dateOnly(new Date());
  let seasonEpisodes: TmdbEpisode[] | null = null;

  const seasonToFetch =
    targetSeason != null && targetSeason > 0
      ? targetSeason
      : detail.next_episode_to_air?.season_number ?? null;

  if (seasonToFetch != null && seasonToFetch > 0) {
    try {
      const seasonDetail = await get<TmdbSeasonDetails>(`/tv/${tmdbId}/season/${seasonToFetch}`, {
        language: tmdbLang,
      });
      seasonEpisodes = seasonDetail.episodes ?? null;
    } catch (e) {
      log.warn({ err: e, tmdbId, seasonNumber: seasonToFetch }, 'Failed to load TV season for next episode');
    }
  }

  const episode = pickNextUpcomingEpisode(detail, seasonEpisodes, targetSeason, today);
  await cacheWrite(cacheKey, { value: episode }, SCHEDULE_CACHE_TTL_MS);
  return episode;
}

/**
 * Год выхода сезона сериала для поиска раздач («Tulsa King 2026»).
 * season = null → последний вышедший сезон.
 */
export function pickShowSeasonAirYear(
  detail: Pick<TmdbDetail, 'seasons' | 'last_episode_to_air'>,
  season: number | null,
  today: string = new Date().toISOString().slice(0, 10)
): string | null {
  const seasons = (detail.seasons ?? []).filter((s) => s.season_number > 0);
  let target = season;
  if (!target) {
    target =
      detail.last_episode_to_air?.season_number ??
      seasons
        .filter((s) => s.air_date && s.air_date <= today)
        .reduce<number | null>((max, s) => (max == null || s.season_number > max ? s.season_number : max), null);
  }
  if (!target) return null;
  const airDate = seasons.find((s) => s.season_number === target)?.air_date;
  const match = airDate?.match(/^(\d{4})/);
  return match?.[1] ?? null;
}

export async function getShowSeasonAirYear(tmdbId: number, season: number | null): Promise<string | null> {
  const detail = await getCachedShowDetail(tmdbId, 'en-US');
  return pickShowSeasonAirYear(detail, season);
}

export async function getGenres(lang = "en") {
  await ensureGenres();
  const map = lang === "ru" ? genreMapRu : genreMapEn;
  return Object.entries(map)
    .map(([id, name]) => ({ id: Number(id), name }))
    .filter(genre => Number.isFinite(genre.id) && genre.name)
    .filter(genre => !EXCLUDED_CATALOG_GENRE_IDS.has(genre.id))
    .sort((a, b) => a.name.localeCompare(b.name, lang === "ru" ? "ru" : "en"));
}

export async function getShowScheduleEpisode(tmdbId: number, lang = "en") {
  const cacheKey = buildShowScheduleCacheKey(tmdbId, lang);
  const cached = await cacheRead<{
    value: { season: number; episode: number; airDate: string | null; title: string | null } | null;
  }>(cacheKey);
  if (cached) {
    return cached.value;
  }

  const tmdbLang = lang === "ru" ? "ru-RU" : "en-US";
  const detail = await getCachedShowDetail(tmdbId, tmdbLang);
  const { from, toExclusive } = getScheduleWindow();
  const episode = await getShowEpisodeInRange(tmdbId, detail, lang, from, toExclusive);
  await cacheWrite(cacheKey, { value: episode }, SCHEDULE_CACHE_TTL_MS);
  return episode;
}

function normalizeCatalogGenreIds(options: Pick<CatalogOptions, 'genreId' | 'genreIds'>): number[] {
  const merged = [
    ...(options.genreIds ?? []),
    ...(options.genreId ? [options.genreId] : []),
  ];
  return Array.from(
    new Set(merged.filter((v) => Number.isFinite(v) && v > 0).map((v) => Math.floor(v))),
  ).sort((a, b) => a - b);
}

// Digital release type = 4 in TMDB release_types enum
async function loadUpcoming(lang: string, options: CatalogOptions, budgetMs: number): Promise<UpcomingCatalogResult> {
  const page = clampPage(options.page);
  const pageSize = clampPageSize(options.pageSize);
  const type = options.type ?? "all";
  const sort = options.sort ?? "popularity";
  const genreIds = normalizeCatalogGenreIds(options);
  const genreId = genreIds[0] ?? clampGenreId(options.genreId);
  const { from, toInclusive, toExclusive } = resolveUpcomingWindow(options);
  const cacheKey = buildUpcomingCacheKey(lang, {
    page,
    pageSize,
    type,
    sort,
    genreId,
    genreIds,
    from,
    toExclusive,
  });
  const cached = await cacheRead<UpcomingCatalogResult>(cacheKey);
  if (cached) {
    return cached;
  }

  const signal = AbortSignal.timeout(budgetMs);
  await ensureGenres(signal);
  signal.throwIfAborted();

  const tmdbLang = lang === "ru" ? "ru-RU" : "en-US";
  const fetchMovies = type === "all" || type === "movie";
  const fetchShows = type === "all" || type === "show";
  const pageEnd = page * pageSize;
  const minItemsForPage = pageEnd + 1;

  const [movieResult, showResult] = await Promise.allSettled([
    fetchMovies
      ? loadUpcomingMovies(tmdbLang, lang, from, toInclusive, toExclusive, sort, genreIds, 1, minItemsForPage, signal)
      : Promise.resolve({ movies: [], totalResults: 0, partial: false }),
    fetchShows
      ? loadUpcomingShows(tmdbLang, lang, from, toInclusive, toExclusive, sort, genreIds, 1, minItemsForPage, signal)
      : Promise.resolve({ shows: [], totalResults: 0, partial: false }),
  ]);
  const movieData = movieResult.status === 'fulfilled' ? movieResult.value : { movies: [], partial: true };
  const showData = showResult.status === 'fulfilled' ? showResult.value : { shows: [], partial: true };
  const partial = movieData.partial || showData.partial || signal.aborted;
  const shows = showData.shows;

  const sortedItems = [
    ...movieData.movies,
    ...shows,
  ].sort(compareCatalogItems(sort, lang));
  const items = paginateCatalogItems(sortedItems, page, pageSize);
  const hasNextPage = sortedItems.length > pageEnd;
  const hasPreviousPage = page > 1;
  const knownResults = (page - 1) * pageSize + items.length + (hasNextPage ? 1 : 0);

  const result = {
    ...(partial ? { partial: true } : {}),
    items,
    page,
    pageSize,
    totalPages: hasNextPage ? page + 1 : page,
    totalResults: knownResults,
    hasNextPage,
    hasPreviousPage,
  };

  // Прерванный сбор не должен закреплять неполную выдачу на 30 минут.
  if (!partial) {
    await cacheWrite(cacheKey, result, UPCOMING_CACHE_TTL_MS);
  } else if (items.length === 0) {
    throw new Error('Не удалось получить данные каталога TMDB');
  }
  return result;
}

const activeUpcomingFetches = new Map<string, Promise<UpcomingCatalogResult>>();

export async function getUpcoming(lang = 'en', options: CatalogOptions = {}, budgetMs = 15_000): Promise<UpcomingCatalogResult> {
  const key = JSON.stringify([lang, options, budgetMs]);
  const existing = activeUpcomingFetches.get(key);
  if (existing) return existing;

  const pending = loadUpcoming(lang, options, budgetMs);
  activeUpcomingFetches.set(key, pending);
  try {
    return await pending;
  } finally {
    activeUpcomingFetches.delete(key);
  }
}

export function filterSearchMultiResults(results: TmdbMovie[]): TmdbMovie[] {
  return results.filter((r) => r.media_type === 'movie' || r.media_type === 'tv');
}

export async function searchContent(
  query: string,
  lang = "en",
  options?: { page?: number; signal?: AbortSignal },
) {
  const signal = options?.signal;
  const page = Math.max(1, Math.min(500, Math.floor(options?.page ?? 1)));
  await ensureGenres(signal);
  const tmdbLang = lang === "ru" ? "ru-RU" : "en-US";
  const result = await get<TmdbPage<TmdbMovie>>("/search/multi", {
    query,
    language: tmdbLang,
    include_adult: "false",
    page: String(page),
  }, signal);
  // Поиск в каталоге работает отдельным запросом без ограничений фильтрами/исключениями жанров
  const rawItems = filterSearchMultiResults(result.results)
    .map(r => normalizeItem(r, r.media_type === "movie" ? "movie" : "show", lang));

  const items = await Promise.all(
    rawItems.map(async (item) => {
      if (item.type === 'movie') {
        const digital = await getMovieDigitalReleaseDateDisplay(item.tmdbId).catch(() => null);
        if (digital) {
          return { ...item, releaseDate: digital };
        }
      }
      return item;
    })
  );

  const currentPage = result.page || page;
  const totalPages = Math.max(result.total_pages || 1, currentPage);

  return {
    items,
    page: currentPage,
    totalPages,
    totalResults: result.total_results ?? items.length,
    hasNextPage: currentPage < totalPages,
  };
}

export function resolveSeasonAwareShowMetadata(
  detail: Pick<
    TmdbDetail,
    'poster_path' | 'first_air_date' | 'overview' | 'seasons' | 'last_episode_to_air' | 'next_episode_to_air'
  >,
  detailEn?: Pick<TmdbDetail, 'poster_path' | 'overview' | 'seasons'> | null,
  targetSeason: number | null = null,
  today: string = new Date().toISOString().slice(0, 10),
) {
  const seasonNumber = pickTrackedSeasonNumber(detail, targetSeason, today);
  const seasonRu =
    seasonNumber != null
      ? (detail.seasons ?? []).find((s) => s.season_number === seasonNumber)
      : undefined;
  const seasonEn =
    seasonNumber != null
      ? (detailEn?.seasons ?? []).find((s) => s.season_number === seasonNumber)
      : undefined;

  const posterPath =
    seasonRu?.poster_path ||
    seasonEn?.poster_path ||
    detail.poster_path ||
    detailEn?.poster_path ||
    null;

  const rawDate = seasonRu?.air_date || seasonEn?.air_date || detail.first_air_date || null;
  const yearMatch = rawDate?.match(/^(\d{4})/);
  const year = yearMatch ? Number(yearMatch[1]) : null;

  const seasonOverviewRu = seasonRu?.overview?.trim() || null;
  const seasonOverviewEn = seasonEn?.overview?.trim() || null;
  const showOverviewRu = detail.overview?.trim() || null;
  const showOverviewEn = detailEn?.overview?.trim() || showOverviewRu;

  const seasonEpisodeCount =
    (typeof seasonRu?.episode_count === 'number' && seasonRu.episode_count > 0
      ? seasonRu.episode_count
      : null) ??
    (typeof seasonEn?.episode_count === 'number' && seasonEn.episode_count > 0
      ? seasonEn.episode_count
      : null);

  return {
    seasonNumber,
    posterPath,
    year,
    overviewRu: seasonOverviewRu || showOverviewRu,
    overviewEn: seasonOverviewEn || showOverviewEn,
    seasonEpisodeCount,
  };
}

export async function resolveImdbId(tmdbId: number, type: 'movie' | 'show') {
  const endpoint = type === 'movie' ? '/movie/' + tmdbId : '/tv/' + tmdbId;
  const cachedExternal = await MediaExternalIdsService.findOne({
    mediaType: type === 'movie' ? 'movie' : 'show',
    tmdbId: String(tmdbId),
  });

  let imdbId: string | null = cachedExternal?.imdbId ?? null;
  if (!imdbId) {
    try {
      const external = await get<TmdbExternalIds>(`${endpoint}/external_ids`);
      imdbId = external.imdb_id ?? null;
      if (imdbId) {
        await MediaExternalIdsService.upsert({
          mediaType: type === 'movie' ? 'movie' : 'show',
          tmdbId: String(tmdbId),
          imdbId,
        });
      }
    } catch (e) {
      log.error({ err: e, tmdbId, type }, 'Failed to load external ids');
    }
  }

  return imdbId;
}

const CYRILLIC_RE = /[А-Яа-яЁё]/;

export function hasCyrillic(value: string | null | undefined): boolean {
  return Boolean(value && CYRILLIC_RE.test(value));
}

function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Разрешает русскую локализацию названия и описания из ответа TMDB.
 * Учитывает:
 * 1) основной ответ `language=ru-RU`;
 * 2) все русскоязычные переводы в `translations` (`ru-RU`, затем другие `ru-*` регионы);
 * 3) русскоязычные альтернативные названия в `alternative_titles` (`iso_3166_1 === 'RU'`).
 */
export function resolveTmdbRussianLocalization(
  detailRu: Pick<TmdbDetail, "title" | "name" | "overview" | "translations" | "alternative_titles">,
  detailEn: Pick<TmdbDetail, "title" | "name" | "overview"> | null | undefined,
  type: "movie" | "show",
): { titleRu: string | null; overviewRu: string | null } {
  const primaryTitle = cleanText(type === "movie" ? detailRu.title : detailRu.name);
  const enTitle = cleanText(detailEn ? (type === "movie" ? detailEn.title : detailEn.name) : null);
  const primaryOverview = cleanText(detailRu.overview);
  const enOverview = cleanText(detailEn?.overview);

  const ruTranslations = (detailRu.translations?.translations ?? [])
    .filter((entry) => entry?.iso_639_1?.toLowerCase() === "ru")
    .sort((a, b) => {
      const aScore = a.iso_3166_1?.toUpperCase() === "RU" ? 0 : 1;
      const bScore = b.iso_3166_1?.toUpperCase() === "RU" ? 0 : 1;
      return aScore - bScore;
    });

  // 1. Название (приоритет кириллице, затем отличию от EN)
  let titleRu: string | null = null;
  if (primaryTitle && hasCyrillic(primaryTitle)) {
    titleRu = primaryTitle;
  } else {
    const translationTitles = ruTranslations
      .map((entry) => cleanText(type === "movie" ? entry.data?.title : entry.data?.name))
      .filter((v): v is string => Boolean(v));
    const cyrillicFromTranslations = translationTitles.find((t) => hasCyrillic(t));
    if (cyrillicFromTranslations) {
      titleRu = cyrillicFromTranslations;
    } else {
      const altList =
        type === "movie"
          ? detailRu.alternative_titles?.titles ?? []
          : detailRu.alternative_titles?.results ?? [];
      const ruAlts = altList
        .filter((a) => a?.iso_3166_1?.toUpperCase() === "RU")
        .map((a) => cleanText(a.title))
        .filter((v): v is string => Boolean(v));
      const cyrillicFromAlt = ruAlts.find((t) => hasCyrillic(t));
      if (cyrillicFromAlt) {
        titleRu = cyrillicFromAlt;
      } else if (primaryTitle && primaryTitle !== enTitle) {
        titleRu = primaryTitle;
      } else {
        titleRu = translationTitles[0] ?? primaryTitle ?? null;
      }
    }
  }

  // 2. Описание (TMDB часто отдаёт пустую строку "" для ru-RU при наличии перевода в другом ru-* регионе)
  let overviewRu: string | null = null;
  if (primaryOverview && hasCyrillic(primaryOverview)) {
    overviewRu = primaryOverview;
  } else {
    const translationOverviews = ruTranslations
      .map((entry) => cleanText(entry.data?.overview))
      .filter((v): v is string => Boolean(v));
    const cyrillicOverview = translationOverviews.find((o) => hasCyrillic(o));
    if (cyrillicOverview) {
      overviewRu = cyrillicOverview;
    } else if (primaryOverview && primaryOverview !== enOverview) {
      overviewRu = primaryOverview;
    } else {
      overviewRu = translationOverviews[0] ?? primaryOverview ?? null;
    }
  }

  return { titleRu, overviewRu };
}

export interface LocalizedReleaseMetadataSnapshot {
  title: string | null;
  titleRu: string | null;
  genre: string | null;
  genreRu: string | null;
  rating: number | null;
  popularity: number | null;
  posterPath: string | null;
  year: number | null;
  overviewRu: string | null;
}

const LOCALIZED_META_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * Облегчённая загрузка локализованных RU-метаданных из TMDB для актуализации записей watchlist.
 */
export async function getLocalizedReleaseMetadata(
  tmdbId: number,
  type: "movie" | "show",
): Promise<LocalizedReleaseMetadataSnapshot | null> {
  const cacheKey = `tmdb:meta-ru:v1:${type}:${tmdbId}`;
  const cached = await cacheRead<LocalizedReleaseMetadataSnapshot>(cacheKey);
  if (cached) {
    return cached;
  }

  const endpoint = type === "movie" ? `/movie/${tmdbId}` : `/tv/${tmdbId}`;
  const detailRu = await get<TmdbDetail>(endpoint, {
    language: "ru-RU",
    append_to_response: "translations,alternative_titles",
  });

  const resolved = resolveTmdbRussianLocalization(detailRu, null, type);
  const originalTitle = cleanText(
    type === "movie" ? detailRu.original_title : detailRu.original_name,
  );
  const rawDate = type === "movie" ? detailRu.release_date : detailRu.first_air_date;
  const parsedYear = rawDate ? new Date(rawDate).getFullYear() : Number.NaN;
  const genreRu =
    (detailRu.genres ?? [])
      .map((g) => g.name)
      .filter(Boolean)
      .slice(0, 2)
      .join(", ") || null;

  const snapshot: LocalizedReleaseMetadataSnapshot = {
    title: originalTitle ?? cleanText(type === "movie" ? detailRu.title : detailRu.name),
    titleRu: resolved.titleRu,
    genre: null,
    genreRu,
    rating:
      typeof detailRu.vote_average === "number" && detailRu.vote_average > 0
        ? Math.round(detailRu.vote_average * 10) / 10
        : null,
    popularity:
      typeof detailRu.popularity === "number" && detailRu.popularity > 0
        ? detailRu.popularity
        : null,
    posterPath: detailRu.poster_path ?? null,
    year: Number.isFinite(parsedYear) ? parsedYear : null,
    overviewRu: resolved.overviewRu,
  };

  await cacheWrite(cacheKey, snapshot, LOCALIZED_META_CACHE_TTL_MS);
  return snapshot;
}

export async function getContentDetail(
  tmdbId: number,
  type: "movie" | "show",
  lang = "en",
  options?: { useSeasonMetadata?: boolean; targetSeason?: number | null },
) {
  const tmdbLang = lang === "ru" ? "ru-RU" : "en-US";
  const endpoint = type === "movie" ? `/movie/${tmdbId}` : `/tv/${tmdbId}`;
  const [detail, detailEn] = await Promise.all([
    get<TmdbDetail>(endpoint, {
      language: tmdbLang,
      append_to_response:
        lang === "ru" ? "credits,videos,translations,alternative_titles" : "credits,videos",
    }),
    lang !== "en"
      ? get<TmdbDetail>(endpoint, { language: "en-US", append_to_response: "credits,videos" })
      : Promise.resolve(null as TmdbDetail | null),
  ]);

  const imdbId = await resolveImdbId(tmdbId, type);

  const ruLoc =
    lang === "ru" ? resolveTmdbRussianLocalization(detail, detailEn, type) : null;
  const title = ruLoc?.titleRu ?? ((type === "movie" ? detail.title : detail.name) ?? "");
  const titleEn = detailEn ? (type === "movie" ? detailEn.title : detailEn.name) ?? title : title;
  let nextEpisode: { season: number; episode: number; airDate: string | null; title: string | null } | null = null;
  let releaseDate = type === "movie" ? detail.release_date : detail.first_air_date;

  if (type === "show") {
    const { from, toExclusive } = getScheduleWindow();
    nextEpisode = await getShowEpisodeInRange(tmdbId, detail, lang, from, toExclusive);
  } else {
    const digital = await getMovieDigitalReleaseDateDisplay(tmdbId).catch(() => null);
    if (digital) {
      releaseDate = digital;
    }
  }

  const seasonMeta =
    type === "show" && options?.useSeasonMetadata
      ? resolveSeasonAwareShowMetadata(detail, detailEn, options.targetSeason ?? null)
      : null;

  const fallbackYear = (type === "movie" ? detail.release_date : detail.first_air_date)
    ? new Date((type === "movie" ? detail.release_date : detail.first_air_date) as string).getFullYear()
    : null;
  const year = seasonMeta?.year ?? fallbackYear;

  const genres = detail.genres ?? [];
  const genre = genres.map(g => g.name).slice(0, 2).join(", ") || null;

  const runtimeMin =
    detail.runtime ??
    (detail.episode_run_time && detail.episode_run_time[0] ? detail.episode_run_time[0] : null);
  const duration = runtimeMin ? `${runtimeMin}` : null;

  const cast = (detail.credits?.cast ?? [])
    .sort((a, b) => a.order - b.order)
    .slice(0, 10)
    .map(c => c.name);

  const trailer =
    detail.videos?.results?.find(v => v.site === "YouTube" && v.type === "Trailer")?.key ?? null;

  const todayIso = new Date().toISOString().slice(0, 10);
  const rawSeasons =
    type === "show"
      ? (detail.seasons ?? [])
          .filter((s) => (s.season_number ?? 0) >= 1)
          .sort((a, b) => a.season_number - b.season_number)
      : [];

  const lastAiredSeason = detail.last_episode_to_air?.season_number ?? null;
  const lastAiredEpisode = detail.last_episode_to_air?.episode_number ?? null;
  const nextEpSeason = detail.next_episode_to_air?.season_number ?? nextEpisode?.season ?? null;

  const seasons = rawSeasons.map((s) => {
    const epCount = Math.max(0, s.episode_count ?? 0);
    const airDate = s.air_date ?? null;
    const isFutureByDate = !airDate || airDate > todayIso;

    let status: "aired" | "airing" | "announced" = "announced";
    let airedEpisodesCount = 0;

    if (lastAiredSeason != null && s.season_number < lastAiredSeason) {
      status = "aired";
      airedEpisodesCount = epCount;
    } else if (lastAiredSeason != null && s.season_number === lastAiredSeason) {
      airedEpisodesCount =
        lastAiredEpisode != null
          ? epCount > 0
            ? Math.min(epCount, lastAiredEpisode)
            : lastAiredEpisode
          : epCount;
      const hasMoreInSameSeason =
        nextEpSeason === s.season_number || (epCount > 0 && airedEpisodesCount < epCount);
      status = hasMoreInSameSeason ? "airing" : "aired";
    } else if (lastAiredSeason != null && s.season_number > lastAiredSeason) {
      status = "announced";
      airedEpisodesCount = 0;
    } else if (!isFutureByDate) {
      status = "aired";
      airedEpisodesCount = epCount;
    }

    return {
      seasonNumber: s.season_number,
      name: s.name || `Season ${s.season_number}`,
      episodeCount: epCount,
      airedEpisodesCount,
      airDate,
      status,
    };
  });

  const airedSeasonsCount = seasons.filter((s) => s.status !== "announced").length;
  const announcedSeasonsCount = seasons.filter((s) => s.status === "announced").length;
  const airedEpisodesTotal = seasons.reduce((sum, s) => sum + s.airedEpisodesCount, 0);

  return {
    tmdbId: detail.id,
    type,
    title: titleEn,
    titleRu: lang === "ru" ? title : null,
    originalTitle: (type === "movie" ? detail.original_title : detail.original_name) ?? null,
    rating: Math.round((detail.vote_average ?? 0) * 10) / 10,
    popularity: detail.popularity ?? 0,
    posterPath: seasonMeta?.posterPath ?? detail.poster_path ?? null,
    genre,
    genreRu: lang === "ru" ? genre : null,
    year: year ?? null,
    overview: cleanText(seasonMeta?.overviewEn) ?? cleanText(detailEn?.overview) ?? cleanText(detail.overview),
    overviewRu:
      lang === "ru"
        ? (cleanText(seasonMeta?.overviewRu) ?? ruLoc?.overviewRu ?? cleanText(detail.overview))
        : null,
    releaseDate: releaseDate ?? null,
    duration,
    cast,
    trailerKey: trailer,
    nextEpisode,
    imdbId,
    totalSeasons: type === "show" ? (detail.number_of_seasons ?? seasons.length ?? null) : null,
    totalEpisodes: type === "show" ? (detail.number_of_episodes ?? null) : null,
    seasonEpisodeCount: seasonMeta?.seasonEpisodeCount ?? null,
    ...(type === "show"
      ? {
          seasons,
          airedSeasonsCount,
          announcedSeasonsCount,
          airedEpisodesTotal,
        }
      : {}),
  };
}

export async function getShowSeasonEpisodes(
  tmdbId: number,
  seasonNumber: number,
  lang = "ru",
) {
  const tmdbLang = lang === "ru" ? "ru-RU" : "en-US";
  const cacheKey = `tmdb:show_season_eps:${tmdbId}:s${seasonNumber}:${tmdbLang}:v1`;
  const cached = await cacheRead<{
    seasonNumber: number;
    name: string;
    episodes: Array<{
      episodeNumber: number;
      name: string;
      airDate: string | null;
      isAired: boolean;
      runtime: number | null;
    }>;
  }>(cacheKey);
  if (cached) return cached;

  const data = await get<{
    name?: string;
    season_number?: number;
    episodes?: Array<{
      episode_number: number;
      name?: string;
      air_date?: string | null;
      runtime?: number | null;
    }>;
  }>(`/tv/${tmdbId}/season/${seasonNumber}`, { language: tmdbLang });

  const todayIso = new Date().toISOString().slice(0, 10);
  const episodes = (data.episodes ?? [])
    .filter((ep) => Number.isInteger(ep.episode_number) && ep.episode_number >= 1)
    .map((ep) => {
      const airDate = ep.air_date ?? null;
      const isAired = Boolean(airDate && airDate <= todayIso);
      return {
        episodeNumber: ep.episode_number,
        name: ep.name || `Episode ${ep.episode_number}`,
        airDate,
        isAired,
        runtime: ep.runtime ?? null,
      };
    });

  const result = {
    seasonNumber: data.season_number ?? seasonNumber,
    name: data.name || `Season ${seasonNumber}`,
    episodes,
  };

  await cacheWrite(cacheKey, result, 6 * 60 * 60 * 1000); // 6 hours
  return result;
}

/**
 * Resolve rich AniSync torrent metadata from an IMDb id.
 * Uses the same TMDB client/retry/cache boundary as Releases.
 */
export async function findContentByImdb(
  imdbId: string,
  lang = "ru",
  options?: { targetSeason?: number | null },
) {
  const found = await get<{
    movie_results?: TmdbMovie[];
    tv_results?: TmdbMovie[];
  }>(`/find/${encodeURIComponent(imdbId)}`, {
    external_source: "imdb_id",
    language: lang === "ru" ? "ru-RU" : "en-US",
  });

  const movie = found.movie_results?.[0];
  const show = found.tv_results?.[0];
  if (!movie && !show) {
    return null;
  }

  const type = movie ? "movie" : "show";
  const match = movie ?? show!;
  const detail = await getContentDetail(match.id, type, lang, {
    useSeasonMetadata: type === "show",
    targetSeason: options?.targetSeason ?? null,
  });

  return {
    imdbId,
    tmdbId: detail.tmdbId,
    type: type === "show" ? ("tv" as const) : ("movie" as const),
    title: detail.titleRu || detail.title,
    originalTitle: detail.originalTitle,
    posterUrl: detail.posterPath
      ? `https://image.tmdb.org/t/p/w500${detail.posterPath}`
      : null,
    year: detail.year == null ? null : String(detail.year),
    genre: detail.genreRu || detail.genre,
    plot: detail.overviewRu || detail.overview,
    rating: detail.rating != null && detail.rating > 0 ? String(detail.rating) : null,
    runtime: detail.duration,
    totalSeasons: detail.totalSeasons,
    totalEpisodes: detail.totalEpisodes,
    seasonEpisodeCount: detail.seasonEpisodeCount,
  };
}
