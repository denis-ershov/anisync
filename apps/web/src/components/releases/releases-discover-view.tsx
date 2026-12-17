'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { ReleaseContentCard } from '@/components/releases/release-content-card';
import { useReleasesModule } from '@/components/releases/releases-module-context';
import {
  MultiSelectFilter,
  PageHeading,
  StateBlock,
  ViewModeSwitch,
  type CatalogViewMode,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { CatalogPaginationBar } from '@/components/ui/catalog-pagination-bar';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import {
  useAddToReleaseWatchlist,
  useReleaseGenres,
  useReleaseSearch,
  useReleaseUpcomingCatalog,
  useReleaseWatchlist,
} from '@/lib/releases/hooks';
import type { ReleaseCatalogItem, ReleaseWatchlistItem } from '@/lib/releases/types';
import {
  DEFAULT_CATALOG_PAGE_SIZE,
  type CatalogPageSize,
} from '@/lib/ui/catalog-pagination';
import { useSyncUrlQuery } from '@/hooks/use-url-query-sync';
import {
  parseEnumParam,
  parseMultiParam,
  parsePageSizeParam,
  parsePositiveIntParam,
  serializeMultiParam,
} from '@/lib/ui/url-query';
import { cn } from '@/lib/utils';

type CatalogType = 'all' | 'movie' | 'show';
type CatalogSort = 'popularity' | 'releaseDate' | 'rating' | 'title';

function CatalogFilters({
  type,
  sort,
  genreIds,
  genres,
  onTypeChange,
  onSortChange,
  onGenresChange,
  layout,
}: {
  type: CatalogType;
  sort: CatalogSort;
  genreIds: string[];
  genres: Array<{ id: number; name: string }>;
  onTypeChange: (value: CatalogType) => void;
  onSortChange: (value: CatalogSort) => void;
  onGenresChange: (value: string[]) => void;
  layout: 'inline' | 'stacked';
}) {
  const t = useTranslations('Releases');
  const selectClass = layout === 'inline' ? 'w-full md:w-36' : 'w-full';
  const sortClass = layout === 'inline' ? 'w-full md:w-40' : 'w-full';
  const genreClass = layout === 'inline' ? 'w-full md:w-52' : 'w-full';

  const genreOptions = useMemo(
    () => genres.map((genre) => ({ value: String(genre.id), label: genre.name })),
    [genres],
  );

  return (
    <>
      <Select value={type} onValueChange={(value) => onTypeChange(value as CatalogType)}>
        <SelectTrigger className={selectClass}>
          <SelectValue placeholder={t('filters.type')} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t('filters.allTypes')}</SelectItem>
          <SelectItem value="movie">{t('type.movie')}</SelectItem>
          <SelectItem value="show">{t('type.show')}</SelectItem>
        </SelectContent>
      </Select>
      <Select value={sort} onValueChange={(value) => onSortChange(value as CatalogSort)}>
        <SelectTrigger className={sortClass}>
          <SelectValue placeholder={t('filters.sort')} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="popularity">{t('filters.sortPopularity')}</SelectItem>
          <SelectItem value="releaseDate">{t('filters.sortReleaseDate')}</SelectItem>
          <SelectItem value="title">{t('filters.sortTitle')}</SelectItem>
          <SelectItem value="rating">{t('filters.sortRating')}</SelectItem>
        </SelectContent>
      </Select>
      <MultiSelectFilter
        options={genreOptions}
        selected={genreIds}
        onChange={onGenresChange}
        placeholder={t('filters.allGenres')}
        label={t('filters.genre')}
        className={genreClass}
      />
    </>
  );
}

