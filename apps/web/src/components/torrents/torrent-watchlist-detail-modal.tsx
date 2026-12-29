'use client';

import { useState, type ReactNode } from 'react';
import {
  Calendar,
  ListVideo,
  Loader2,
  Pause,
  Pin,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import {
  EpisodeProgressMeter,
  MediaDetailDialog,
  SourceChip,
  useMediaVisuals,
} from '@/components/shared';
import { TorrentPreferencesDialog } from '@/components/torrents/torrent-preferences-dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { formatPreferredAudio } from '@/lib/torrents/audio-label';
import { getTorrentEpisodeProgress } from '@/lib/torrents/episode-progress';
import {
  useDeleteTorrentWatchlistItem,
  useRefreshTorrentWatchlistItem,
  useToggleTorrentWatchlistItem,
  useTorrentReleases,
} from '@/lib/torrents/hooks';
import { getTorrentScheduleDetail } from '@/lib/torrents/schedule-label';
import type { TorrentWatchlistItem } from '@/lib/torrents/types';
import { torrentMetadataRefreshFields } from '@/lib/types';

type TorrentWatchlistDetailModalProps = {
  item: TorrentWatchlistItem;
  children?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onRemoved?: () => void;
};

const RELEASES_PER_PAGE = 5;

function formatDate(value: string | null, locale: string) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function typeLabel(type: string, t: ReturnType<typeof useTranslations<'Torrents'>>) {
  if (type === 'movie') return t('type.movie');
  if (type === 'tv') return t('type.tv');
  return type.toUpperCase();
}

export function TorrentWatchlistDetailModal({
  item,
  children,
  open: controlledOpen,
  onOpenChange,
  onRemoved,
}: TorrentWatchlistDetailModalProps) {
  const t = useTranslations('Torrents');
  const locale = useLocale();
  const { user } = useAuth();
  const { toast } = useToast();

  const [internalOpen, setInternalOpen] = useState(false);
  const [downloading, setDownloading] = useState<number | null>(null);
  const downloadTorrent = async (id: number) => {
    setDownloading(id);
    try {
      const result = await fetch('/api/torrents/releases/' + item.imdbId + '/download?id=' + id);
      if (!result.ok || !result.headers.get('content-type')?.includes('application/x-bittorrent')) {
        throw new Error('Файл недоступен');
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await result.blob());
      link.download = 'release-' + id + '.torrent';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      toast({ title: locale === 'ru' ? 'Файл раздачи недоступен' : 'Torrent file unavailable', variant: 'destructive' });
    } finally {
      setDownloading(null);
    }
  };
  const [releasesPage, setReleasesPage] = useState(1);

  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
    if (next) setReleasesPage(1);
  };

  const visuals = useMediaVisuals({
    enabled: open && (!item.backdropUrl || !item.logoUrl),
    existingBackdropUrl: item.backdropUrl,
    tmdbId: item.tmdbId,
    mediaType: item.type === 'movie' ? 'movie' : 'tv',
    title: item.originalTitle || item.title,
    altTitle: item.title,
    year: item.year ? Number.parseInt(String(item.year), 10) : null,
    fetchLogo: !item.logoUrl,
  });
  const cleanBackdrop = item.backdropUrl || visuals.backdropUrl;
  const effectiveLogo = item.logoUrl || visuals.logoUrl;

  const toggleMutation = useToggleTorrentWatchlistItem();
  const deleteMutation = useDeleteTorrentWatchlistItem();
  const refreshMutation = useRefreshTorrentWatchlistItem();
  const releasesQuery = useTorrentReleases(item.imdbId, open);

  const selectedRefreshFields =
    user?.settings?.torrentMetadataRefreshFields ?? [...torrentMetadataRefreshFields];
  const isPartialRefresh = selectedRefreshFields.length < torrentMetadataRefreshFields.length;

  const busy = toggleMutation.isPending || deleteMutation.isPending || refreshMutation.isPending;
  const scheduleDetail = getTorrentScheduleDetail(item, locale);
  const episodeProgress = getTorrentEpisodeProgress(item);
  const releases = releasesQuery.data ?? [];
  const totalReleasePages = Math.max(1, Math.ceil(releases.length / RELEASES_PER_PAGE));
  const pagedReleases = releases.slice(
    (releasesPage - 1) * RELEASES_PER_PAGE,
    releasesPage * RELEASES_PER_PAGE,
  );
  const latestRelease = releases[0] ?? null;

  const handleToggleEnabled = async () => {
    try {
      await toggleMutation.mutateAsync(item.id);
    } catch {
      toast({ title: t('errors.actionFailed'), variant: 'destructive' });
    }
  };

  const handleRefresh = async () => {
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

  const handleDelete = async () => {
    try {
      await deleteMutation.mutateAsync(item.id);
      setOpen(false);
      onRemoved?.();
    } catch {
      toast({ title: t('errors.actionFailed'), variant: 'destructive' });
    }
  };

  const metaParts = [
    item.year ? String(item.year) : null,
    item.genre,
    item.rating != null ? `★ ${item.rating.toFixed(1)}` : null,
  ].filter(Boolean);

  return (
    <>
      {children ? (
        <span onClick={() => setOpen(true)} className="contents">
          {children}
        </span>
      ) : null}

      <MediaDetailDialog
        open={open}
        onOpenChange={setOpen}
        title={item.title}
        originalTitle={
          item.originalTitle && item.originalTitle !== item.title ? item.originalTitle : null
        }
        posterUrl={item.posterUrl}
        backdropUrl={cleanBackdrop}
        logoUrl={effectiveLogo}
        kind={item.type === 'movie' ? 'movie' : 'show'}
        rating={item.rating != null && item.rating > 0 ? item.rating.toFixed(1) : null}
        badges={[
          typeLabel(item.type, t),
          item.enabled ? t('card.active') : t('card.paused'),
        ]}
        tags={[item.year, item.genre]}
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11 gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                disabled={busy}
                onClick={handleDelete}
              >
                {deleteMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                <span>{t('card.delete')}</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11 gap-1.5 font-bold"
                disabled={busy}
                onClick={handleRefresh}
              >
                {refreshMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                <span>
                  {isPartialRefresh
                    ? `${locale === 'ru' ? 'Обновить' : 'Refresh'} · ${selectedRefreshFields.length}/${torrentMetadataRefreshFields.length}`
                    : t('card.refresh')}
                </span>
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11 gap-1.5 font-bold"
                disabled={busy}
                onClick={handleToggleEnabled}
              >
                {toggleMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : item.enabled ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                <span>{item.enabled ? t('card.pause') : t('card.resume')}</span>
              </Button>
              <TorrentPreferencesDialog item={item} triggerVariant="modal" />
            </div>
          </div>
        }
        leftColumn={
          <div className="space-y-4">
            {scheduleDetail && scheduleDetail.line ? (
              <div className="rounded-[var(--radius-panel)] border border-border bg-muted/30 p-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <Calendar className="h-3.5 w-3.5 text-[var(--iris)]" aria-hidden />
                  <span>{t(scheduleDetail.titleKey)}</span>
                </div>
                <p className="mt-1.5 text-sm font-extrabold text-foreground">
                  {scheduleDetail.line}
                </p>
              </div>
            ) : null}

            {item.plot ? (
              <div className="space-y-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {locale === 'ru' ? 'Описание' : 'Overview'}
                </h3>
                <p className="text-sm leading-relaxed text-foreground/90">{item.plot}</p>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              {/^tt\d+$/i.test(item.imdbId) ? (
                <SourceChip
                  label="IMDb"
                  title={`IMDb (${item.imdbId})`}
                  href={`https://www.imdb.com/title/${item.imdbId}/`}
                  tone="imdb"
                />
              ) : null}
              {item.tmdbId && item.tmdbId > 0 ? (
                <SourceChip
                  label="TMDB"
                  title={`TMDB (${item.tmdbId})`}
                  href={`https://www.themoviedb.org/${item.type === 'movie' ? 'movie' : 'tv'}/${item.tmdbId}`}
                  tone="tmdb"
                />
              ) : null}
              {/^tt\d+$/i.test(item.imdbId) ? (
                <SourceChip
                  label="Trakt"
                  href={`https://trakt.tv/search/imdb/${item.imdbId}`}
                  tone="trakt"
                />
              ) : null}
              {item.type === 'movie' && /^tt\d+$/i.test(item.imdbId) ? (
                <SourceChip
                  label="Letterboxd"
                  href={`https://letterboxd.com/imdb/${item.imdbId}/`}
                  tone="letterboxd"
                />
              ) : null}
            </div>

            {episodeProgress ? (
              <div className="space-y-2.5 rounded-[var(--radius-panel)] border border-border bg-muted/25 p-4">
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5 uppercase tracking-wider">
                    <ListVideo className="h-3.5 w-3.5 text-[var(--iris)]" aria-hidden />
                    {episodeProgress.season != null
                      ? `${locale === 'ru' ? 'Выход серий · Сезон' : 'Episodes · Season'} ${episodeProgress.season}`
                      : locale === 'ru'
                        ? 'Выход серий'
                        : 'Episodes'}
                  </span>
                  <span className="text-foreground">
                    {episodeProgress.total != null
                      ? `${episodeProgress.aired} / ${episodeProgress.total}`
                      : `${episodeProgress.aired}`}
                  </span>
                </div>
                <EpisodeProgressMeter
                  watchedEpisodes={episodeProgress.aired}
                  totalEpisodes={episodeProgress.total ?? Math.max(episodeProgress.aired, 1)}
                  episodesAired={episodeProgress.aired}
                />
              </div>
            ) : null}

            {latestRelease ? (
              <div className="space-y-2 rounded-[var(--radius-panel)] border border-border bg-muted/25 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {locale === 'ru' ? 'Последний релиз' : 'Latest release'}
                </h3>
                <div className="break-words text-sm font-bold text-foreground">
                  {latestRelease.title}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {latestRelease.quality ? <span>{latestRelease.quality}</span> : null}
                  {latestRelease.size ? <span>· {latestRelease.size}</span> : null}
                  {latestRelease.seeders != null ? (
                    <span>· {latestRelease.seeders} seeders</span>
                  ) : null}
                  {latestRelease.tracker ? <span>· {latestRelease.tracker}</span> : null}
                  {latestRelease.createdAt ? (
                    <span>· {formatDate(latestRelease.createdAt, locale)}</span>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        }
        rightColumn={
          <div className="space-y-4">
            <div className="space-y-3 rounded-[var(--radius-panel)] border border-border bg-muted/25 p-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--iris)]" aria-hidden />
                <span>{locale === 'ru' ? 'Мониторинг' : 'Monitoring'}</span>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
                <div>
                  <dt className="text-muted-foreground">{locale === 'ru' ? 'Релизов' : 'Releases'}</dt>
                  <dd className="mt-0.5 font-bold text-foreground">{item.releasesCount}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{locale === 'ru' ? 'Проверено' : 'Checked'}</dt>
                  <dd className="mt-0.5 font-bold text-foreground">
                    {formatDate(item.lastChecked, locale)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{locale === 'ru' ? 'Качество' : 'Quality'}</dt>
                  <dd className="mt-0.5 font-bold text-foreground">
                    {item.preferredQuality || '1080p'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{locale === 'ru' ? 'Озвучка' : 'Audio'}</dt>
                  <dd className="mt-0.5 font-bold text-foreground">
                    {formatPreferredAudio(item.preferredAudio, locale) || '—'}
                  </dd>
                </div>
                {item.type === 'tv' ? (
                  <div>
                    <dt className="text-muted-foreground">{locale === 'ru' ? 'Сезон' : 'Season'}</dt>
                    <dd className="mt-0.5 font-bold text-foreground">
                      {item.targetSeason != null
                        ? `${locale === 'ru' ? 'Сезон' : 'Season'} ${item.targetSeason}`
                        : locale === 'ru'
                          ? 'Все'
                          : 'All'}
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-muted-foreground">{locale === 'ru' ? 'Интервал' : 'Interval'}</dt>
                  <dd className="mt-0.5 font-bold text-foreground">
                    {item.checkInterval ?? 60} {locale === 'ru' ? 'мин' : 'min'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    {locale === 'ru' ? 'Лимит релизов' : 'Max releases'}
                  </dt>
                  <dd className="mt-0.5 font-bold text-foreground">
                    {item.maxReleasesCount ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    {locale === 'ru' ? 'Уведомить 1 раз' : 'Notify once'}
                  </dt>
                  <dd className="mt-0.5 font-bold text-foreground">
                    {item.notifyOnce
                      ? locale === 'ru'
                        ? 'Да'
                        : 'Yes'
                      : locale === 'ru'
                        ? 'Нет'
                        : 'No'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="space-y-1.5 rounded-[var(--radius-panel)] border border-border bg-muted/25 p-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <Pin className="h-3.5 w-3.5 text-[var(--iris)]" aria-hidden />
                <span>{locale === 'ru' ? 'Закреплённая раздача' : 'Pinned release'}</span>
              </div>
              <p className="break-words text-xs font-medium text-foreground/90">
                {item.pinnedReleaseTitle || (locale === 'ru' ? 'Не выбрана' : 'None selected')}
              </p>
            </div>
          </div>
        }
        fullWidthBottom={
          <div className="space-y-3 rounded-[var(--radius-panel)] border border-border bg-muted/20 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {locale === 'ru' ? 'Все релизы' : 'All releases'} · {releases.length}
            </h3>
            {totalReleasePages > 1 ? (
              <div className="flex items-center gap-1">
                {Array.from({ length: totalReleasePages }, (_, idx) => idx + 1).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={p === releasesPage}
                    onClick={() => setReleasesPage(p)}
                    className={`h-8 min-w-8 rounded-[var(--radius-control)] px-2 text-xs font-bold transition-colors ${
                      p === releasesPage
                        ? 'bg-accent text-[var(--iris)]'
                        : 'text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {releasesQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-14 w-full rounded-[var(--radius-control)]" />
              <Skeleton className="h-14 w-full rounded-[var(--radius-control)]" />
            </div>
          ) : pagedReleases.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('detail.noReleases')}</p>
          ) : (
            <div className="divide-y divide-border">
              {pagedReleases.map((rel, idx) => (
                <div key={`${rel.title}-${idx}`} className="py-3 first:pt-0 last:pb-0">
                  <p className="break-words text-sm font-bold text-foreground">{rel.title}</p>
                  <div className="flex flex-wrap gap-3 text-sm font-bold text-[var(--iris)]">
                    {rel.magnet && <a className="inline-flex min-h-11 items-center" href={rel.magnet}>Magnet ↗</a>}
                    {rel.id && <button type="button" className="min-h-11 disabled:opacity-60" disabled={downloading !== null}
                      onClick={() => rel.id && void downloadTorrent(rel.id)}>{downloading === rel.id ? '…' : '.torrent ↓'}</button>}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {[
                      rel.quality,
                      rel.size,
                      rel.seeders != null ? `${rel.seeders} seeders` : null,
                      rel.tracker,
                      formatDate(rel.createdAt, locale),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
        }
      />
    </>
  );
}
