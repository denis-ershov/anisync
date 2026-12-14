'use client';

import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, CheckCheck, ChevronDown, Loader2 } from 'lucide-react';
import { useLocale } from 'next-intl';

import { EpisodeProgressMeter } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  useReleaseSeasonDetail,
  useUpdateReleaseWatchlistItem,
} from '@/lib/releases/hooks';
import {
  normalizeWatchedProgress,
  summarizeWatchedProgress,
  toggleEpisodeInProgress,
  toggleSeasonInProgress,
  type ShowWatchedProgressMap,
} from '@/lib/releases/show-progress';
import type {
  ReleaseContentDetail,
  ReleaseSeasonSummary,
  ReleaseWatchlistItem,
} from '@/lib/releases/types';
import { cn } from '@/lib/utils';

function SeasonEpisodesGrid({
  tmdbId,
  season,
  watchedEpisodes,
  disabled,
  onToggleEpisode,
}: {
  tmdbId: number;
  season: ReleaseSeasonSummary;
  watchedEpisodes: number[];
  disabled: boolean;
  onToggleEpisode: (episodeNumber: number) => void;
}) {
  const locale = useLocale();
  const lang = locale === 'ru' ? 'ru' : 'en';
  const { data, isLoading } = useReleaseSeasonDetail(tmdbId, season.seasonNumber, lang, true);
  const watchedSet = useMemo(() => new Set(watchedEpisodes), [watchedEpisodes]);

  const episodes = useMemo(() => {
    if (data?.episodes?.length) {
      return data.episodes;
    }
    const count = Math.max(season.episodeCount, season.airedEpisodesCount);
    return Array.from({ length: count }, (_, idx) => {
      const num = idx + 1;
      return {
        episodeNumber: num,
        name: locale === 'ru' ? `Серия ${num}` : `Episode ${num}`,
        airDate: null as string | null,
        isAired: num <= season.airedEpisodesCount,
        runtime: null as number | null,
      };
    });
  }, [data, season.episodeCount, season.airedEpisodesCount, locale]);

  if (isLoading && !data) {
    return (
      <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        <span>{locale === 'ru' ? 'Загрузка серий…' : 'Loading episodes…'}</span>
      </div>
    );
  }

  if (episodes.length === 0) {
    return (
      <p className="py-2 text-xs text-muted-foreground">
        {locale === 'ru' ? 'Список серий пока недоступен.' : 'Episode list is not available yet.'}
      </p>
    );
  }

  return (
    <div className="grid grid-cols-5 gap-1.5 pt-2 sm:grid-cols-8 md:grid-cols-10">
      {episodes.map((ep) => {
        const isWatched = watchedSet.has(ep.episodeNumber);
        const canToggle = ep.isAired || isWatched;
        const tooltip = [
          `S${String(season.seasonNumber).padStart(2, '0')}E${String(ep.episodeNumber).padStart(2, '0')}`,
          ep.name,
          ep.airDate,
        ]
          .filter(Boolean)
          .join(' · ');

        return (
          <button
            key={ep.episodeNumber}
            type="button"
            disabled={disabled || !canToggle}
            title={tooltip}
            aria-pressed={isWatched}
            onClick={() => onToggleEpisode(ep.episodeNumber)}
            className={cn(
              'flex h-10 items-center justify-center gap-0.5 rounded-[var(--radius-control)] border text-xs font-extrabold transition-colors',
              isWatched
                ? 'border-[var(--mint)]/70 bg-[var(--mint)]/20 text-[var(--mint)] hover:bg-[var(--mint)]/30'
                : canToggle
                  ? 'border-border bg-background text-foreground hover:border-[var(--iris)] hover:text-[var(--iris)]'
                  : 'cursor-not-allowed border-border/50 bg-muted/20 text-muted-foreground/40',
            )}
          >
            {isWatched ? <Check className="h-3 w-3 shrink-0" aria-hidden /> : null}
            <span>{ep.episodeNumber}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ReleaseProgress({
  item,
  detail,
}: {
  item: ReleaseWatchlistItem;
  detail?: ReleaseContentDetail | null;
}) {
  const locale = useLocale();
  const isRu = locale === 'ru';
  const update = useUpdateReleaseWatchlistItem();

  const [progress, setProgress] = useState<ShowWatchedProgressMap>(() =>
    normalizeWatchedProgress(item.watchedProgress),
  );
  const [expandedSeason, setExpandedSeason] = useState<number | null>(null);

  useEffect(() => {
    setProgress(normalizeWatchedProgress(item.watchedProgress));
  }, [item.id, item.watchedProgress]);

  const seasons = useMemo(() => detail?.seasons ?? [], [detail?.seasons]);
  const airedSeasonsCount = detail?.airedSeasonsCount ?? seasons.filter((s) => s.status !== 'announced').length;
  const announcedSeasonsCount = detail?.announcedSeasonsCount ?? seasons.filter((s) => s.status === 'announced').length;
  const airedEpisodesTotal =
    detail?.airedEpisodesTotal ??
    item.airedEpisodesTotal ??
    seasons.reduce((acc, s) => acc + s.airedEpisodesCount, 0);
  const totalEpisodesAll = seasons.reduce((acc, s) => acc + s.episodeCount, 0);

  const summary = useMemo(
    () => summarizeWatchedProgress(progress, item.watchedSeason, item.watchedEpisodes),
    [progress, item.watchedSeason, item.watchedEpisodes],
  );

  const persistProgress = (next: ShowWatchedProgressMap) => {
    setProgress(next);
    update.mutate({
      id: item.id,
      status: {
        watchedProgress: next,
        airedEpisodesTotal: airedEpisodesTotal > 0 ? airedEpisodesTotal : null,
        totalSeasons: detail?.totalSeasons ?? (seasons.length > 0 ? seasons.length : null),
      },
    });
  };

  const handleToggleEpisode = (seasonNumber: number, episodeNumber: number) => {
    const next = toggleEpisodeInProgress(progress, seasonNumber, episodeNumber);
    persistProgress(next);
  };

  const handleToggleSeason = (season: ReleaseSeasonSummary) => {
    const count = season.airedEpisodesCount;
    if (count <= 0) return;
    const next = toggleSeasonInProgress(progress, season.seasonNumber, count);
    persistProgress(next);
  };

  if (seasons.length === 0) {
    return null;
  }

  return (
    <section className="space-y-3.5 rounded-[var(--radius-panel)] border border-border bg-muted/20 p-4">
      {/* Заголовок и сводка по сезонам */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="text-sm font-extrabold tracking-tight">
            {isRu ? 'Сезоны и серии' : 'Seasons & episodes'}
          </h3>
          <p className="text-xs font-semibold text-muted-foreground">
            {isRu
              ? `Вышло сезонов: ${airedSeasonsCount}${announcedSeasonsCount > 0 ? ` · Анонсировано: ${announcedSeasonsCount}` : ''}`
              : `Aired seasons: ${airedSeasonsCount}${announcedSeasonsCount > 0 ? ` · Announced: ${announcedSeasonsCount}` : ''}`}
          </p>
        </div>

        <div className="text-right text-xs font-extrabold">
          <span className="text-foreground">
            {summary.watchedTotal} / {airedEpisodesTotal || totalEpisodesAll || '?'}
          </span>
          <span className="ml-1.5 font-semibold text-muted-foreground">
            {isRu ? 'вышедших' : 'aired'}
          </span>
        </div>
      </div>

      {airedEpisodesTotal > 0 ? (
        <EpisodeProgressMeter
          watchedEpisodes={summary.watchedTotal}
          episodesAired={airedEpisodesTotal}
          totalEpisodes={totalEpisodesAll || airedEpisodesTotal}
        />
      ) : null}

      {/* Список сезонов */}
      <div className="divide-y divide-border rounded-[var(--radius-control)] border border-border bg-card">
        {seasons.map((season) => {
          const watchedInSeason = progress[String(season.seasonNumber)] ?? [];
          const watchedCount = watchedInSeason.length;
          const isAnnounced = season.status === 'announced' || season.airedEpisodesCount === 0;
          const allAiredWatched =
            !isAnnounced &&
            season.airedEpisodesCount > 0 &&
            watchedCount >= season.airedEpisodesCount;
          const isExpanded = expandedSeason === season.seasonNumber;

          const statusLabel =
            season.status === 'aired'
              ? isRu
                ? 'Вышел'
                : 'Aired'
              : season.status === 'airing'
                ? isRu
                  ? 'Идёт'
                  : 'Airing'
                : isRu
                  ? 'Анонсирован'
                  : 'Announced';

          return (
            <div key={season.seasonNumber} className="px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={isAnnounced}
                  onClick={() =>
                    setExpandedSeason((prev) =>
                      prev === season.seasonNumber ? null : season.seasonNumber,
                    )
                  }
                  className={cn(
                    'flex min-w-0 flex-1 items-center gap-2 text-left',
                    !isAnnounced && 'cursor-pointer hover:text-[var(--iris)]',
                    isAnnounced && 'cursor-default opacity-80',
                  )}
                >
                  {!isAnnounced ? (
                    <ChevronDown
                      className={cn(
                        'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
                        isExpanded && 'rotate-180 text-[var(--iris)]',
                      )}
                      aria-hidden
                    />
                  ) : (
                    <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  )}

                  <span className="truncate text-sm font-extrabold">
                    {isRu ? `Сезон ${season.seasonNumber}` : `Season ${season.seasonNumber}`}
                  </span>

                  <span
                    className={cn(
                      'rounded-[var(--radius-label)] px-2 py-0.5 text-[11px] font-bold',
                      season.status === 'aired'
                        ? 'bg-[var(--mint)]/15 text-[var(--mint)]'
                        : season.status === 'airing'
                          ? 'bg-[var(--iris)]/15 text-[var(--iris)]'
                          : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {statusLabel}
                    {isAnnounced && season.airDate ? ` · ${season.airDate.slice(0, 4)}` : ''}
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-2">
                  {!isAnnounced ? (
                    <>
                      <span className="text-xs font-bold text-muted-foreground">
                        {watchedCount} / {season.airedEpisodesCount}
                        {season.episodeCount > season.airedEpisodesCount
                          ? ` (${season.episodeCount})`
                          : ''}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant={allAiredWatched ? 'default' : 'secondary'}
                        disabled={update.isPending}
                        onClick={() => handleToggleSeason(season)}
                        className="h-8 gap-1 px-2.5 text-xs font-bold"
                      >
                        <CheckCheck className="h-3.5 w-3.5" aria-hidden />
                        <span>
                          {allAiredWatched
                            ? isRu
                              ? 'Просмотрен'
                              : 'Watched'
                            : isRu
                              ? 'Весь сезон'
                              : 'Whole season'}
                        </span>
                      </Button>
                    </>
                  ) : (
                    <span className="text-xs font-semibold text-muted-foreground">
                      {season.episodeCount > 0
                        ? `${season.episodeCount} ${isRu ? 'эп.' : 'ep.'}`
                        : isRu
                          ? 'Скоро'
                          : 'TBA'}
                    </span>
                  )}
                </div>
              </div>

              {isExpanded && !isAnnounced ? (
                <div className="mt-2 border-t border-border/60 pt-2">
                  <SeasonEpisodesGrid
                    tmdbId={item.tmdbId}
                    season={season}
                    watchedEpisodes={watchedInSeason}
                    disabled={update.isPending}
                    onToggleEpisode={(epNum) => handleToggleEpisode(season.seasonNumber, epNum)}
                  />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
