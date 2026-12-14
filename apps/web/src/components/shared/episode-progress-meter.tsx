'use client';

import { useLocale } from 'next-intl';
import type { CSSProperties } from 'react';

import {
  getAnimeEpisodeProgressMeta,
  type AnimeEpisodeProgressState,
} from '@/lib/anime-episodes';
import { cn } from '@/lib/utils';

export const PROGRESS_STATE_COLORS: Record<AnimeEpisodeProgressState, string> = {
  completed: '#42c894',
  ahead: '#f2b84b',
  finale_ready: '#a789ff',
  penultimate: '#e381ed',
  binge_behind: '#fa9455',
  one_ready: '#54bafa',
  caught_up: '#44c7be',
  not_aired: '#9296a6',
  unknown: '#9294ff',
};

type EpisodeProgressMeterProps = {
  watchedEpisodes: number;
  totalEpisodes: number;
  episodesAired?: number | null;
  status?: string | null;
  heightClassName?: string;
  className?: string;
  ariaLabel?: string;
};

/**
 * Гибридный прогресс-бар на 9 семантических состояний:
 * - при `totalEpisodes` от 1 до 26 рендерит сегменты (каждая серия = отдельный штрих),
 * - при `totalEpisodes > 26` или `0` (неизвестно) рендерит плавную двухслойную полосу.
 */
export function EpisodeProgressMeter({
  watchedEpisodes,
  totalEpisodes,
  episodesAired,
  status,
  heightClassName = 'h-[5px]',
  className,
  ariaLabel,
}: EpisodeProgressMeterProps) {
  const locale = useLocale();
  const meta = getAnimeEpisodeProgressMeta({
    watchedEpisodes,
    totalEpisodes,
    episodesAired,
    status,
  });

  const color = PROGRESS_STATE_COLORS[meta.state];
  const total = Number.isFinite(totalEpisodes) && totalEpisodes > 0 ? Math.floor(totalEpisodes) : 0;
  const watched = Math.max(0, Math.floor(watchedEpisodes || 0));
  const aired = meta.airedEpisodes ?? 0;
  const isContinuous = total === 0 || total > 26;

  const defaultLabel = `${watched} / ${total || '?'} (${locale === 'ru' ? 'вышло' : 'aired'}: ${meta.airedEpisodes ?? '—'})`;

  if (isContinuous) {
    const seenPct = Math.min(100, Math.max(0, meta.watchedPercent));
    const airedPct = Math.min(100, Math.max(seenPct, meta.airedPercent ?? seenPct));

    const style: CSSProperties = {
      background: `linear-gradient(to right, ${color} ${seenPct}%, color-mix(in srgb, ${color} 45%, hsl(var(--card))) ${seenPct}% ${airedPct}%, hsl(var(--border)) ${airedPct}%)`,
    };

    return (
      <div
        role="img"
        aria-label={ariaLabel || defaultLabel}
        title={ariaLabel || defaultLabel}
        data-state={meta.state}
        className={cn('w-full rounded-[2px]', heightClassName, className)}
        style={style}
      />
    );
  }

  return (
    <div
      role="img"
      aria-label={ariaLabel || defaultLabel}
      title={ariaLabel || defaultLabel}
      data-state={meta.state}
      className={cn('flex w-full gap-[3px]', heightClassName, className)}
    >
      {Array.from({ length: total }, (_, idx) => {
        const isDone = idx < watched;
        const isReady = !isDone && idx < aired;
        return (
          <i
            key={idx}
            className="flex-1 rounded-[2px]"
            style={{
              backgroundColor: isDone
                ? color
                : isReady
                  ? `color-mix(in srgb, ${color} 45%, hsl(var(--card)))`
                  : 'hsl(var(--border))',
            }}
          />
        );
      })}
    </div>
  );
}
