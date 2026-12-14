'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { PageHeading, StateBlock } from '@/components/shared';
import { TorrentAddForm } from '@/components/torrents/torrent-add-form';
import { TorrentMetadataRefreshSettings } from '@/components/torrents/torrent-metadata-refresh-settings';
import { TorrentWatchlistCard } from '@/components/torrents/torrent-watchlist-card';
import { TorrentsHealthBanner } from '@/components/torrents/torrents-health-banner';
import { catalogCardGridClassName } from '@/components/ui/catalog-grid';
import { CatalogPaginationBar } from '@/components/ui/catalog-pagination-bar';
import { Input } from '@/components/ui/input';
import { useTorrentWatchlist } from '@/lib/torrents/hooks';
import {
  DEFAULT_CATALOG_PAGE_SIZE,
  type CatalogPageSize,
} from '@/lib/ui/catalog-pagination';
import { cn } from '@/lib/utils';

export function TorrentsWatchlistView() {
  const t = useTranslations('Torrents');
  const locale = useLocale();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<CatalogPageSize>(DEFAULT_CATALOG_PAGE_SIZE);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const { data: items = [], isLoading, error } = useTorrentWatchlist();
  const errorMessage =
    error instanceof Error ? error.message : error ? t('errors.loadFailed') : null;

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

  useEffect(() => setPage(1), [pageSize, filteredItems.length]);
  useEffect(() => setPage((value) => Math.min(value, totalPages)), [totalPages]);

  const handlePageSizeChange = (nextSize: CatalogPageSize) => {
    setPageSize(nextSize);
    setPage(1);
  };

  return (
    <div className="mx-auto w-[min(1280px,93%)] space-y-5 pb-8">
      <PageHeading title={t('title')} subtitle={t('subtitle')} />

      <TorrentsHealthBanner />

      <section className="space-y-4">
        <div className="rounded-[var(--radius-panel)] border border-border bg-card p-4">
          <TorrentAddForm />
        </div>

        <TorrentMetadataRefreshSettings />
      </section>

      {/* Поиск и фильтры статусов мониторинга */}
      <div className="flex flex-wrap items-center gap-2.5">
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
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', locale === 'ru' ? 'Все' : 'All'],
              ['active', locale === 'ru' ? 'Активные' : 'Active'],
              ['paused', locale === 'ru' ? 'На паузе' : 'Paused'],
            ] as const
          ).map(([key, label]) => (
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
              {label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <StateBlock variant="loading-deck" skeletonCount={8} />
      ) : errorMessage ? (
        <StateBlock variant="error" title={errorMessage} />
      ) : filteredItems.length === 0 ? (
        <StateBlock variant="empty" title={t('empty.title')} description={t('empty.description')} />
      ) : (
        <div className="space-y-4">
          <div className={catalogCardGridClassName}>
            {pageItems.map((item) => (
              <TorrentWatchlistCard key={item.id} item={item} />
            ))}
          </div>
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
    </div>
  );
}
