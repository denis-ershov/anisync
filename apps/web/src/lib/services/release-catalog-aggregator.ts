import { cacheRead, cacheWrite } from '@/lib/cache/store';
import type { CatalogOptions, UpcomingCatalogResult } from '@/lib/integrations/tmdb';
import {
  getUpcoming,
  getScheduleWindow,
  getCurrentCatalogWindow,
  findContentByImdb,
  getContentDetail,
  getMovieDigitalReleaseDateDisplay,
  paginateCatalogItems,
} from '@/lib/integrations/tmdb';
import { getWebSchedule, getBroadcastSchedule } from '@/lib/integrations/tvmaze/client';
import {
  getMoviesCalendar,
  getShowsCalendar,
  getStreamingCalendar,
  isTraktEnabled,
} from '@/lib/integrations/trakt/client';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('services:release-catalog-aggregator');

const MERGED_CACHE_TTL_MS = Number.parseInt(process.env.RELEASES_MERGED_CATALOG_TTL_MS ?? '1800000', 10);
const TVMAZE_COUNTRY = process.env.TVMAZE_SCHEDULE_COUNTRY ?? 'RU';
const TMDB_ENRICH_CONCURRENCY = 6;

type NormalizedItem = UpcomingCatalogResult['items'][number] & { imdbId?: string | null };

interface CatalogSnapshot {
  items: NormalizedItem[];
  updatedAt: number;
}

function normalizePoolGenreIds(options: Pick<CatalogOptions, 'genreId' | 'genreIds'>): number[] {
  const merged = [
    ...(options.genreIds ?? []),
    ...(options.genreId ? [options.genreId] : []),
  ];
  return Array.from(
    new Set(merged.filter((v) => Number.isFinite(v) && v > 0).map((v) => Math.floor(v))),
  ).sort((a, b) => a - b);
}

function poolCacheKey(lang: string, options: CatalogOptions, from: string, toExclusive: string): string {
  const gIds = normalizePoolGenreIds(options);
  const genreKey = gIds.length > 0 ? gIds.join(',') : '0';
  return `releases:catalog:pool:v6:${lang}:${options.type ?? 'all'}:${options.sort ?? 'popularity'}:${genreKey}:${from}:${toExclusive}`;
}

function dateOnly(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function daysBetween(from: string, toExclusive: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${toExclusive}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return 1;
  }
  return Math.max(1, Math.round((end - start) / 86_400_000));
}

/**
 * Окно Discover-каталога.
 * По умолчанию — текущий + следующий календарный месяц (как TMDB getUpcoming).
 * Если задан RELEASES_CATALOG_WINDOW_DAYS — rolling N дней от сегодня.
 */
export function resolveCatalogWindow(now = new Date()) {
  const customDays = Number.parseInt(process.env.RELEASES_CATALOG_WINDOW_DAYS ?? '', 10);
  if (Number.isFinite(customDays) && customDays > 0) {
    const fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const toExclusiveDate = new Date(fromDate);
    toExclusiveDate.setDate(fromDate.getDate() + customDays);
    const toInclusiveDate = new Date(fromDate);
    toInclusiveDate.setDate(fromDate.getDate() + customDays - 1);

    const from = dateOnly(fromDate);
    const toExclusive = dateOnly(toExclusiveDate);
    const toInclusive = dateOnly(toInclusiveDate);
    return { from, toInclusive, toExclusive, days: customDays };
  }

  const { from, toInclusive, toExclusive } = getCurrentCatalogWindow(now);
  const days = daysBetween(from, toExclusive);
  return { from, toInclusive, toExclusive, days };
}

function itemKey(item: { tmdbId: number; type: string }): string {
  return `${item.type}:${item.tmdbId}`;
}

function dateKeysInRange(from: string, days: number): string[] {
  const keys: string[] = [];
  const base = new Date(`${from}T00:00:00Z`);
  for (let i = 0; i < days; i += 1) {
    const current = new Date(base.getTime() + i * 86_400_000);
    keys.push(current.toISOString().slice(0, 10));
  }
  return keys;
}

function mapPool<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await fn(items[current]);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  return Promise.all(workers).then(() => results);
}

