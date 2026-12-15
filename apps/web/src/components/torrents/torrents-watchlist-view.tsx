'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Loader2, Plus, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import {
  PageHeading,
  StateBlock,
  ViewModeSwitch,
  type CatalogViewMode,
} from '@/components/shared';
import { TorrentAddForm } from '@/components/torrents/torrent-add-form';
import { TorrentMetadataRefreshSettings } from '@/components/torrents/torrent-metadata-refresh-settings';
import { TorrentWatchlistCard } from '@/components/torrents/torrent-watchlist-card';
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
import { torrentMetadataRefreshFields } from '@/lib/types';
import {
  DEFAULT_CATALOG_PAGE_SIZE,
  type CatalogPageSize,
} from '@/lib/ui/catalog-pagination';
import { useSyncUrlQuery } from '@/hooks/use-url-query-sync';
import {
  parseEnumParam,
  parsePageSizeParam,
  parsePositiveIntParam,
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
  const [viewMode, setViewMode] = useState<CatalogViewMode>(() =>
    parseEnumParam(searchParams.get('view'), ['frames', 'portraits', 'list'] as const, 'frames'),
  );
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') ?? '');
  const [addOpen, setAddOpen] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const didMountRef = useRef(false);

  const { data: items = [], isLoading, error, refetch } = useTorrentWatchlist();
  const refreshAllMutation = useRefreshAllTorrentWatchlist();
  const errorMessage =
    error instanceof Error ? error.message : error ? t('errors.loadFailed') : null;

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

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === 'active' && !item.enabled) return false;
      if (statusFilter === 'paused' && item.enabled) return false;
      if (q) {
        const hay = [item.title, item.originalTitle, item.imdbId, item.genre]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, searchQuery, statusFilter]);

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
  }, [pageSize, statusFilter, searchQuery]);
  useEffect(() => {
    if (!isLoading) {
      setPage((value) => Math.min(value, totalPages));
    }
  }, [isLoading, totalPages]);

  useSyncUrlQuery(
    {
      q: searchQuery.trim(),
      status: statusFilter,
      page,
      size: pageSize,
      view: viewMode,
    },
    {
      q: '',
      status: 'all',
      page: 1,
      size: DEFAULT_CATALOG_PAGE_SIZE,
      view: 'frames',
    },
  );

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

      {/* Чипы фильтров статусов с счётчиками */}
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
                <TorrentWatchlistCard key={item.id} item={item} mode="list" />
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
