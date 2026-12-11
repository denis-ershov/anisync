'use client';

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Flag,
  Flame,
  Layers,
  Sparkles,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import {
  getAnimeEpisodeProgressMeta,
  type AnimeEpisodeProgressState,
} from '@/lib/anime-episodes';
import { cn } from '@/lib/utils';

type StateTheme = {
  fill: string;
  airedBuffer: string;
  chip: string;
  Icon: React.ComponentType<{ className?: string }>;
};

const STATE_THEMES: Record<AnimeEpisodeProgressState, StateTheme> = {
  completed: {
    fill: 'bg-emerald-500',
    airedBuffer: 'bg-emerald-500/25',
    chip: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
    Icon: CheckCircle2,
  },
  ahead: {
    fill: 'bg-amber-500',
    airedBuffer: 'bg-amber-500/25',
    chip: 'border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300',
    Icon: AlertTriangle,
  },
  finale_ready: {
    fill: 'bg-violet-500',
    airedBuffer: 'bg-violet-500/35',
    chip: 'border-violet-500/35 bg-violet-500/15 text-violet-700 dark:text-violet-300',
    Icon: Flag,
  },
  penultimate: {
    fill: 'bg-fuchsia-500',
    airedBuffer: 'bg-fuchsia-500/35',
    chip: 'border-fuchsia-500/35 bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300',
    Icon: Flame,
  },
  binge_behind: {
    fill: 'bg-orange-500',
    airedBuffer: 'bg-orange-500/35',
    chip: 'border-orange-500/35 bg-orange-500/15 text-orange-700 dark:text-orange-300',
    Icon: Layers,
  },
  one_ready: {
    fill: 'bg-sky-500',
    airedBuffer: 'bg-sky-500/35',
    chip: 'border-sky-500/30 bg-sky-500/12 text-sky-700 dark:text-sky-300',
    Icon: Sparkles,
  },
  caught_up: {
    fill: 'bg-teal-500',
    airedBuffer: 'bg-teal-500/25',
    chip: 'border-teal-500/30 bg-teal-500/12 text-teal-700 dark:text-teal-300',
    Icon: Check,
  },
  not_aired: {
    fill: 'bg-muted-foreground/45',
    airedBuffer: 'bg-muted-foreground/20',
    chip: 'border-border bg-muted/60 text-muted-foreground',
    Icon: Clock,
  },
  unknown: {
    fill: 'bg-primary',
    airedBuffer: 'bg-primary/25',
    chip: 'border-border bg-muted/50 text-muted-foreground',
    Icon: Clock,
  },
};

export interface AnimeEpisodeProgressBarProps {
  watchedEpisodes: number;
  totalEpisodes: number;
  episodesAired?: number | null;
  status?: string | null;
  variant?: 'compact' | 'detailed';
  className?: string;
}

export function AnimeEpisodeProgressBar({
  watchedEpisodes,
  totalEpisodes,
  episodesAired,
  status,
  variant = 'compact',
  className,
}: AnimeEpisodeProgressBarProps) {
  const t = useTranslations('EpisodeProgress');
  const meta = getAnimeEpisodeProgressMeta({
    watchedEpisodes,
    totalEpisodes,
    episodesAired,
    status,
  });
  const theme = STATE_THEMES[meta.state];
  const Icon = theme.Icon;

  const totalLabel = totalEpisodes > 0 ? String(totalEpisodes) : '?';
  const airedLabel =
    meta.airedEpisodes != null
      ? totalEpisodes > 0
        ? t('airedOfTotal', { aired: meta.airedEpisodes, total: totalEpisodes })
        : t('airedOnly', { aired: meta.airedEpisodes })
      : null;

  let stateLabel: string | null = null;
  switch (meta.state) {
    case 'completed':
      stateLabel = t('states.completed');
      break;
    case 'ahead':
      stateLabel = t('states.ahead', { aired: meta.airedEpisodes ?? 0 });
      break;
    case 'finale_ready':
      stateLabel = t('states.finaleReady', { count: meta.unwatchedAired });
      break;
    case 'penultimate':
      stateLabel = t('states.penultimate', { count: meta.unwatchedAired });
      break;
    case 'binge_behind':
      stateLabel = t('states.bingeBehind', { count: meta.unwatchedAired });
      break;
    case 'one_ready':
      stateLabel = t('states.oneReady');
      break;
    case 'caught_up':
      stateLabel = t('states.caughtUp');
      break;
    case 'not_aired':
      stateLabel = t('states.notAired');
      break;
    default:
      stateLabel = null;
  }

  const ariaValueText =
    meta.airedEpisodes != null
      ? t('ariaWithAired', {
          watched: watchedEpisodes,
          total: totalLabel,
          aired: meta.airedEpisodes,
        })
      : t('ariaSimple', {
          watched: watchedEpisodes,
          total: totalLabel,
        });

  const showAiredMarker =
    meta.airedPercent != null &&
    meta.airedPercent > meta.watchedPercent &&
    meta.airedPercent < 100;

  return (
    <div className={cn('w-full space-y-1.5', className)}>
      {variant === 'detailed' && (airedLabel || stateLabel) ? (
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
          {airedLabel ? <span className="text-muted-foreground">{airedLabel}</span> : <span />}
          {stateLabel ? (
            <span
              className={cn(
                'inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
                theme.chip,
              )}
            >
              <Icon className="h-3 w-3 shrink-0" aria-hidden />
              <span className="truncate">{stateLabel}</span>
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Семантический двуслойный прогресс-бар (вышедшие + просмотренные серии) */}
      <div
        className={cn(
          'relative w-full overflow-hidden rounded-full bg-secondary/80 shadow-[inset_0_1px_2px_rgb(0_0_0/0.15)]',
          variant === 'detailed' ? 'h-2' : 'h-1.5',
        )}
        role="progressbar"
        aria-label={t('ariaLabel')}
        aria-valuetext={ariaValueText}
        aria-valuenow={watchedEpisodes}
        aria-valuemin={0}
        aria-valuemax={totalEpisodes > 0 ? totalEpisodes : Math.max(meta.airedEpisodes ?? 0, watchedEpisodes, 1)}
      >
        {meta.airedPercent != null && meta.airedPercent > 0 ? (
          <div
            className={cn(
              'absolute inset-y-0 left-0 rounded-full transition-[width] duration-300 motion-reduce:transition-none',
              theme.airedBuffer,
            )}
            style={{ width: `${meta.airedPercent}%` }}
          />
        ) : null}
        {meta.watchedPercent > 0 ? (
          <div
            className={cn(
              'absolute inset-y-0 left-0 rounded-full transition-[width] duration-300 motion-reduce:transition-none',
              theme.fill,
            )}
            style={{ width: `${meta.watchedPercent}%` }}
          />
        ) : null}
        {showAiredMarker ? (
          <div
            className="absolute inset-y-0 w-0.5 bg-foreground/45"
            style={{ left: `calc(${meta.airedPercent}% - 1px)` }}
            aria-hidden
          />
        ) : null}
      </div>

      {variant === 'compact' && (stateLabel || airedLabel) ? (
        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
          {stateLabel ? (
            <span
              className={cn(
                'inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 font-medium leading-tight whitespace-nowrap',
                theme.chip,
              )}
            >
              <Icon className="h-3 w-3 shrink-0" aria-hidden />
              <span className="truncate">{stateLabel}</span>
            </span>
          ) : null}
          {airedLabel && meta.state !== 'ahead' && meta.state !== 'not_aired' ? (
            <span className="text-[11px] text-muted-foreground whitespace-nowrap">{airedLabel}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
