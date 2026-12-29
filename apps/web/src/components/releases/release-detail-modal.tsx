'use client';

import { useMemo } from 'react';
import { Ban, CalendarDays, Clock, CheckCircle2, Eye, Loader2, Play, Trash2, Waves } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { ReleaseProgress } from './release-progress';
import { useReleasesModule } from '@/components/releases/releases-module-context';
import { MediaDetailDialog, SourceChip, useMediaVisuals } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { isClientFeatureEnabled } from '@/lib/feature-flags';
import {
  useAddToReleaseWatchlist,
  useDeleteReleaseWatchlistItem,
  useReleaseContentDetail,
  useReleaseWatchlist,
  useUpdateReleaseWatchlistItem,
} from '@/lib/releases/hooks';
import type { ReleaseWatchlistStatus } from '@/lib/releases/types';
import {
  formatReleaseDateLabel,
  isSeasonPremiere,
} from '@/modules/releases/utils';
import { useAddTorrentWatchlistItem, useTorrentWatchlist } from '@/lib/torrents/hooks';

const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w500';

function formatDuration(minutes: string | null | undefined, t: (key: string, values?: Record<string, string | number>) => string) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }

  if (value >= 60) {
    const hours = Math.floor(value / 60);
    const mins = value % 60;
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }

  return t('detail.minutes', { count: value });
}