export function ReleasesDiscoverView() {
  const locale = useLocale();
  const t = useTranslations('Releases');
  const lang = locale === 'ru' ? 'ru' : 'en';
  const { openDetail } = useReleasesModule();

  const params = useSearchParams();
  const initialQuery = params.get('q') ?? '';
  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery.trim());
  const opened = useRef<string | null>(null);
  const prevUrlQueryRef = useRef(initialQuery);
  useEffect(() => {
    if (prevUrlQueryRef.current !== initialQuery) {
      prevUrlQueryRef.current = initialQuery;
      setQuery(initialQuery);
      setDebouncedQuery(initialQuery.trim());
      opened.current = null;
    }
  }, [initialQuery]);
  const [type, setType] = useState<CatalogType>(() =>
    parseEnumParam(params.get('type'), ['all', 'movie', 'show'] as const, 'all'),
  );
  const [sort, setSort] = useState<CatalogSort>(() =>
    parseEnumParam(
      params.get('sort'),
      ['popularity', 'releaseDate', 'rating', 'title'] as const,
      'popularity',
    ),
  );
  const [genreIds, setGenreIds] = useState<string[]>(() => parseMultiParam(params.get('genre')));
  const serializedGenreIds = serializeMultiParam(genreIds);
  const [page, setPage] = useState(() => parsePositiveIntParam(params.get('page'), 1));
  const [pageSize, setPageSize] = useState<CatalogPageSize>(() =>
    parsePageSizeParam(params.get('size'), DEFAULT_CATALOG_PAGE_SIZE),
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewMode, setViewMode] = useState<CatalogViewMode>(() =>
    parseEnumParam(params.get('view'), ['frames', 'portraits', 'list'] as const, 'frames'),
  );

  const filtersMountedRef = useRef(false);
  const queryMountedRef = useRef(false);

  useEffect(() => {
    if (!queryMountedRef.current) {
      queryMountedRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!filtersMountedRef.current) {
      filtersMountedRef.current = true;
      return;
    }
    setPage(1);
  }, [type, sort, serializedGenreIds, pageSize, lang]);

  useSyncUrlQuery(
    {
      q: debouncedQuery,
      type,
      sort,
      genre: serializedGenreIds,
      page,
      size: pageSize,
      view: viewMode,
    },
    {
      q: '',
      type: 'all',
      sort: 'popularity',
      genre: '',
      page: 1,
      size: DEFAULT_CATALOG_PAGE_SIZE,
      view: 'frames',
    },
  );

  const catalogParams = useMemo(() => {
    const parsedGenreIds = genreIds
      .map((id) => Number(id))
      .filter((id) => Number.isFinite(id) && id > 0);
    return {
      page,
      pageSize,
      type,
      sort,
      genreIds: parsedGenreIds,
    };
  }, [genreIds, page, pageSize, sort, type]);

  const activeFilterCount = (type !== 'all' ? 1 : 0) + genreIds.length;

  const isSearchMode = debouncedQuery.length > 0;

  const { data: genres = [] } = useReleaseGenres(lang);
  const { data: watchlist = [] } = useReleaseWatchlist(lang);
  const {
    data: searchData,
    isLoading: searchLoading,
    error: searchError,
    refetch: refetchSearch,
    isFetching: searchFetching,
    hasNextPage: searchHasNextPage,
    fetchNextPage: fetchNextSearchPage,
    isFetchingNextPage: searchFetchingNextPage,
  } = useReleaseSearch(lang, debouncedQuery);
  const {
    data: catalog,
    isLoading: catalogLoading,
    error: catalogError,
    refetch: refetchCatalog,
    isFetching: catalogFetching,
  } = useReleaseUpcomingCatalog(lang, catalogParams, !isSearchMode);

  const addMutation = useAddToReleaseWatchlist();

  const loading = isSearchMode ? searchLoading : catalogLoading;
  const fetchError = isSearchMode ? searchError : catalogError;
  const errorMessage =
    actionError ??
    (fetchError ? t('errors.loadFailed') : null);

  const searchItems = useMemo(() => {
    const pages = searchData?.pages ?? [];
    const seen = new Set<string>();
    const merged: ReleaseCatalogItem[] = [];
    for (const p of pages) {
      for (const item of p.items) {
        const key = `${item.tmdbId}:${item.type}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      }
    }
    return merged;
  }, [searchData]);

  const items = isSearchMode ? searchItems : (catalog?.items ?? []);
  const hasNextPage = isSearchMode ? Boolean(searchHasNextPage) : (catalog?.hasNextPage ?? false);
  const hasPreviousPage = isSearchMode ? false : (catalog?.hasPreviousPage ?? false);
  const totalPages = isSearchMode ? undefined : catalog?.totalPages;

  useEffect(() => {
    const target = params.get('selected');
    if (!target || opened.current === target || debouncedQuery !== initialQuery.trim()) return;
    const match = searchItems.find(item => `${item.type}:${item.tmdbId}` === target);
    if (match) {
      opened.current = target;
      openDetail(match);
    }
  }, [params, searchItems, openDetail, initialQuery, debouncedQuery]);

  const watchlistMap = useMemo(() => {
    const map = new Map<string, ReleaseWatchlistItem>();
    for (const item of watchlist) {
      map.set(`${item.tmdbId}:${item.type}`, item);
    }
    return map;
  }, [watchlist]);

  const handleStatusClick = async (item: ReleaseCatalogItem) => {
    const key = `${item.tmdbId}:${item.type}`;
    const existing = watchlistMap.get(key);
    if (existing) {
      openDetail(item);
      return;
    }
    setActionError(null);
    try {
        await addMutation.mutateAsync({
          tmdbId: item.tmdbId,
          type: item.type,
          status: 'plan',
          title: item.title,
          titleRu: item.titleRu,
          rating: item.rating,
          popularity: item.popularity,
          posterPath: item.posterPath,
          genre: item.genre,
          genreRu: item.genreRu,
          year: item.year,
          releaseDate: item.releaseDate,
          nextEpisodeSeason: item.nextEpisode?.season ?? null,
          nextEpisodeNumber: item.nextEpisode?.episode ?? null,
          nextEpisodeDate: item.nextEpisode?.airDate ?? null,
        });
    } catch (actionErr) {
      setActionError(actionErr instanceof Error ? actionErr.message : t('errors.watchlistFailed'));
    }
  };

  const handlePageSizeChange = (nextSize: CatalogPageSize) => {
    setPageSize(nextSize);
    setPage(1);
  };

  const handleClearSearch = () => {
    setQuery('');
    setDebouncedQuery('');
    setPage(1);
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setDebouncedQuery(query.trim());
    setPage(1);
  };

  return (
    <div className="mx-auto w-[min(1280px,93%)] space-y-3 pb-10 sm:space-y-5">
      <PageHeading
        title={locale === 'ru' ? 'Каталог релизов' : 'Release catalog'}
        actions={
          <ViewModeSwitch
            value={viewMode}
            modes={['frames', 'portraits', 'list']}
            onChange={setViewMode}
            labels={{
              focus: locale === 'ru' ? 'В фокусе' : 'Focus',
              list: locale === 'ru' ? 'Список' : 'List',
              frames: locale === 'ru' ? 'Кадры' : 'Frames',
              portraits: locale === 'ru' ? 'Постеры' : 'Posters',
            }}
          />
        }
      />

      <div className="space-y-3">
        <div
          className={cn(
            'flex items-center gap-2',
            !isSearchMode && 'md:grid md:grid-cols-[1fr_auto_auto_auto] md:gap-3'
          )}
        >
          <form onSubmit={handleSearchSubmit} className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('searchPlaceholder')}
              className="min-h-11 pl-9 pr-10"
              aria-label={t('searchPlaceholder')}
            />
            {query.length > 0 ? (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label={t('clearSearch')}
                className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
          </form>

          {!isSearchMode ? (
            <>
              <div className="md:hidden">
                <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
                  <SheetTrigger asChild>
                    <Button type="button" variant="outline" className="relative min-h-11 shrink-0 gap-1.5" aria-label={t('filters.open')}>
                      <SlidersHorizontal className="h-4 w-4" />
                      {activeFilterCount > 0 ? (
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--iris)] px-1 text-[11px] font-extrabold text-[var(--iris-ink)]">
                          {activeFilterCount}
                        </span>
                      ) : null}
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="bottom" className="rounded-t-2xl pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
                    <SheetHeader className="text-left">
                      <SheetTitle>{t('filters.title')}</SheetTitle>
                      <SheetDescription>{t('filters.description')}</SheetDescription>
                    </SheetHeader>
                    <div className="mt-4 space-y-3">
                      <CatalogFilters
                        layout="stacked"
                        type={type}
                        sort={sort}
                        genreIds={genreIds}
                        genres={genres}
                        onTypeChange={setType}
                        onSortChange={setSort}
                        onGenresChange={setGenreIds}
                      />
                      <div className="flex gap-2">
                        {activeFilterCount > 0 ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-11 flex-1"
                            onClick={() => {
                              setType('all');
                              setGenreIds([]);
                            }}
                          >
                            {locale === 'ru' ? 'Сбросить' : 'Reset'}
                          </Button>
                        ) : null}
                        <Button type="button" className="min-h-11 flex-1" onClick={() => setFiltersOpen(false)}>
                          {t('filters.apply')}
                        </Button>
                      </div>
                    </div>
                  </SheetContent>
                </Sheet>
              </div>
              <div className="hidden md:contents">
                <CatalogFilters
                  layout="inline"
                  type={type}
                  sort={sort}
                  genreIds={genreIds}
                  genres={genres}
                  onTypeChange={setType}
                  onSortChange={setSort}
                  onGenresChange={setGenreIds}
                />
              </div>
            </>
          ) : null}
        </div>
      </div>

      {isSearchMode ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            {t('searchModeHint', { query: debouncedQuery })}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={handleClearSearch}
          >
            {t('clearSearch')}
          </Button>
        </div>
      ) : null}

      {errorMessage ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/30 p-4">
          <p className="min-w-0 flex-1 text-sm text-destructive">{errorMessage}</p>
          {isSearchMode && searchError ? (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={searchFetching}
              onClick={() => void refetchSearch()}
            >
              {t('retry')}
            </Button>
          ) : catalogError && !isSearchMode ? (
            <Button type="button" variant="outline" className="min-h-11" disabled={catalogFetching}
              onClick={() => void refetchCatalog()}>
              {t('retry')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {!isSearchMode && catalog?.partial ? (
        <p role="status" className="text-sm text-muted-foreground">{t('partialCatalog')}</p>
      ) : null}

      {loading ? (
        <StateBlock variant={viewMode === 'list' ? 'loading-rows' : 'loading-deck'} skeletonCount={8} />
      ) : items.length === 0 && !fetchError ? (
        <StateBlock variant="empty" title={t('emptyCatalog')} />
      ) : items.length > 0 ? (
        <div
          className={
            viewMode === 'list'
              ? 'space-y-2.5'
              : cn(
                  'grid gap-2 sm:gap-4',
                  viewMode === 'portraits'
                    ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
                    : 'grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4',
                )
          }
        >
          {items.map((item) => {
            const watchlistItem = watchlistMap.get(`${item.tmdbId}:${item.type}`);
            return (
              <ReleaseContentCard
                key={`${item.tmdbId}-${item.type}`}
                item={item}
                watchlistStatus={watchlistItem?.status ?? null}
                onStatusClick={handleStatusClick}
                onOpen={openDetail}
                layout={viewMode === 'list' ? 'list' : viewMode === 'portraits' ? 'portraits' : 'frames'}
              />
            );
          })}
        </div>
      ) : null}

      {isSearchMode ? (
        searchHasNextPage ? (
          <div className="flex justify-center pt-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 px-6"
              disabled={searchFetchingNextPage}
              onClick={() => void fetchNextSearchPage()}
            >
              {searchFetchingNextPage ? t('loadingMore') : t('loadMore')}
            </Button>
          </div>
        ) : null
      ) : (
        <CatalogPaginationBar
          page={page}
          pageSize={pageSize}
          hasPreviousPage={hasPreviousPage}
          hasNextPage={hasNextPage}
          totalPages={totalPages}
          onPageChange={setPage}
          onPageSizeChange={handlePageSizeChange}
        />
      )}
    </div>
  );
}
