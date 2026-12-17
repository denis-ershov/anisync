'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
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
  useReleaseWatchlist,
  useReleaseWatchlistStats,
  useUpdateReleaseWatchlistItem,
} from '@/lib/releases/hooks';
import type { ReleaseCatalogItem, ReleaseWatchlistStatus } from '@/lib/releases/types';
import { watchlistItemToCatalogItem } from '@/lib/releases/utils';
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
  toggleMultiValue,
} from '@/lib/ui/url-query';
import { cn } from '@/lib/utils';

const ALLOWED_WATCHLIST_STATUSES = ['watching', 'plan', 'on_hold', 'dropped', 'watched'] as const;
type TypeFilter = 'all' | 'movie' | 'show';
type SortMode = 'title' | 'releaseDate' | 'popularity' | 'rating';

export function ReleasesWatchlistView() {
  const locale = useLocale();
  const isRu = locale === 'ru';
  const t = useTranslations('Releases');
  const lang = isRu ? 'ru' : 'en';
  const { openDetail } = useReleasesModule();

  const searchParams = useSearchParams();
  const [selectedStatuses, setSelectedStatuses] = useState<ReleaseWatchlistStatus[]>(() =>
    parseMultiParam(searchParams.get('status'), ALLOWED_WATCHLIST_STATUSES),
  );
  const [selectedGenres, setSelectedGenres] = useState<string[]>(() =>
    parseMultiParam(searchParams.get('genre')),
  );
  const serializedStatuses = serializeMultiParam(selectedStatuses);
  const serializedGenres = serializeMultiParam(selectedGenres);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>(() =>
    parseEnumParam(searchParams.get('type'), ['all', 'movie', 'show'] as const, 'all'),
  );
  const [viewMode, setViewMode] = useState<CatalogViewMode>(() =>
    parseEnumParam(searchParams.get('view'), ['frames', 'portraits', 'list'] as const, 'frames'),
  );
  const [sort, setSort] = useState<SortMode>(() =>
    parseEnumParam(
      searchParams.get('sort'),
      ['title', 'releaseDate', 'popularity', 'rating'] as const,
      'releaseDate',
    ),
  );
  const [query, setQuery] = useState(() => searchParams.get('q') ?? '');
  const [page, setPage] = useState(() => parsePositiveIntParam(searchParams.get('page'), 1));
  const [pageSize, setPageSize] = useState<CatalogPageSize>(() =>
    parsePageSizeParam(searchParams.get('size'), DEFAULT_CATALOG_PAGE_SIZE),
  );
  const didMountRef = useRef(false);

  const {
    data: items = [],
    isLoading: watchlistLoading,
    refetch: retryItems,
    error: watchlistError,
  } = useReleaseWatchlist(lang);
  const updateMutation = useUpdateReleaseWatchlistItem();

  const {
    data: stats = { total: 0, watching: 0, plan: 0, watched: 0, movies: 0, shows: 0 },
    isLoading: statsLoading,
    refetch: retryStats,
    error: statsError,
  } = useReleaseWatchlistStats();

  const loading = watchlistLoading || statsLoading;
  const error = watchlistError ?? statsError;
  const errorMessage = error instanceof Error ? error.message : error ? t('errors.loadFailed') : null;

  const genreOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      const raw = (isRu ? item.genreRu : item.genre) || item.genre || item.genreRu || '';
      const seen = new Set<string>();
      for (const part of raw.split(',')) {
        const name = part.trim();
        if (!name || seen.has(name)) continue;
        seen.add(name);
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b, locale))
      .map(([value, count]) => ({ value, label: value, count }));
  }, [items, isRu, locale]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const statusSet = new Set(selectedStatuses);
    const genreSet = new Set(selectedGenres);
    return items
      .filter((item) => {
        const statusOk = statusSet.size === 0 || statusSet.has(item.status);
        const typeOk = typeFilter === 'all' || item.type === typeFilter;
        const queryOk =
          !q ||
          [item.title, item.titleRu, item.genre, item.genreRu]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(q);
        const itemGenres = ((isRu ? item.genreRu : item.genre) || item.genre || item.genreRu || '')
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean);
        const genreOk = genreSet.size === 0 || itemGenres.some((g) => genreSet.has(g));
        return genreOk && statusOk && typeOk && queryOk;
      })
      .sort((a, b) => {
        if (sort === 'title') return ((isRu && a.titleRu) || a.title).localeCompare((isRu && b.titleRu) || b.title, locale);
        if (sort === 'rating') return (b.rating ?? 0) - (a.rating ?? 0);
        if (sort === 'popularity') return (b.popularity ?? 0) - (a.popularity ?? 0);
        const dateA = a.type === 'show' ? a.nextEpisodeDate ?? a.releaseDate : a.releaseDate;
        const dateB = b.type === 'show' ? b.nextEpisodeDate ?? b.releaseDate : b.releaseDate;
        if (!dateA && !dateB) return 0;
        if (!dateA) return 1;
        if (!dateB) return -1;
        return dateA.localeCompare(dateB);
      });
  }, [items, locale, isRu, sort, selectedStatuses, selectedGenres, typeFilter, query]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const pageItems = filteredItems.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    setPage(1);
  }, [serializedStatuses, serializedGenres, typeFilter, sort, pageSize, query]);
  useEffect(() => {
    if (!loading) {
      setPage((value) => Math.min(value, totalPages));
    }
  }, [loading, totalPages]);

  useSyncUrlQuery(
    {
      q: query.trim(),
      status: serializedStatuses,
      type: typeFilter,
      genre: serializedGenres,
      sort,
      page,
      size: pageSize,
      view: viewMode,
    },
    {
      q: '',
      status: '',
      type: 'all',
      genre: '',
      sort: 'releaseDate',
      page: 1,
      size: DEFAULT_CATALOG_PAGE_SIZE,
      view: 'frames',
    },
  );

  const handleStatusChange = async (
    catalogItem: ReleaseCatalogItem,
    status: ReleaseWatchlistStatus,
  ) => {
    const watchlistItem = items.find(
      (entry) => entry.tmdbId === catalogItem.tmdbId && entry.type === catalogItem.type,
    );
    if (!watchlistItem || watchlistItem.status === status) return;
    updateMutation.mutate({ id: watchlistItem.id, status });
  };

  const handlePageSizeChange = (nextSize: CatalogPageSize) => {
    setPageSize(nextSize);
    setPage(1);
  };

  const statusChips: Array<[ReleaseWatchlistStatus, string, number]> = [
    ['watching', t('status.watching'), stats.watching],
    ['plan', t('status.plan'), stats.plan],
    ['on_hold', t('status.on_hold'), stats.on_hold ?? 0],
    ['dropped', t('status.dropped'), stats.dropped ?? 0],
    ['watched', t('status.watched'), stats.watched],
  ];

  return (
    <div className="mx-auto w-[min(1280px,93%)] space-y-3 pb-10 sm:space-y-5">
      <PageHeading
        title={isRu ? 'Мой список' : 'My list'}
        actions={
          <ViewModeSwitch
            value={viewMode}
            modes={['frames', 'portraits', 'list']}
            onChange={setViewMode}
            labels={{
              focus: isRu ? 'В фокусе' : 'Focus',
              list: isRu ? 'Список' : 'List',
              frames: isRu ? 'Кадры' : 'Frames',
              portraits: isRu ? 'Постеры' : 'Posters',
            }}
          />
        }
      />

      {/* Тулбар как в демо: поиск + тип + сортировка */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[200px] flex-1 sm:max-w-[360px]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isRu ? 'Поиск по названию…' : 'Search by title…'}
            className="min-h-11 bg-card pl-9"
          />
        </div>

        <Select value={typeFilter} onValueChange={(value) => setTypeFilter(value as TypeFilter)}>
          <SelectTrigger className="min-h-11 w-full bg-card sm:w-44">
            <SelectValue placeholder={t('filters.type')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('filters.allTypes')}</SelectItem>
            <SelectItem value="movie">{t('type.movie')}</SelectItem>
            <SelectItem value="show">{t('type.show')}</SelectItem>
          </SelectContent>
        </Select>

        <MultiSelectFilter
          options={genreOptions}
          selected={selectedGenres}
          onChange={setSelectedGenres}
          placeholder={t('filters.allGenres')}
          label={t('filters.genre')}
          className="w-full sm:w-52"
        />
        <Select value={sort} onValueChange={(value) => setSort(value as SortMode)}>
          <SelectTrigger className="min-h-11 w-full bg-card sm:w-48">
            <SelectValue placeholder={t('filters.sort')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="releaseDate">{t('filters.sortReleaseDate')}</SelectItem>
            <SelectItem value="popularity">{t('filters.sortPopularity')}</SelectItem>
            <SelectItem value="title">{t('filters.sortTitle')}</SelectItem>
          <SelectItem value="rating">{t('filters.sortRating')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Чипы статусов со счётчиками (поддерживается мультивыбор) */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-pressed={selectedStatuses.length === 0}
          onClick={() => setSelectedStatuses([])}
          className={cn(
            'min-h-11 rounded-[var(--radius-control)] px-3.5 text-xs font-bold transition-colors sm:text-sm',
            selectedStatuses.length === 0
              ? 'bg-accent text-[var(--iris)]'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          {t('filters.allStatuses')} · {stats.total}
        </button>
        {statusChips.map(([key, label, count]) => {
          const active = selectedStatuses.includes(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => setSelectedStatuses((prev) => toggleMultiValue(prev, key))}
              className={cn(
                'min-h-11 rounded-[var(--radius-control)] px-3.5 text-xs font-bold transition-colors sm:text-sm',
                active
                  ? 'bg-accent text-[var(--iris)]'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {label} · {count}
            </button>
          );
        })}
      </div>

      {loading ? (
        <StateBlock variant={viewMode === 'list' ? 'loading-rows' : 'loading-deck'} skeletonCount={8} />
      ) : errorMessage ? (
        <StateBlock variant="error" title={errorMessage} actionLabel={isRu ? 'Повторить' : 'Retry'} onAction={() => { void retryItems(); void retryStats(); }} />
      ) : filteredItems.length === 0 ? (
        <StateBlock variant="empty" title={t('emptyWatchlist')} />
      ) : viewMode === 'list' ? (
        <div className="space-y-2.5">
          {pageItems.map((item) => (
            <ReleaseContentCard
              key={item.id}
              item={watchlistItemToCatalogItem(item)}
              watchlistStatus={item.status}
              onStatusChange={handleStatusChange}
              onOpen={openDetail}
              layout="list"
            />
          ))}
        </div>
      ) : (
        <div
          className={cn(
            'grid gap-2 sm:gap-4',
            viewMode === 'portraits'
              ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
              : 'grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4',
          )}
        >
          {pageItems.map((item) => (
            <ReleaseContentCard
              key={item.id}
              item={watchlistItemToCatalogItem(item)}
              watchlistStatus={item.status}
              onStatusChange={handleStatusChange}
              onOpen={openDetail}
              layout={viewMode === 'portraits' ? 'portraits' : 'frames'}
            />
          ))}
        </div>
      )}

      <CatalogPaginationBar
        page={page}
        pageSize={pageSize}
        hasPreviousPage={page > 1}
        hasNextPage={page < totalPages}
        totalPages={totalPages}
        onPageChange={setPage}
        onPageSizeChange={handlePageSizeChange}
        hidden={filteredItems.length === 0}
      />
    </div>
  );
}
