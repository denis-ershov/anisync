'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Loader2, Plus, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import {
  MultiSelectFilter,
  PageHeading,
  StateBlock,
  ViewModeSwitch,
  type CatalogViewMode,
} from '@/components/shared';
import { TorrentAddForm } from '@/components/torrents/torrent-add-form';
import { TorrentMetadataRefreshSettings } from '@/components/torrents/torrent-metadata-refresh-settings';
import { TorrentWatchlistCard } from '@/components/torrents/torrent-watchlist-card';
import { TorrentWatchlistDetailModal } from '@/components/torrents/torrent-watchlist-detail-modal';
import { TorrentsHealthBanner } from '@/components/torrents/torrents-health-banner';
import { Button } from '@/components/ui/button';
import { CatalogPaginationBar } from '@/components/ui/catalog-pagination-bar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { useRefreshAllTorrentWatchlist, useTorrentWatchlist } from '@/lib/torrents/hooks';
import { formatPreferredAudio } from '@/lib/torrents/audio-label';
import { torrentMetadataRefreshFields } from '@/lib/types';
import {
  DEFAULT_CATALOG_PAGE_SIZE,
  type CatalogPageSize,
} from '@/lib/ui/catalog-pagination';
import { useSyncUrlQuery, useUrlDetail } from '@/hooks/use-url-query-sync';
import {
  parseEnumParam,
  parseMultiParam,
  parsePageSizeParam,
  parsePositiveIntParam,
  serializeMultiParam,
} from '@/lib/ui/url-query';
import { cn } from '@/lib/utils';

