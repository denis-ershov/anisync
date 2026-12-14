'use client';

import type { ReactNode } from 'react';

import { MediaArtwork } from '@/components/shared/media-artwork';
import { cn } from '@/lib/utils';

export type MediaCardMode = 'frames' | 'portraits';

type MediaCardProps = {
  title: string;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  kind?: 'anime' | 'movie' | 'show';
  mode?: MediaCardMode;
  stamp?: ReactNode;
  corner?: ReactNode;
  metaLine?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  onOpen?: () => void;
  openAriaLabel?: string;
  className?: string;
};

/**
 * Единая медиа-карточка AniSync:
 * - семантический `<article>` с `container: card / inline-size`;
 * - кнопка открытия `.artwork` не содержит вложенных ссылок или кнопок (угловые контролы вынесены рядом);
 * - поддерживает режим `frames` (`aspect-[1.55]`) и `portraits` (`aspect-[0.79]`).
 */
export function MediaCard({
  title,
  posterUrl,
  backdropUrl,
  kind = 'anime',
  mode = 'frames',
  stamp,
  corner,
  metaLine,
  children,
  footer,
  onOpen,
  openAriaLabel,
  className,
}: MediaCardProps) {
  const isFrames = mode === 'frames';

  return (
    <article
      className={cn(
        'anisync-card-container group relative flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-panel)] border border-border bg-card transition-all duration-200 hover:border-[var(--iris)]/70 hover:shadow-[0_10px_24px_rgba(4,4,10,0.28)] focus-within:border-[var(--iris)]/70',
        className,
      )}
    >
      <div
        className={cn(
          'relative w-full shrink-0 overflow-hidden bg-muted text-white',
          isFrames ? 'aspect-[1.55]' : 'aspect-[0.79]',
        )}
      >
        <button
          type="button"
          onClick={onOpen}
          disabled={!onOpen}
          aria-label={openAriaLabel || title}
          className={cn(
            'absolute inset-0 block h-full w-full p-0 text-left focus-visible:outline-offset-[-4px]',
            onOpen && 'cursor-pointer',
          )}
        >
          <MediaArtwork
            posterUrl={posterUrl}
            backdropUrl={backdropUrl}
            alt={title}
            preferWide={isFrames}
            kind={kind}
            imgClassName="group-hover:scale-[1.035]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(11,12,23,0.22),transparent_28%,rgba(9,10,22,0.08)_40%,rgba(11,10,21,0.9)_100%)]"
          />
          {stamp ? (
            <span className="pointer-events-none absolute left-2.5 top-2.5 z-[1] inline-flex min-h-7 items-center gap-1.5 rounded-[var(--radius-label)] border border-white/15 bg-[#0e101d]/85 px-2 py-1 text-xs font-bold leading-none text-white backdrop-blur-md">
              {stamp}
            </span>
          ) : null}
          <span className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] bg-gradient-to-t from-[#0b0a15]/75 to-transparent px-3.5 pb-3 pt-9">
            <strong className="line-clamp-2 block text-base font-extrabold leading-[1.18] tracking-[-0.025em] text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)] sm:text-lg">
              {title}
            </strong>
          </span>
        </button>

        {corner ? (
          <div className="absolute right-2 top-2 z-[2]">{corner}</div>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-3.5 sm:p-4">
        {metaLine ? (
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs font-semibold text-muted-foreground">
            {metaLine}
          </div>
        ) : null}

        {children}

        {footer ? (
          <div className="mt-auto flex items-center gap-2 pt-0.5">{footer}</div>
        ) : null}
      </div>
    </article>
  );
}

type MediaRowProps = {
  title: string;
  subtitle?: ReactNode;
  posterUrl?: string | null;
  kind?: 'anime' | 'movie' | 'show';
  stat?: ReactNode;
  actions?: ReactNode;
  onOpen?: () => void;
  className?: string;
};

/**
 * Единая строка для режима «Список» (`.row`).
 */
export function MediaRow({
  title,
  subtitle,
  posterUrl,
  kind = 'anime',
  stat,
  actions,
  onOpen,
  className,
}: MediaRowProps) {
  return (
    <article
      className={cn(
        'flex flex-col gap-3 border-t border-border py-3.5 first:border-t-0 sm:flex-row sm:items-center sm:gap-5',
        className,
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        disabled={!onOpen}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-3.5 text-left',
          onOpen && 'cursor-pointer hover:text-[var(--iris)]',
        )}
      >
        <div className="h-[74px] w-[54px] shrink-0 overflow-hidden rounded-[var(--radius-label)] bg-muted">
          <MediaArtwork posterUrl={posterUrl} alt={title} kind={kind} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-sm font-extrabold leading-snug text-foreground sm:text-base">
            {title}
          </div>
          {subtitle ? (
            <div className="mt-1 truncate text-xs font-medium text-muted-foreground">
              {subtitle}
            </div>
          ) : null}
        </div>
      </button>

      {stat ? (
        <div className="w-full text-xs text-muted-foreground sm:w-56 sm:shrink-0">
          {stat}
        </div>
      ) : null}

      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </article>
  );
}