function compareCatalogItems(sort: NonNullable<CatalogOptions['sort']>, lang: string) {
  return (a: NormalizedItem, b: NormalizedItem) => {
    if (sort === 'title') return ((lang === 'ru' && a.titleRu) || a.title).localeCompare((lang === 'ru' && b.titleRu) || b.title, lang);
    if (sort === 'releaseDate') {
      const dateA = a.type === 'show' ? a.nextEpisode?.airDate ?? a.releaseDate : a.releaseDate;
      const dateB = b.type === 'show' ? b.nextEpisode?.airDate ?? b.releaseDate : b.releaseDate;
      const dateCompare = (dateA ?? '9999').localeCompare(dateB ?? '9999');
      if (dateCompare !== 0) return dateCompare;
    } else if (sort === 'rating') {
      const ratingCompare = (b.rating ?? 0) - (a.rating ?? 0);
      if (ratingCompare !== 0) return ratingCompare;
    } else {
      const popularityCompare = (b.popularity ?? 0) - (a.popularity ?? 0);
      if (popularityCompare !== 0) return popularityCompare;
    }

    return (b.popularity ?? 0) - (a.popularity ?? 0);
  };
}

async function resolveFromTmdbId(
  tmdbId: number,
  type: 'movie' | 'show',
  lang: string,
  schedule: Pick<NormalizedItem, 'releaseDate' | 'nextEpisode'>,
  imdbId?: string | null
): Promise<NormalizedItem | null> {
  const detail = await getContentDetail(tmdbId, type, lang).catch(() => null);
  if (!detail) {
    return null;
  }

  return {
    tmdbId: detail.tmdbId,
    type,
    title: detail.title,
    titleRu: detail.titleRu,
    originalTitle: detail.originalTitle,
    rating: detail.rating,
    popularity: detail.popularity,
    posterPath: detail.posterPath,
    genre: detail.genre,
    genreRu: detail.genreRu,
    year: detail.year,
    overview: detail.overview,
    // Для фильмов всегда отдаем каноническую цифровую дату из getContentDetail (TMDB release_dates),
    // чтобы сторонние календари стримингов не подменяли официальный цифровой релиз.
    releaseDate: type === 'movie' ? (detail.releaseDate ?? schedule.releaseDate) : (schedule.releaseDate ?? detail.releaseDate),
    nextEpisode: schedule.nextEpisode ?? detail.nextEpisode,
    imdbId: imdbId ?? detail.imdbId ?? null,
  };
}

async function resolveFromImdb(
  imdbId: string,
  lang: string,
  typeHint?: 'movie' | 'show'
): Promise<NormalizedItem | null> {
  const found = await findContentByImdb(imdbId, lang).catch(() => null);
  if (!found?.tmdbId) {
    return null;
  }

  const type = found.type === 'tv' ? 'show' : 'movie';
  if (typeHint && type !== typeHint) {
    return null;
  }

  let canonicalMovieDate: string | null = null;
  if (type === 'movie') {
    canonicalMovieDate = await getMovieDigitalReleaseDateDisplay(found.tmdbId).catch(() => null);
  }

  return {
    tmdbId: found.tmdbId,
    type,
    title: found.title || found.originalTitle || imdbId,
    titleRu: lang === 'ru' ? found.title : null,
    originalTitle: found.originalTitle,
    rating: found.rating ? Number(found.rating) : 0,
    popularity: 0,
    posterPath: found.posterUrl?.includes('/t/p/')
      ? found.posterUrl.replace(/^https:\/\/image\.tmdb\.org\/t\/p\/w\d+/, '')
      : null,
    genre: found.genre,
    genreRu: lang === 'ru' ? found.genre : null,
    year: found.year ? Number(found.year) : null,
    overview: found.plot,
    releaseDate: canonicalMovieDate,
    nextEpisode: null,
    imdbId,
  };
}