export function TorrentsWatchlistView() {
  const t = useTranslations('Torrents');
  const locale = useLocale();
  const { user } = useAuth();
  const { toast } = useToast();

  const searchParams = useSearchParams();
  const [page, setPage] = useState(() => parsePositiveIntParam(searchParams.get('page'), 1));
  const [pageSize, setPageSize] = useState<CatalogPageSize>(() =>
    parsePageSizeParam(searchParams.get('size'), DEFAULT_CATALOG_PAGE_SIZE),
  );
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused'>(() =>
    parseEnumParam(searchParams.get('status'), ['all', 'active', 'paused'] as const, 'all'),
  );
  const [selectedTypes, setSelectedTypes] = useState<Array<'movie' | 'show'>>(() =>
    parseMultiParam(searchParams.get('type'), ['movie', 'show'] as const),
  );
  const [selectedQualities, setSelectedQualities] = useState<string[]>(() =>
    parseMultiParam(searchParams.get('quality')),
  );
  const [selectedAudios, setSelectedAudios] = useState<string[]>(() =>
    parseMultiParam(searchParams.get('audio')),
  );
  const [selectedGenres, setSelectedGenres] = useState<string[]>(() =>
    parseMultiParam(searchParams.get('genre')),
  );
  const [viewMode, setViewMode] = useState<CatalogViewMode>(() =>
    parseEnumParam(searchParams.get('view'), ['frames', 'portraits', 'list'] as const, 'frames'),
  );
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') ?? '');
  const [panel, selectPanel, clearInvalidPanel] = useUrlDetail('panel');
  const [selectedTorrentId, selectTorrent, clearInvalidTorrent] = useUrlDetail('torrent');
  const addOpen = panel === 'add';
  const fieldsOpen = panel === 'fields';
  const setAddOpen = (open: boolean) => selectPanel(open ? 'add' : null);
  const setFieldsOpen = (open: boolean) => selectPanel(open ? 'fields' : null);
  const didMountRef = useRef(false);

  useEffect(() => {
    if (panel && panel !== 'add' && panel !== 'fields') {
      clearInvalidPanel();
    }
  }, [panel, clearInvalidPanel]);

  const serializedTypes = serializeMultiParam(selectedTypes);
  const serializedQualities = serializeMultiParam(selectedQualities);
  const serializedAudios = serializeMultiParam(selectedAudios);
  const serializedGenres = serializeMultiParam(selectedGenres);

  const { data: items = [], isLoading, error, refetch } = useTorrentWatchlist();
  const refreshAllMutation = useRefreshAllTorrentWatchlist();
  const errorMessage =
    error instanceof Error ? error.message : error ? t('errors.loadFailed') : null;

  const activeTorrentItem = useMemo(
    () =>
      selectedTorrentId
        ? items.find((entry) => String(entry.id) === selectedTorrentId) ?? null
        : null,
    [items, selectedTorrentId],
  );

  useEffect(() => {
    if (!isLoading && !error && selectedTorrentId && !activeTorrentItem) {
      clearInvalidTorrent();
    }
  }, [isLoading, error, selectedTorrentId, activeTorrentItem, clearInvalidTorrent]);

  const selectedRefreshFields =
    user?.settings?.torrentMetadataRefreshFields ?? [...torrentMetadataRefreshFields];

  const counts = useMemo(() => {
    let active = 0;
    let paused = 0;
    for (const item of items) {
      if (item.enabled) active += 1;
      else paused += 1;
    }
    return { all: items.length, active, paused };
  }, [items]);

  const filterOptions = useMemo(() => {
    const typeCounts = new Map<'movie' | 'show', number>();
    const qualityCounts = new Map<string, number>();
    const audioCounts = new Map<string, number>();
    const genreCounts = new Map<string, number>();

    for (const item of items) {
      const kind: 'movie' | 'show' = item.type === 'movie' ? 'movie' : 'show';
      typeCounts.set(kind, (typeCounts.get(kind) ?? 0) + 1);

      const qVal = (item.preferredQuality || '1080p').trim();
      qualityCounts.set(qVal, (qualityCounts.get(qVal) ?? 0) + 1);

      const aVal = (item.preferredAudio || 'any').trim().toLowerCase();
      audioCounts.set(aVal, (audioCounts.get(aVal) ?? 0) + 1);

      if (item.genre) {
        const seen = new Set<string>();
        for (const part of item.genre.split(',')) {
          const g = part.trim();
          if (!g || seen.has(g)) continue;
          seen.add(g);
          genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
        }
      }
    }

    const types = (['movie', 'show'] as const)
      .filter((k) => (typeCounts.get(k) ?? 0) > 0)
      .map((k) => ({
        value: k,
        label:
          k === 'movie'
            ? locale === 'ru'
              ? 'Фильмы'
              : 'Movies'
            : locale === 'ru'
              ? 'Сериалы'
              : 'TV Shows',
        count: typeCounts.get(k) ?? 0,
      }));

    const qualities = Array.from(qualityCounts.entries())
      .sort(([a], [b]) => a.localeCompare(b, locale))
      .map(([value, count]) => ({ value, label: value, count }));

    const audioLabel = (val: string) =>
      formatPreferredAudio(val, locale) ||
      (val === 'any' ? (locale === 'ru' ? 'Любая' : 'Any') : val);

    const audios = Array.from(audioCounts.entries())
      .sort(([a], [b]) => audioLabel(a).localeCompare(audioLabel(b), locale))
      .map(([value, count]) => ({
        value,
        label: audioLabel(value),
        count,
      }));

    const genres = Array.from(genreCounts.entries())
      .sort(([a], [b]) => a.localeCompare(b, locale))
      .map(([value, count]) => ({ value, label: value, count }));

    return { types, qualities, audios, genres };
  }, [items, locale]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const typeSet = new Set(selectedTypes);
    const qualitySet = new Set(selectedQualities);
    const audioSet = new Set(selectedAudios);
    const genreSet = new Set(selectedGenres);

    return items.filter((item) => {
      if (statusFilter === 'active' && !item.enabled) return false;
      if (statusFilter === 'paused' && item.enabled) return false;

      if (typeSet.size > 0) {
        const kind: 'movie' | 'show' = item.type === 'movie' ? 'movie' : 'show';
        if (!typeSet.has(kind)) return false;
      }

      if (qualitySet.size > 0) {
        const qVal = (item.preferredQuality || '1080p').trim();
        if (!qualitySet.has(qVal)) return false;
      }

      if (audioSet.size > 0) {
        const aVal = (item.preferredAudio || 'any').trim().toLowerCase();
        if (!audioSet.has(aVal)) return false;
      }

      if (genreSet.size > 0) {
        const itemGenres = (item.genre || '')
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean);
        if (!itemGenres.some((g) => genreSet.has(g))) return false;
      }

      if (q) {
        const hay = [item.title, item.originalTitle, item.imdbId, item.genre]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    items,
    searchQuery,
    statusFilter,
    selectedTypes,
    selectedQualities,
    selectedAudios,
    selectedGenres,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const pageItems = useMemo(
    () => filteredItems.slice((page - 1) * pageSize, page * pageSize),
    [filteredItems, page, pageSize],
  );

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    setPage(1);
  }, [
    pageSize,
    statusFilter,
    serializedTypes,
    serializedQualities,
    serializedAudios,
    serializedGenres,
    searchQuery,
  ]);
  useEffect(() => {
    if (!isLoading) {
      setPage((value) => Math.min(value, totalPages));
    }
  }, [isLoading, totalPages]);

  useSyncUrlQuery(
    {
      q: searchQuery.trim(),
      status: statusFilter,
      type: serializedTypes,
      quality: serializedQualities,
      audio: serializedAudios,
      genre: serializedGenres,
      page,
      size: pageSize,
      view: viewMode,
    },
    {
      q: '',
      status: 'all',
      type: '',
      quality: '',
      audio: '',
      genre: '',
      page: 1,
      size: DEFAULT_CATALOG_PAGE_SIZE,
      view: 'frames',
    },
  );

  const hasExtraFilters =
    selectedTypes.length > 0 ||
    selectedQualities.length > 0 ||
    selectedAudios.length > 0 ||
    selectedGenres.length > 0;

  const handlePageSizeChange = (nextSize: CatalogPageSize) => {
    setPageSize(nextSize);
    setPage(1);
  };

  const handleRefreshAll = async () => {
    if (selectedRefreshFields.length === 0) {
      toast({ title: t('metadataFields.noneSelectedWarning'), variant: 'destructive' });
      return;
    }
    try {
      await refreshAllMutation.mutateAsync(selectedRefreshFields);
      toast({
        title: locale === 'ru' ? 'Метаданные обновлены' : 'Metadata refreshed',
      });
    } catch {
      toast({ title: t('errors.actionFailed'), variant: 'destructive' });
    }
  };

  return (
    <div className="mx-auto w-[min(1280px,93%)] space-y-3 pb-10 sm:space-y-5">
      <PageHeading
        title={t('title')}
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

      <TorrentsHealthBanner />

      {/* Тулбар как в демо: поиск + По IMDb ID + Обновить все + Автообновление */}
      <div className="compact-tools flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[200px] flex-1 sm:max-w-[360px]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              locale === 'ru' ? 'Поиск по отслеживаемым…' : 'Search tracked items…'
            }
            className="min-h-11 bg-card pl-9"
          />
        </div>

        <Button
          type="button"
          className="min-h-11 gap-1.5 font-bold"
          onClick={() => setAddOpen(true)}
        >
          <Plus className="h-4 w-4" aria-hidden />
          <span>{locale === 'ru' ? 'По IMDb ID' : 'By IMDb ID'}</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          className="min-h-11 gap-1.5 font-bold"
          disabled={refreshAllMutation.isPending || items.length === 0}
          onClick={handleRefreshAll}
        >
          {refreshAllMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden />
          )}
          <span>{locale === 'ru' ? 'Обновить все' : 'Refresh all'}</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          className="min-h-11 gap-1.5 font-bold"
          onClick={() => setFieldsOpen(true)}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
          <span>{locale === 'ru' ? 'Автообновление' : 'Auto-refresh'}</span>
        </Button>
      </div>

      {/* Чипы фильтров статусов + гибкие мультифильтры */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', locale === 'ru' ? 'Все' : 'All', counts.all],
              ['active', locale === 'ru' ? 'Активные' : 'Active', counts.active],
              ['paused', locale === 'ru' ? 'На паузе' : 'Paused', counts.paused],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              aria-pressed={statusFilter === key}
              onClick={() => setStatusFilter(key)}
              className={cn(
                'min-h-10 rounded-[var(--radius-control)] px-3.5 text-xs font-bold transition-colors sm:text-sm',
                statusFilter === key
                  ? 'bg-accent text-[var(--iris)]'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {label} · {count}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {filterOptions.types.length > 1 ? (
            <MultiSelectFilter
              options={filterOptions.types}
              selected={selectedTypes}
              onChange={(next) => setSelectedTypes(next as Array<'movie' | 'show'>)}
              placeholder={locale === 'ru' ? 'Все типы' : 'All types'}
              label={locale === 'ru' ? 'Тип' : 'Type'}
              className="w-full sm:w-40"
            />
          ) : null}
          {filterOptions.qualities.length > 1 ? (
            <MultiSelectFilter
              options={filterOptions.qualities}
              selected={selectedQualities}
              onChange={setSelectedQualities}
              placeholder={locale === 'ru' ? 'Качество' : 'Quality'}
              label={locale === 'ru' ? 'Качество' : 'Quality'}
              className="w-full sm:w-40"
            />
          ) : null}
          {filterOptions.audios.length > 1 ? (
            <MultiSelectFilter
              options={filterOptions.audios}
              selected={selectedAudios}
              onChange={setSelectedAudios}
              placeholder={locale === 'ru' ? 'Озвучка' : 'Audio'}
              label={locale === 'ru' ? 'Озвучка' : 'Audio'}
              className="w-full sm:w-44"
            />
          ) : null}
          {filterOptions.genres.length > 0 ? (
            <MultiSelectFilter
              options={filterOptions.genres}
              selected={selectedGenres}
              onChange={setSelectedGenres}
              placeholder={locale === 'ru' ? 'Все жанры' : 'All genres'}
              label={locale === 'ru' ? 'Жанры' : 'Genres'}
              className="w-full sm:w-48"
            />
          ) : null}
          {hasExtraFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-10 px-2.5 text-xs font-bold text-muted-foreground hover:text-foreground"
              onClick={() => {
                setSelectedTypes([]);
                setSelectedQualities([]);
                setSelectedAudios([]);
                setSelectedGenres([]);
              }}
            >
              {locale === 'ru' ? 'Сбросить' : 'Reset'}
            </Button>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <StateBlock variant={viewMode === 'list' ? 'loading-rows' : 'loading-deck'} skeletonCount={8} />
      ) : errorMessage ? (
        <StateBlock variant="error" title={errorMessage} actionLabel={locale === 'ru' ? 'Повторить' : 'Retry'} onAction={() => void refetch()} />
      ) : filteredItems.length === 0 ? (
        <StateBlock variant="empty" title={t('empty.title')} description={t('empty.description')} />
      ) : (
        <div className="space-y-4">
          {viewMode === 'list' ? (
            <div className="rounded-[var(--radius-panel)] border border-border bg-card px-4 sm:px-5">
              {pageItems.map((item) => (
                <TorrentWatchlistCard
                  key={item.id}
                  item={item}
                  mode="list"
                  onOpenDetail={() => selectTorrent(String(item.id))}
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
                <TorrentWatchlistCard
                  key={item.id}
                  item={item}
                  mode={viewMode === 'portraits' ? 'portraits' : 'frames'}
                  onOpenDetail={() => selectTorrent(String(item.id))}
                />
              ))}
            </div>
          )}

          <CatalogPaginationBar
            page={page}
            totalPages={totalPages}
            pageSize={pageSize}
            hasPreviousPage={page > 1}
            hasNextPage={page < totalPages}
            onPageChange={setPage}
            onPageSizeChange={handlePageSizeChange}
          />
        </div>
      )}

      {/* Модалка подробностей раздачи (работает для любой страницы, включая прямые ссылки ?torrent=ID) */}
      {activeTorrentItem ? (
        <TorrentWatchlistDetailModal
          item={activeTorrentItem}
          open={Boolean(activeTorrentItem)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) selectTorrent(null);
          }}
        />
      ) : null}

      {/* Диалог добавления по IMDb ID */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-lg rounded-[var(--radius-modal)]">
          <DialogHeader>
            <DialogTitle>{locale === 'ru' ? 'Добавить по IMDb ID' : 'Add by IMDb ID'}</DialogTitle>
            <DialogDescription>
              {locale === 'ru'
                ? 'Укажите IMDb ID (например tt16358384) или найдите тайтл для мониторинга раздач.'
                : 'Enter an IMDb ID (e.g. tt16358384) to start tracking releases.'}
            </DialogDescription>
          </DialogHeader>
          <TorrentAddForm />
        </DialogContent>
      </Dialog>

      {/* Диалог настроек автообновления метаданных */}
      <Dialog open={fieldsOpen} onOpenChange={setFieldsOpen}>
        <DialogContent className="max-w-2xl rounded-[var(--radius-modal)]">
          <DialogHeader>
            <DialogTitle>
              {locale === 'ru' ? 'Настройки автообновления метаданных' : 'Metadata auto-refresh'}
            </DialogTitle>
            <DialogDescription>
              {locale === 'ru'
                ? 'Выберите поля, которые обновляются при ручной и автоматической синхронизации.'
                : 'Choose which fields are refreshed during manual and automatic sync.'}
            </DialogDescription>
          </DialogHeader>
          <TorrentMetadataRefreshSettings />
        </DialogContent>
      </Dialog>
    </div>
  );
}
