'use client';

import { Ban, CalendarDays, CheckCircle2, Clock, Pause, Eye, Bookmark, Star } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { MediaCard, MediaRow, SourceChip } from '@/components/shared';
import { Button } from '@/components/ui/button';
import type { ReleaseCatalogItem, ReleaseWatchlistStatus } from '@/lib/releases/types';
import { formatReleaseDateLabel, isSeasonPremiere } from '@/modules/releases/utils';

const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w342';

const STATUS_OPTIONS: ReleaseWatchlistStatus[] = ['plan', 'watching', 'watched', 'on_hold', 'dropped'];

const STATUS_ICONS = {
  on_hold: Pause,
  dropped: Ban,
  plan: Clock,
  watching: Eye,
  watched: CheckCircle2,
} as const;

type ReleaseContentCardProps = {
  item: ReleaseCatalogItem;
  watchlistStatus?: ReleaseWatchlistStatus | null;
  onStatusClick?: (item: ReleaseCatalogItem) => void;
  onStatusChange?: (item: ReleaseCatalogItem, status: ReleaseWatchlistStatus) => void;
  onOpen?: (item: ReleaseCatalogItem) => void;
  className?: string;
  layout?: 'grid' | 'frames' | 'portraits' | 'list';
};

export function ReleaseContentCard({
  item,
  watchlistStatus = null,
  onStatusClick,
  onStatusChange,
  onOpen,
  className,
  layout = 'grid',
}: ReleaseContentCardProps) {
  const locale = useLocale();
  const t = useTranslations('Releases');

  const title = locale === 'ru' && item.titleRu ? item.titleRu : item.title;
  const genre = locale === 'ru' && item.genreRu ? item.genreRu : item.genre;
  const posterUrl = item.posterPath ? `${TMDB_IMAGE_BASE}${item.posterPath}` : null;

  const imdbLink = item.imdbId ? 'https://www.imdb.com/title/' + item.imdbId + '/'
    : '/api/releases/content/imdb?' + new URLSearchParams({
        type: item.type, id: String(item.tmdbId), title: item.originalTitle || item.title,
      });
  const statusLabel = watchlistStatus ? t(`status.${watchlistStatus}`) : t('status.add');
  const StatusIcon = watchlistStatus ? STATUS_ICONS[watchlistStatus] : Bookmark;

  const scheduleLabel = (() => {
    if (item.type === 'movie') {
      const dateLabel = formatReleaseDateLabel(item.releaseDate, locale);
      return dateLabel ? t('card.digitalRelease', { date: dateLabel }) : null;
    }

    const next = item.nextEpisode;
    if (!next?.airDate) {
      const dateLabel = formatReleaseDateLabel(item.releaseDate, locale);
      return dateLabel ? t('card.premiere', { date: dateLabel }) : null;
    }

    const dateLabel = formatReleaseDateLabel(next.airDate, locale);
    if (!dateLabel) return null;

    if (isSeasonPremiere(next.episode)) {
      return t('card.seasonPremiere', { season: next.season, date: dateLabel });
    }

    return t('card.nextEpisode', {
      season: next.season,
      episode: next.episode,
      date: dateLabel,
    });
  })();

  const actionControls = onStatusChange ? (
    <div className="release-actions flex w-full flex-wrap items-center gap-1.5" role="group" aria-label={t('filters.status')}>
      {STATUS_OPTIONS.map((status) => {
        const Icon = STATUS_ICONS[status];
        const active = watchlistStatus === status;
        return (
          <Button
            key={status}
            type="button"
            variant={active ? 'default' : 'secondary'}
            size="sm"
            className="min-h-11 min-w-11 flex-1 px-2 font-bold"
            title={t(`status.${status}`)}
            aria-label={t(`status.${status}`)}
            aria-pressed={active}
            onClick={(event) => {
              event.stopPropagation();
              if (!active) onStatusChange(item, status);
            }}
          >
            <Icon className="h-4 w-4" />
          </Button>
        );
      })}
      {imdbLink ? (
        <SourceChip
          href={imdbLink}
          label="IMDb"
          tone="imdb"
          className="min-h-11 shrink-0"
        />
      ) : null}
    </div>
  ) : onStatusClick && layout === 'list' ? (
    <div className="flex w-full flex-wrap items-center gap-1.5">
      <Button
        type="button"
        variant={watchlistStatus ? 'secondary' : 'default'}
        size="sm"
        className="min-h-11 min-w-0 flex-auto gap-1.5 font-bold"
        onClick={(event) => {
          event.stopPropagation();
          onStatusClick(item);
        }}
      >
        <StatusIcon className="h-4 w-4" />
        <span className="truncate">{statusLabel}</span>
      </Button>
      {imdbLink ? (
        <SourceChip
          href={imdbLink}
          label="IMDb"
          tone="imdb"
          className="min-h-11 shrink-0"
        />
      ) : null}
    </div>
  ) : imdbLink ? (
    <SourceChip
      href={imdbLink}
      label="IMDb"
      tone="imdb"
      className="min-h-11 w-full justify-center"
    />
  ) : null;

  if (layout === 'list') {
    return (
      <div className="rounded-[var(--radius-panel)] border border-border bg-card px-4">
        <MediaRow
          title={title}
          subtitle={[item.year, genre].filter(Boolean).join(' · ')}
          posterUrl={posterUrl}
          kind={item.type === 'movie' ? 'movie' : 'show'}
          onOpen={onOpen ? () => onOpen(item) : undefined}
          stat={
            <div className="space-y-1">
              {item.rating && item.rating > 0 ? (
                <div className="inline-flex items-center gap-1 font-extrabold text-amber-400">
                  <Star className="h-3.5 w-3.5 fill-current" />
                  {item.rating.toFixed(1)}
                </div>
              ) : null}
              {scheduleLabel ? (
                <div className="truncate text-xs font-semibold text-[var(--iris)]">
                  {scheduleLabel}
                </div>
              ) : null}
            </div>
          }
          actions={actionControls}
          className={className}
        />
      </div>
    );
  }

  return (
    <MediaCard
      title={title}
      posterUrl={posterUrl}
      backdropQuery={{
        tmdbId: item.tmdbId,
        mediaType: item.type === 'movie' ? 'movie' : 'tv',
        title: item.title,
        altTitle: item.titleRu,
      }}
      kind={item.type === 'movie' ? 'movie' : 'show'}
      mode={layout === 'portraits' ? 'portraits' : 'frames'}
      onOpen={onOpen ? () => onOpen(item) : undefined}
      className={className}
      corner={onStatusClick ? (
        <button type="button" className="grid size-11 place-items-center rounded-md bg-black/75 text-white hover:bg-black"
          aria-label={statusLabel} title={statusLabel} onClick={() => onStatusClick(item)}>
          <StatusIcon className="size-5" />
        </button>
      ) : undefined}
      stamp={
        item.rating && item.rating > 0 ? (
          <>
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
            <span>{item.rating.toFixed(1)}</span>
          </>
        ) : (
          <span>{item.type === 'movie' ? t('type.movie') : t('type.show')}</span>
        )
      }
      metaLine={
        <>
          <span className="truncate">{genre || (item.type === 'movie' ? t('type.movie') : t('type.show'))}</span>
          {item.year ? <span className="shrink-0">{item.year}</span> : null}
        </>
      }
      footer={actionControls}
    >
      {item.type === 'show' && item.watchedSeason != null && (
        <span className="text-xs font-semibold text-muted-foreground">
          {locale === 'ru' ? 'Просмотрено' : 'Watched'} · S{item.watchedSeason}E{item.watchedEpisodes ?? 0}
        </span>
      )}
      {scheduleLabel ? (
        <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
          <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[var(--iris)]" aria-hidden />
          <span className="truncate">{scheduleLabel}</span>
        </div>
      ) : null}
    </MediaCard>
  );
}