export function ReleaseDetailModal() {
  const locale = useLocale();
  const t = useTranslations('Releases');
  const { toast } = useToast();
  const lang = locale === 'ru' ? 'ru' : 'en';
  const { selectedItem, closeDetail } = useReleasesModule();

  const open = Boolean(selectedItem);
  const tmdbId = selectedItem?.tmdbId ?? null;
  const contentType = selectedItem?.type ?? null;

  const {
    data: detail,
    isLoading: detailLoading,
    error: detailError,
    refetch: retryDetail,
  } = useReleaseContentDetail(tmdbId, contentType, lang);
  const { data: watchlist = [] } = useReleaseWatchlist(lang);

  const addMutation = useAddToReleaseWatchlist();
  const updateMutation = useUpdateReleaseWatchlistItem();
  const deleteMutation = useDeleteReleaseWatchlistItem();
  const addTorrentMutation = useAddTorrentWatchlistItem();
  const { data: torrentWatchlist = [] } = useTorrentWatchlist();

  const actionLoading = addMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

  const watchlistItem = useMemo(() => {
    if (!selectedItem) {
      return null;
    }
    return watchlist.find((entry) => entry.tmdbId === selectedItem.tmdbId && entry.type === selectedItem.type) ?? null;
  }, [selectedItem, watchlist]);

  const display = detail ?? selectedItem;
  const imdbId = detail?.imdbId ?? null;
  const torrentsEnabled = isClientFeatureEnabled('torrents');
  const torrentWatchlistItem = useMemo(() => {
    if (!imdbId) {
      return null;
    }
    return torrentWatchlist.find((entry) => entry.imdbId === imdbId) ?? null;
  }, [imdbId, torrentWatchlist]);

  const title = useMemo(() => {
    if (!display) {
      return '';
    }
    return locale === 'ru' && display.titleRu ? display.titleRu : display.title;
  }, [display, locale]);

  const overview = useMemo(() => {
    if (!display) {
      return null;
    }
    if (locale === 'ru' && detail?.overviewRu) {
      return detail.overviewRu;
    }
    return detail?.overview ?? display.overview ?? null;
  }, [detail, display, locale]);

  const genre = useMemo(() => {
    if (!display) {
      return null;
    }
    return locale === 'ru' && display.genreRu ? display.genreRu : display.genre;
  }, [display, locale]);

  const posterUrl = display?.posterPath ? `${TMDB_IMAGE_BASE}${display.posterPath}` : null;
  const visuals = useMediaVisuals({
    enabled: open && Boolean(tmdbId),
    tmdbId,
    mediaType: contentType === 'movie' ? 'movie' : 'tv',
  });
  const cleanBackdrop = visuals.backdropUrl;
  const durationLabel = formatDuration(detail?.duration, t);

  // Digital / schedule dates живут в catalog/watchlist item; detail API для movie теперь тоже канонический digital.
  const contentTypeResolved = selectedItem?.type ?? display?.type ?? null;
  const digitalReleaseDate =
    contentTypeResolved === 'movie'
      ? detail?.releaseDate ?? selectedItem?.releaseDate ?? watchlistItem?.releaseDate ?? null
      : null;
  const digitalReleaseLabel = formatReleaseDateLabel(digitalReleaseDate, locale);

  const nextEpisode =
    contentTypeResolved === 'show'
      ? selectedItem?.nextEpisode ??
        (watchlistItem?.nextEpisodeDate && watchlistItem.nextEpisodeSeason && watchlistItem.nextEpisodeNumber
          ? {
              season: watchlistItem.nextEpisodeSeason,
              episode: watchlistItem.nextEpisodeNumber,
              airDate: watchlistItem.nextEpisodeDate,
              title: null,
            }
          : null) ??
        detail?.nextEpisode ??
        null
      : null;
  const nextEpisodeDateLabel = formatReleaseDateLabel(nextEpisode?.airDate, locale);
  const nextEpisodeIsPremiere = isSeasonPremiere(nextEpisode?.episode);

  const handleStatus = async (status: ReleaseWatchlistStatus) => {
    if (!display) {
      return;
    }

    if (watchlistItem) {
      if (watchlistItem.status !== status) updateMutation.mutate({ id: watchlistItem.id, status });
      return;
    }
    try {
        await addMutation.mutateAsync({
          tmdbId: display.tmdbId,
          type: display.type,
          title: display.title,
          titleRu: display.titleRu,
          status,
          rating: display.rating,
          popularity: display.popularity,
          posterPath: display.posterPath,
          genre: display.genre,
          genreRu: display.genreRu,
          year: display.year,
          releaseDate: display.releaseDate,
          nextEpisodeSeason: display.nextEpisode?.season ?? null,
          nextEpisodeNumber: display.nextEpisode?.episode ?? null,
          nextEpisodeDate: display.nextEpisode?.airDate ?? null,
        });

      toast({
        title: t('detail.statusUpdated'),
      });
    } catch (error) {
      toast({
        variant: 'destructive',
        title: t('errors.actionFailed'),
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const handleRemove = async () => {
    if (!watchlistItem) {
      return;
    }

    try {
      await deleteMutation.mutateAsync(watchlistItem.id);
      toast({
        title: t('detail.removed'),
      });
    } catch (error) {
      toast({
        variant: 'destructive',
        title: t('errors.watchlistFailed'),
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const handleWatchTorrent = async () => {
    if (!imdbId || !display) {
      return;
    }

    try {
      await addTorrentMutation.mutateAsync({ imdbId, input: display.title });
      toast({ title: t('detail.torrentsAdded') });
    } catch (error) {
      toast({
        variant: 'destructive',
        title: t('errors.torrentsFailed'),
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  if (!display) {
    return null;
  }

  const tmdbUrl = `https://www.themoviedb.org/${display.type === 'movie' ? 'movie' : 'tv'}/${display.tmdbId}`;

  return (
    <MediaDetailDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeDetail();
      }}
      title={title}
      originalTitle={display.originalTitle}
      posterUrl={posterUrl}
      backdropUrl={cleanBackdrop}
      logoUrl={visuals.logoUrl}
      kind={display.type === 'movie' ? 'movie' : 'show'}
      rating={display.rating}
      badges={[
        display.type === 'movie' ? t('type.movie') : t('type.show'),
        watchlistItem ? t(`status.${watchlistItem.status}`) : '',
      ]}
      tags={[display.year, genre, durationLabel]}
      leftColumn={
        detailLoading ? (
          <div className="space-y-3 py-2" aria-busy="true">
            <div className="anisync-bone h-20 w-full" />
            <div className="anisync-bone h-12 w-3/4" />
          </div>
        ) : (
          <>
            {detailError && <div role="alert" className="space-y-2">
              <p>{t('detail.loadFailed')}</p>
              <Button variant="outline" onClick={() => void retryDetail()}>{locale === 'ru' ? 'Повторить' : 'Retry'}</Button>
            </div>}
            {overview ? (
              <section className="space-y-2">
                <h3 className="text-sm font-extrabold tracking-tight">{t('detail.overview')}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{overview}</p>
              </section>
            ) : null}

            {detail?.cast && detail.cast.length > 0 ? (
              <section className="space-y-2">
                <h3 className="text-sm font-extrabold tracking-tight">{t('detail.cast')}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {detail.cast.join(', ')}
                </p>
              </section>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {imdbId ? (
                <SourceChip
                  href={`https://www.imdb.com/title/${imdbId}/`}
                  label="IMDb"
                  title={`IMDb (${imdbId})`}
                  tone="imdb"
                />
              ) : null}
              <SourceChip
                href={tmdbUrl}
                label="TMDB"
                title={`TMDB (${display.tmdbId})`}
                tone="tmdb"
              />
              {imdbId ? (
                <SourceChip
                  href={`https://trakt.tv/search/imdb/${imdbId}`}
                  label="Trakt"
                  tone="trakt"
                />
              ) : null}
              {display.type === 'movie' && imdbId ? (
                <SourceChip
                  href={`https://letterboxd.com/imdb/${imdbId}/`}
                  label="Letterboxd"
                  tone="letterboxd"
                />
              ) : null}
            </div>
          </>
        )
      }
      rightColumn={
        <>
          {digitalReleaseLabel ? (
            <div className="flex items-center gap-3 rounded-[var(--radius-panel)] border border-[var(--iris)]/25 bg-[var(--iris)]/10 px-4 py-3">
              <CalendarDays className="h-5 w-5 shrink-0 text-[var(--iris)]" aria-hidden />
              <div>
                <div className="text-xs font-bold text-[var(--iris)]">
                  {t('detail.digitalRelease')}
                </div>
                <div className="text-sm font-extrabold">{digitalReleaseLabel}</div>
              </div>
            </div>
          ) : null}

          {nextEpisode ? (
            <div className="flex items-center gap-3 rounded-[var(--radius-panel)] border border-[var(--iris)]/25 bg-[var(--iris)]/10 px-4 py-3">
              <CalendarDays className="h-5 w-5 shrink-0 text-[var(--iris)]" aria-hidden />
              <div>
                <div className="text-xs font-bold text-[var(--iris)]">
                  {nextEpisodeIsPremiere ? t('detail.seasonPremiere') : t('detail.nextEpisode')}
                </div>
                <div className="text-sm font-extrabold">
                  {nextEpisodeIsPremiere
                    ? t('detail.seasonPremiereLine', {
                        season: nextEpisode.season,
                        date: nextEpisodeDateLabel ?? '—',
                      })
                    : t('detail.nextEpisodeLine', {
                        season: nextEpisode.season,
                        episode: nextEpisode.episode,
                        date: nextEpisodeDateLabel ?? '—',
                      })}
                </div>
              </div>
            </div>
          ) : null}

          <section className="space-y-2.5">
            <h3 className="text-sm font-extrabold tracking-tight">{t('tabs.watchlist')}</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant={watchlistItem?.status === 'plan' ? 'default' : 'secondary'}
                disabled={actionLoading || detailLoading}
                onClick={() => void handleStatus('plan')}
                className="min-h-11 gap-1.5 font-bold"
              >
                <Clock className="h-4 w-4" />
                <span>{t('status.plan')}</span>
              </Button>
              <Button
                type="button"
                variant={watchlistItem?.status === 'watching' ? 'default' : 'secondary'}
                disabled={actionLoading || detailLoading}
                onClick={() => void handleStatus('watching')}
                className="min-h-11 gap-1.5 font-bold"
              >
                <Eye className="h-4 w-4" />
                <span>{t('status.watching')}</span>
              </Button>
              <Button
                type="button"
                variant={watchlistItem?.status === 'watched' ? 'default' : 'secondary'}
                disabled={actionLoading || detailLoading}
                onClick={() => void handleStatus('watched')}
                className="min-h-11 gap-1.5 font-bold"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{t('status.watched')}</span>
              </Button>
              <Button type="button" className="min-h-11 font-bold" disabled={actionLoading || detailLoading}
                variant={watchlistItem?.status === 'on_hold' ? 'default' : 'secondary'}
                onClick={() => void handleStatus('on_hold')}>{t('status.on_hold')}</Button>
              <Button
                type="button"
                className="min-h-11 gap-1.5 font-bold sm:col-span-2"
                disabled={actionLoading || detailLoading}
                variant={watchlistItem?.status === 'dropped' ? 'destructive' : 'secondary'}
                onClick={() => void handleStatus('dropped')}
              >
                <Ban className="h-4 w-4" aria-hidden />
                <span>{t('status.dropped')}</span>
              </Button>
            </div>
          </section>
        </>
      }
      fullWidthBottom={
        watchlistItem?.type === 'show' && detail?.seasons?.length ? (
          <ReleaseProgress key={watchlistItem.id} item={watchlistItem} detail={detail} />
        ) : undefined
      }
      footer={
        <>
          {watchlistItem ? (
            <Button
              type="button"
              variant="ghost"
              disabled={actionLoading || detailLoading}
              onClick={() => void handleRemove()}
              className="mr-auto min-h-11 gap-1.5 text-destructive hover:bg-destructive/15 hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
              <span className="hidden sm:inline">{t('detail.remove')}</span>
            </Button>
          ) : null}

          {detail?.trailerKey ? (
            <Button asChild variant="secondary" className="min-h-11 gap-1.5 font-bold">
              <a
                href={`https://www.youtube.com/watch?v=${detail.trailerKey}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Play className="h-4 w-4" />
                <span>{t('detail.trailer')}</span>
              </a>
            </Button>
          ) : null}

          {torrentsEnabled ? (
            <Button
              type="button"
              variant={torrentWatchlistItem ? 'secondary' : 'default'}
              disabled={!imdbId || addTorrentMutation.isPending || detailLoading}
              onClick={() => void handleWatchTorrent()}
              className="min-h-11 gap-1.5 font-extrabold"
            >
              {addTorrentMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Waves className="h-4 w-4" />
              )}
              <span>
                {torrentWatchlistItem ? t('detail.torrentsAlreadyWatching') : t('detail.torrentsWatch')}
              </span>
            </Button>
          ) : null}
        </>
      }
    />
  );
}
