import type { CatalogOptions, CatalogSort, CatalogTypeFilter } from '@/lib/integrations/tmdb/client';

export function buildUpcomingCacheKey(
  lang: string,
  options: Required<Pick<CatalogOptions, 'page' | 'pageSize' | 'type' | 'sort'>> & {
    genreId?: number | null;
    genreIds?: number[];
    from?: string;
    toExclusive?: string;
  },
) {
  const normalizedIds =
    options.genreIds && options.genreIds.length > 0
      ? Array.from(new Set(options.genreIds.filter((id) => Number.isFinite(id) && id > 0))).sort(
          (a, b) => a - b,
        )
      : [];
  const genre = normalizedIds.length > 0 ? normalizedIds.join(',') : (options.genreId ?? 0);
  const window = options.from && options.toExclusive ? `${options.from}:${options.toExclusive}` : 'default';
  return `tmdb:upcoming:v3:${lang}:${options.type}:${options.sort}:${genre}:${options.page}:${options.pageSize}:${window}`;
}

export function buildDetailCacheKey(tmdbId: number, tmdbLang: string) {
  return `tmdb:detail:${tmdbId}:${tmdbLang}`;
}

export function buildMovieReleaseDateCacheKey(movieId: number, from: string, toExclusive: string) {
  return `tmdb:movie-release:v3:${movieId}:${from}:${toExclusive}`;
}

export function buildShowScheduleCacheKey(tmdbId: number, lang: string) {
  return `tmdb:schedule:${tmdbId}:${lang}`;
}

export const UPCOMING_PRECOMPUTE_COMBOS: Array<{
  lang: 'en' | 'ru';
  type: CatalogTypeFilter;
  sort: CatalogSort;
}> = [
  { lang: 'en', type: 'all', sort: 'popularity' },
  { lang: 'en', type: 'all', sort: 'releaseDate' },
  { lang: 'en', type: 'movie', sort: 'popularity' },
  { lang: 'en', type: 'show', sort: 'popularity' },
  { lang: 'ru', type: 'all', sort: 'popularity' },
  { lang: 'ru', type: 'all', sort: 'releaseDate' },
  { lang: 'ru', type: 'movie', sort: 'popularity' },
  { lang: 'ru', type: 'show', sort: 'popularity' },
];