async function collectTvmazeItems(lang: string, from: string, days: number): Promise<NormalizedItem[]> {
  const dates = dateKeysInRange(from, Math.min(days, 7));
  const results: NormalizedItem[] = [];
  const seenImdb = new Set<string>();

  for (const date of dates) {
    const [web, broadcast] = await Promise.all([
      getWebSchedule(TVMAZE_COUNTRY, date),
      getBroadcastSchedule(TVMAZE_COUNTRY, date),
    ]);

    for (const ep of [...web, ...broadcast]) {
      const show = ep.show;
      const imdb = show?.externals?.imdb;
      if (!imdb || seenImdb.has(imdb)) {
        continue;
      }
      seenImdb.add(imdb);

      const resolved = await resolveFromImdb(imdb, lang, 'show');
      if (!resolved) {
        continue;
      }

      results.push({
        ...resolved,
        releaseDate: ep.airdate ?? date,
        nextEpisode: {
          season: ep.season,
          episode: ep.number ?? 0,
          airDate: ep.airdate ?? date,
          title: ep.name,
        },
        popularity: show?.weight ?? resolved.popularity,
        rating: show?.rating?.average ?? resolved.rating,
        imdbId: imdb,
      });
    }
  }

  return results;
}

async function collectTraktItems(lang: string, from: string, days: number): Promise<NormalizedItem[]> {
  if (!isTraktEnabled()) {
    return [];
  }

  const seen = new Set<string>();
  const jobs: Array<() => Promise<NormalizedItem | null>> = [];

  const enqueueMovie = (
    movie: { title?: string; year?: number; ids?: { imdb?: string | null; tmdb?: number | null } } | undefined,
    released: string | null
  ) => {
    const imdb = movie?.ids?.imdb ?? null;
    const tmdb = movie?.ids?.tmdb;
    if (tmdb) {
      const key = `movie:${tmdb}`;
      if (seen.has(key)) return;
      seen.add(key);
      jobs.push(() =>
        resolveFromTmdbId(tmdb, 'movie', lang, { releaseDate: released, nextEpisode: null }, imdb)
      );
      return;
    }
    if (imdb) {
      const key = `imdb:${imdb}`;
      if (seen.has(key)) return;
      seen.add(key);
      jobs.push(async () => {
        const resolved = await resolveFromImdb(imdb, lang, 'movie');
        return resolved ? { ...resolved, releaseDate: released ?? resolved.releaseDate } : null;
      });
    }
  };

  const [movies, shows, streaming] = await Promise.all([
    getMoviesCalendar(from, days),
    getShowsCalendar(from, days),
    getStreamingCalendar(from, days),
  ]);

  for (const entry of movies) {
    enqueueMovie(entry.movie, entry.released?.slice(0, 10) ?? null);
  }
  for (const entry of streaming) {
    enqueueMovie(
      entry.movie,
      entry.released?.slice(0, 10) ?? entry.first_aired?.slice(0, 10) ?? null
    );
  }

  for (const entry of shows) {
    const imdb = entry.show?.ids?.imdb ?? null;
    const tmdb = entry.show?.ids?.tmdb;
    const airDate = entry.first_aired?.slice(0, 10) ?? null;
    const nextEpisode =
      entry.episode?.season != null && entry.episode?.number != null
        ? {
            season: entry.episode.season,
            episode: entry.episode.number,
            airDate,
            title: entry.episode.title ?? null,
          }
        : null;

    if (tmdb) {
      const key = `show:${tmdb}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push(() =>
        resolveFromTmdbId(tmdb, 'show', lang, { releaseDate: airDate, nextEpisode }, imdb)
      );
      continue;
    }

    if (imdb) {
      const key = `imdb:${imdb}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push(async () => {
        const resolved = await resolveFromImdb(imdb, lang, 'show');
        if (!resolved) return null;
        return {
          ...resolved,
          releaseDate: airDate ?? resolved.releaseDate,
          nextEpisode: nextEpisode ?? resolved.nextEpisode,
        };
      });
    }
  }

  const resolved = await mapPool(jobs, TMDB_ENRICH_CONCURRENCY, (job) => job());
  return resolved.filter((item): item is NormalizedItem => Boolean(item?.tmdbId && item.posterPath));
}

