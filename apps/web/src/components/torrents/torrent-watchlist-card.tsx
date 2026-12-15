'use client';

import { useState } from 'react';
import {
  Calendar,
  Loader2,
  Pause,
  Pin,
  Play,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import {
  EpisodeProgressMeter,
  MediaCard,
  MediaRow,
  SourceChip,
} from '@/components/shared';
import { TorrentPreferencesDialog } from '@/components/torrents/torrent-preferences-dialog';
import { TorrentWatchlistDetailModal } from '@/components/torrents/torrent-watchlist-detail-modal';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { useUndoToast } from '@/hooks/use-undo-toast';
import { fetchTorrentWatchlist, toggleTorrentWatchlistItem } from '@/lib/torrents/api';
import { useInvalidateTorrentWatchlist } from '@/lib/torrents/hooks';
import { useToast } from '@/hooks/use-toast';
import { formatPreferredAudio } from '@/lib/torrents/audio-label';
import { getTorrentEpisodeProgress } from '@/lib/torrents/episode-progress';
import {
  useDeleteTorrentWatchlistItem,
  useRefreshTorrentWatchlistItem,
  useToggleTorrentWatchlistItem,
} from '@/lib/torrents/hooks';
import { getTorrentScheduleLine } from '@/lib/torrents/schedule-label';
import type { TorrentWatchlistItem } from '@/lib/torrents/types';
import { torrentMetadataRefreshFields } from '@/lib/types';

type TorrentWatchlistCardProps = {
  item: TorrentWatchlistItem;
  mode?: 'frames' | 'portraits' | 'list';
};

export function TorrentWatchlistCard({ item, mode = 'frames' }: TorrentWatchlistCardProps) {
  const t = useTranslations('Torrents');
  const locale = useLocale();
  const { user } = useAuth();
  const { toast } = useToast();
  const notify = useUndoToast();
  const invalidate = useInvalidateTorrentWatchlist();
  const [detailOpen, setDetailOpen] = useState(false);

  const toggleMutation = useToggleTorrentWatchlistItem();
  const deleteMutation = useDeleteTorrentWatchlistItem();
  const refreshMutation = useRefreshTorrentWatchlistItem();

  const selectedRefreshFields =
    user?.settings?.torrentMetadataRefreshFields ?? [...torrentMetadataRefreshFields];
  const busy = toggleMutation.isPending || deleteMutation.isPending || refreshMutation.isPending;

  const scheduleLabel = getTorrentScheduleLine(item, locale, t);
  const episodeProgress = getTorrentEpisodeProgress(item);
  const kind: 'movie' | 'show' = item.type === 'movie' ? 'movie' : 'show';

  const handleToggleEnabled = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const updated = await toggleMutation.mutateAsync(item.id);
      notify(updated.enabled ? t('card.active') : t('card.paused'), async () => {
        const current = (await fetchTorrentWatchlist()).find(row => row.id === item.id);
        if (current?.enabled === updated.enabled) await toggleTorrentWatchlistItem(item.id);
        invalidate();
      }, t('errors.actionFailed'));
    } catch {
      toast({ title: t('errors.actionFailed'), variant: 'destructive' });
    }
  };

  const handleRefresh = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (selectedRefreshFields.length === 0) {
      toast({ title: t('metadataFields.noneSelectedWarning'), variant: 'destructive' });
      return;
    }
    try {
      await refreshMutation.mutateAsync({ id: item.id, fields: selectedRefreshFields });
      toast({ title: t('card.refreshed') });
    } catch {
      toast({ title: t('errors.actionFailed'), variant: 'destructive' });
    }
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (!window.confirm(locale === 'ru' ? 'Удалить из мониторинга «' + item.title + '»?' : 'Stop monitoring ' + item.title + '?')) return;
      await deleteMutation.mutateAsync(item.id);
    } catch {
      toast({ title: t('errors.actionFailed'), variant: 'destructive' });
    }
  };

  const techBadges = [
    item.preferredQuality || '1080p',
    formatPreferredAudio(item.preferredAudio, locale),
    item.releasesCount > 0
      ? `${item.releasesCount} ${locale === 'ru' ? 'рел.' : 'rel.'}`
      : null,
  ].filter(Boolean) as string[];

  const actionsBar = (
    <div
      className="torrent-actions flex w-full min-w-0 flex-nowrap items-center gap-1"
      onClick={(e) => e.stopPropagation()}
    >
      <TorrentPreferencesDialog item={item} triggerVariant="card" />
      <Button
        type="button"
        variant="secondary"
        size="icon"
        className="h-9 w-9 shrink-0"
        disabled={busy}
        onClick={handleToggleEnabled}
        title={item.enabled ? t('card.pause') : t('card.resume')}
        aria-label={item.enabled ? t('card.pause') : t('card.resume')}
      >
        {toggleMutation.isPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : item.enabled ? (
          <Pause className="h-3.5 w-3.5" />
        ) : (
          <Play className="h-3.5 w-3.5" />
        )}
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="icon"
        className="h-9 w-9 shrink-0"
        disabled={busy}
        onClick={handleRefresh}
        title={t('card.refresh')}
        aria-label={t('card.refresh')}
      >
        {refreshMutation.isPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <RefreshCw className="h-3.5 w-3.5" />
        )}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-9 w-9 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        disabled={busy}
        onClick={handleDelete}
        title={t('card.delete')}
        aria-label={t('card.delete')}
      >
        {deleteMutation.isPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Trash2 className="h-3.5 w-3.5" />
        )}
      </Button>
    </div>
  );

  if (mode === 'list') {
    return (
      <>
        <MediaRow
          title={item.title}
          subtitle={
            [
              item.enabled ? t('card.active') : t('card.paused'),
              item.year,
              item.genre,
              scheduleLabel,
            ]
              .filter(Boolean)
              .join(' · ')
          }
          posterUrl={item.posterUrl}
          kind={kind}
          onOpen={() => setDetailOpen(true)}
          stat={
            <div className="space-y-1.5">
              {episodeProgress ? (
                <>
                  <div className="flex items-center justify-between text-xs font-bold text-foreground">
                    <span>
                      {episodeProgress.season != null
                        ? `${locale === 'ru' ? 'Сезон' : 'Season'} ${episodeProgress.season} · `
                        : ''}
                      {episodeProgress.total != null
                        ? `${episodeProgress.aired}/${episodeProgress.total}`
                        : `${episodeProgress.aired}`}
                    </span>
                    <SourceChip
                      label={item.imdbId}
                      href={`https://www.imdb.com/title/${item.imdbId}/`}
                      tone="imdb"
                    />
                  </div>
                  <EpisodeProgressMeter
                    watchedEpisodes={episodeProgress.aired}
                    totalEpisodes={episodeProgress.total ?? Math.max(episodeProgress.aired, 1)}
                    episodesAired={episodeProgress.aired}
                  />
                </>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">{techBadges.join(' · ')}</span>
                  <SourceChip
                    label={item.imdbId}
                    href={`https://www.imdb.com/title/${item.imdbId}/`}
                    tone="imdb"
                  />
                </div>
              )}
            </div>
          }
          actions={actionsBar}
        />
        <TorrentWatchlistDetailModal
          item={item}
          open={detailOpen}
          onOpenChange={setDetailOpen}
        />
      </>
    );
  }

  return (
    <>
      <MediaCard
        title={item.title}
        posterUrl={item.posterUrl}
        backdropQuery={{
          title: item.originalTitle || item.title,
          altTitle: item.title,
          year: item.year ? Number.parseInt(String(item.year), 10) : null,
          mediaType: kind === 'movie' ? 'movie' : 'tv',
        }}
        kind={kind}
        mode={mode === 'portraits' ? 'portraits' : 'frames'}
        onOpen={() => setDetailOpen(true)}
        stamp={
          <>
            <span
              aria-hidden
              className={`inline-block h-2 w-2 rounded-full ${
                item.enabled ? 'bg-[var(--mint)]' : 'bg-amber-400'
              }`}
            />
            <span>{item.enabled ? t('card.active') : t('card.paused')}</span>
          </>
        }
        corner={
          item.rating != null && item.rating > 0 ? (
            <span className="inline-flex min-h-7 items-center gap-1 rounded-[var(--radius-label)] border border-white/15 bg-[#0e101d]/85 px-2 py-1 text-xs font-extrabold text-amber-300 backdrop-blur-md">
              <Star className="h-3 w-3 fill-current" aria-hidden />
              {item.rating.toFixed(1)}
            </span>
          ) : undefined
        }
        metaLine={
          <>
            <span className="min-w-0 flex-1 truncate">
              {[item.year, item.genre].filter(Boolean).join(' · ') ||
                (kind === 'movie' ? t('type.movie') : t('type.tv'))}
            </span>
            <SourceChip
              label="IMDb"
              href={`https://www.imdb.com/title/${item.imdbId}/`}
              tone="imdb"
            />
          </>
        }
        footer={actionsBar}
      >
        {episodeProgress ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs font-bold">
              <span className="shrink-0">
                {episodeProgress.season != null
                  ? `${locale === 'ru' ? 'Сезон' : 'Season'} ${episodeProgress.season} · `
                  : ''}
                {episodeProgress.total != null
                  ? `${episodeProgress.aired}/${episodeProgress.total}`
                  : `${episodeProgress.aired} ${locale === 'ru' ? 'сер.' : 'ep.'}`}
              </span>
              {scheduleLabel ? (
                <span className="truncate text-[11px] font-semibold text-muted-foreground">
                  {scheduleLabel}
                </span>
              ) : null}
            </div>
            <EpisodeProgressMeter
              watchedEpisodes={episodeProgress.aired}
              totalEpisodes={episodeProgress.total ?? Math.max(episodeProgress.aired, 1)}
              episodesAired={episodeProgress.aired}
            />
          </div>
        ) : scheduleLabel ? (
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--iris)]" aria-hidden />
            <span className="truncate">{scheduleLabel}</span>
          </p>
        ) : null}

        {techBadges.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {techBadges.map((b) => (
              <span
                key={b}
                className="rounded-[var(--radius-label)] bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground"
              >
                {b}
              </span>
            ))}
          </div>
        ) : null}

        {item.pinnedReleaseTitle ? (
          <p className="inline-flex items-center gap-1.5 truncate text-[11px] font-medium text-muted-foreground">
            <Pin className="h-3 w-3 shrink-0 text-[var(--iris)]" aria-hidden />
            <span className="truncate">{item.pinnedReleaseTitle}</span>
          </p>
        ) : null}
      </MediaCard>

      <TorrentWatchlistDetailModal
        item={item}
        open={detailOpen}
        onOpenChange={setDetailOpen}
      />
    </>
  );
}