function enrichTmdbFromExternal(base: NormalizedItem, extra: NormalizedItem): NormalizedItem {
  return {
    ...base,
    releaseDate: base.type === 'movie' ? (base.releaseDate ?? extra.releaseDate) : (base.releaseDate ?? extra.releaseDate),
    nextEpisode: base.nextEpisode ?? extra.nextEpisode,
    posterPath: base.posterPath ?? extra.posterPath,
    rating: base.rating && base.rating > 0 ? base.rating : extra.rating ?? base.rating,
    popularity: Math.max(base.popularity ?? 0, extra.popularity ?? 0),
    genre: base.genre ?? extra.genre,
    genreRu: base.genreRu ?? extra.genreRu,
    overview: base.overview ?? extra.overview,
    titleRu: base.titleRu ?? extra.titleRu,
    imdbId: base.imdbId ?? extra.imdbId ?? null,
  };
}

/** Prefer richer metadata when the same IMDb id maps to conflicting TMDB ids. */
function mergeByImdb(items: NormalizedItem[]): NormalizedItem[] {
  const byKey = new Map<string, NormalizedItem>();
  const imdbOwner = new Map<string, string>();

  for (const item of items) {
    const key = itemKey(item);
    const existing = byKey.get(key);
    if (existing) {
      byKey.set(key, enrichTmdbFromExternal(existing, item));
    } else {
      byKey.set(key, item);
    }

    const imdb = item.imdbId;
    if (!imdb) continue;
    const ownerKey = imdbOwner.get(imdb);
    if (!ownerKey) {
      imdbOwner.set(imdb, key);
      continue;
    }
    if (ownerKey === key) continue;

    const owner = byKey.get(ownerKey);
    const current = byKey.get(key);
    if (!owner || !current) continue;

    const preferCurrent =
      (current.posterPath && !owner.posterPath) ||
      (current.popularity ?? 0) > (owner.popularity ?? 0) ||
      ((current.rating ?? 0) > (owner.rating ?? 0) && Boolean(current.posterPath));

    if (preferCurrent) {
      byKey.set(key, enrichTmdbFromExternal(current, owner));
      byKey.delete(ownerKey);
      imdbOwner.set(imdb, key);
    } else {
      byKey.set(ownerKey, enrichTmdbFromExternal(owner, current));
      byKey.delete(key);
    }
  }

  return [...byKey.values()];
}

const activePoolFetches = new Map<string, Promise<NormalizedItem[]>>();

async function fetchMergedPool(
  lang: string,
  type: 'all' | 'movie' | 'show',
  sort: NonNullable<CatalogOptions['sort']>,
  genreIds: number[],
  from: string,
  toExclusive: string,
  days: number,
): Promise<NormalizedItem[]> {
  const key = poolCacheKey(
    lang,
    { type, sort, genreId: genreIds[0], genreIds },
    from,
    toExclusive,
  );
  const cached = await cacheRead<CatalogSnapshot>(key);
  if (cached && Date.now() - cached.updatedAt < MERGED_CACHE_TTL_MS) {
    return cached.items;
  }

  const existingFetch = activePoolFetches.get(key);
  if (existingFetch) {
    return existingFetch;
  }

  const fetchPromise = (async () => {
    // Предварительно тянем 100 элементов пула (для мгновенной пагинации 1-4 страниц)
    const tmdbPoolSize = 100;
    const tmdbPromise = getUpcoming(lang, {
      page: 1,
      pageSize: tmdbPoolSize,
      type,
      sort,
      genreId: genreIds[0],
      genreIds: genreIds.length > 0 ? genreIds : undefined,
      from,
      toExclusive,
    }, 120_000);

    const [tmdb, tvmazeItems, traktItems] = await Promise.all([
      tmdbPromise,
      (type === 'movie' ? Promise.resolve([]) : collectTvmazeItems(lang, from, days)).catch((err) => {
        log.error({ err }, 'TVmaze catalog collect failed');
        return [] as NormalizedItem[];
      }),
      collectTraktItems(lang, from, days).catch((err) => {
        log.error({ err }, 'Trakt catalog collect failed');
        return [] as NormalizedItem[];
      }),
    ]);

    const map = new Map<string, NormalizedItem>();

    for (const item of tmdb.items) {
      map.set(itemKey(item), item);
    }

    for (const item of [...tvmazeItems, ...traktItems]) {
      if (type !== 'all' && item.type !== type) {
        continue;
      }
      const key = itemKey(item);
      const existing = map.get(key);
      if (existing) {
        map.set(key, enrichTmdbFromExternal(existing, item));
      } else if (item.posterPath && genreIds.length === 0) {
        map.set(key, item);
      }
    }

    const needsPoster = [...map.values()].filter((item) => !item.posterPath);
    if (needsPoster.length > 0) {
      const enriched = await mapPool(needsPoster, TMDB_ENRICH_CONCURRENCY, async (item) => {
        const detail = await resolveFromTmdbId(
          item.tmdbId,
          item.type,
          lang,
          { releaseDate: item.releaseDate, nextEpisode: item.nextEpisode },
          item.imdbId
        );
        return detail ? enrichTmdbFromExternal(detail, item) : item;
      });
      for (const item of enriched) {
        map.set(itemKey(item), item);
      }
    }

    let merged = mergeByImdb([...map.values()]);

    merged = merged.filter((item) => {
      if (!item.posterPath) {
        return false;
      }

      // Вариант А: Если фильм уже вышел в цифре ранее начала текущего окна каталога (например, 21 июля при окне с 1 сентября),
      // он не считается предстоящим релизом для этого окна.
      if (item.type === 'movie' && item.releaseDate && item.releaseDate < from) {
        return false;
      }

      const date = item.type === 'show' ? item.nextEpisode?.airDate ?? item.releaseDate : item.releaseDate;
      if (!date) {
        return Boolean(item.popularity);
      }
      return date >= from && date < toExclusive;
    });

    merged.sort(compareCatalogItems(sort, lang));

    // Последний успешный снимок доступен во время обновления и сбоев источников.
    if (!tmdb.partial && (merged.length > 0 || !cached)) {
      await cacheWrite(key, { items: merged, updatedAt: Date.now() } satisfies CatalogSnapshot,
        Math.max(MERGED_CACHE_TTL_MS * 2, 86_400_000));
    }
    return merged;
  })();

  activePoolFetches.set(key, fetchPromise);
  try {
    return await fetchPromise;
  } finally {
    activePoolFetches.delete(key);
  }
}

export class ReleaseCatalogAggregator {
  /** Полный сбор вызывается воркером или после отправки HTTP-ответа. */
  static async refreshUpcoming(lang = 'en', options: CatalogOptions = {}): Promise<void> {
    const { from, toExclusive, days } = resolveCatalogWindow();
    const genreIds = normalizePoolGenreIds(options);
    await fetchMergedPool(lang, options.type ?? 'all', options.sort ?? 'popularity', genreIds,
      from, toExclusive, days);
  }

  static async getUpcoming(lang = 'en', options: CatalogOptions = {}): Promise<UpcomingCatalogResult> {
    const page = options.page && options.page > 0 ? Math.floor(options.page) : 1;
    const pageSize =
      options.pageSize && options.pageSize > 0 ? Math.min(Math.floor(options.pageSize), 100) : 24;
    const type = options.type ?? 'all';
    const sort = options.sort ?? 'popularity';
    const genreIds = normalizePoolGenreIds(options);

    const { from, toExclusive } = resolveCatalogWindow();

    const cached = await cacheRead<CatalogSnapshot>(poolCacheKey(lang,
      { type, sort, genreId: genreIds[0], genreIds }, from, toExclusive));
    if (!cached) {
      // Первый посетитель запрашивает свою страницу, без полного сбора и внешних календарей.
      return getUpcoming(lang, {
        page,
        pageSize,
        type,
        sort,
        genreId: genreIds[0],
        genreIds: genreIds.length > 0 ? genreIds : undefined,
        from,
        toExclusive,
      });
    }
    const merged = cached.items;

    const pageItems = paginateCatalogItems(merged, page, pageSize);
    const pageEnd = page * pageSize;
    const hasNextPage = merged.length > pageEnd;
    const hasPreviousPage = page > 1;
    const totalPages = Math.max(1, Math.ceil(merged.length / pageSize));
    const totalResults = merged.length;

    return {
      items: pageItems,
      page,
      pageSize,
      totalPages,
      totalResults,
      hasNextPage,
      hasPreviousPage,
    };
  }
}

/** Expose window for tests / schedule alignment. */
export function getCatalogRollingWindow(now = new Date()) {
  return resolveCatalogWindow(now);
}

export function getReleasesScheduleWindow(now = new Date()) {
  return getScheduleWindow(now);
}
