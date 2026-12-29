'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { MediaArtwork } from '@/components/shared/media-artwork';
import {
  useMediaVisuals,
  type UseCleanBackdropInput,
} from '@/components/shared/use-clean-backdrop';
import { cn } from '@/lib/utils';

export type MediaCardMode = 'frames' | 'portraits';

type MediaCardProps = {
  title: string;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  logoUrl?: string | null;
  /**
   * Опциональные параметры для автоматической ленивой подгрузки чистого TMDB backdrop
   * в режиме «Кадры» (`frames`), когда `backdropUrl` ещё не задан.
   */
  backdropQuery?: Omit<UseCleanBackdropInput, 'enabled' | 'existingBackdropUrl'>;
  kind?: 'anime' | 'movie' | 'show' | 'game';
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
 * - поддерживает режим `frames` (`aspect-[1.55]`) и `portraits` (`aspect-[0.79]`);
 * - Вариант A для длинных названий: строгий `line-clamp-2` (без конфликтующего `block`) +
 *   нативный `title` и кастомный hover-тултип с полным названием.
 */
export function MediaCard({
  title,
  posterUrl,
  backdropUrl,
  logoUrl,
  backdropQuery,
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
  const cardRef = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  const shouldLazyResolveVisuals = Boolean(isFrames && backdropQuery && (!backdropUrl || !logoUrl));

  useEffect(() => {
    if (!shouldLazyResolveVisuals || inView) return;
    const node = cardRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '220px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [shouldLazyResolveVisuals, inView]);

  const visuals = useMediaVisuals({
    enabled: shouldLazyResolveVisuals && inView,
    existingBackdropUrl: backdropUrl,
    tmdbId: backdropQuery?.tmdbId,
    malId: backdropQuery?.malId,
    mediaType: backdropQuery?.mediaType ?? (kind === 'movie' ? 'movie' : 'tv'),
    title: backdropQuery?.title,
    altTitle: backdropQuery?.altTitle,
    year: backdropQuery?.year,
    isAnime: backdropQuery?.isAnime ?? kind === 'anime',
    fetchLogo: isFrames && !logoUrl && kind !== 'game',
  });

  const effectiveBackdrop = backdropUrl || visuals.backdropUrl;
  const effectiveLogo = logoUrl || (visuals.isCleanBackdrop ? visuals.logoUrl : null);

  useEffect(() => {
    setLogoFailed(false);
  }, [effectiveLogo]);

  const showLogo = Boolean(isFrames && effectiveLogo && !logoFailed);
  const safeTitle = typeof title === 'string' ? title : '';
  const isLongTitle = safeTitle.length > 34;

  return (
    <article
      ref={cardRef}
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
          title={safeTitle}
          aria-label={openAriaLabel || safeTitle}
          className={cn(
            'group/art absolute inset-0 block h-full w-full p-0 text-left focus-visible:outline-offset-[-4px]',
            onOpen && 'cursor-pointer',
          )}
        >
          <MediaArtwork
            posterUrl={posterUrl}
            backdropUrl={effectiveBackdrop}
            alt={safeTitle}
            preferWide={isFrames}
            kind={kind}
            imgClassName="group-hover:scale-[1.035]"
          />
          <span
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-0',
              showLogo
                ? 'bg-[linear-gradient(180deg,rgba(11,12,23,0.26),transparent_28%,rgba(9,10,22,0.12)_48%,rgba(11,10,21,0.88)_100%)]'
                : 'bg-[linear-gradient(180deg,rgba(11,12,23,0.32),transparent_36%,transparent_72%,rgba(11,10,21,0.28)_100%)]',
            )}
          />
          {stamp ? (
            <span className="pointer-events-none absolute left-2.5 top-2.5 z-[1] inline-flex min-h-7 max-w-[calc(100%-64px)] items-center gap-1.5 truncate rounded-[var(--radius-label)] border border-white/15 bg-[#0e101d]/85 px-2 py-1 text-xs font-bold leading-none text-white backdrop-blur-md">
              {stamp}
            </span>
          ) : null}

          {showLogo && effectiveLogo ? (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] flex items-end px-3.5 pb-3 pt-10">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={effectiveLogo}
                alt={safeTitle}
                loading="lazy"
                decoding="async"
                onError={() => setLogoFailed(true)}
                className="max-h-[46px] max-w-[78%] w-auto object-contain object-left drop-shadow-[0_3px_10px_rgba(0,0,0,0.92)] sm:max-h-[54px]"
              />
            </span>
          ) : null}
        </button>

        {corner ? (
          <div className="absolute right-2 top-2 z-[2]">{corner}</div>
        ) : null}
      </div>

      <div className="media-body flex min-w-0 flex-1 flex-col gap-2.5 p-3.5 sm:p-4">
        <div className="group/title relative min-w-0">
          {onOpen ? (
            <button
              type="button"
              onClick={onOpen}
              title={safeTitle}
              className="block w-full cursor-pointer text-left text-[15px] font-extrabold leading-[1.25] tracking-[-0.02em] text-foreground transition-colors hover:text-[var(--iris)] focus-visible:outline-offset-2 sm:text-[16px]"
            >
              <span className="line-clamp-2">{safeTitle}</span>
            </button>
          ) : (
            <strong
              title={safeTitle}
              className="line-clamp-2 block text-[15px] font-extrabold leading-[1.25] tracking-[-0.02em] text-foreground sm:text-[16px]"
            >
              {safeTitle}
            </strong>
          )}
          {isLongTitle ? (
            <span
              role="tooltip"
              className="pointer-events-none absolute inset-x-0 bottom-full z-[4] mb-1.5 translate-y-1 rounded-[var(--radius-label)] border border-white/15 bg-[#0e101d]/95 px-3 py-2 text-xs font-bold leading-snug text-white opacity-0 shadow-xl backdrop-blur-md transition-all duration-150 group-hover/title:translate-y-0 group-hover/title:opacity-100 group-focus-within/title:translate-y-0 group-focus-within/title:opacity-100"
            >
              {safeTitle}
            </span>
          ) : null}
        </div>

        {metaLine ? (
          <div className="flex min-w-0 flex-nowrap items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
            {metaLine}
          </div>
        ) : null}

        {children}

        {footer ? (
          <div className="media-actions mt-auto flex min-w-0 flex-wrap items-center gap-2 pt-0.5">{footer}</div>
        ) : null}
      </div>
    </article>
  );
}

type MediaRowProps = {
  title: string;
  subtitle?: ReactNode;
  posterUrl?: string | null;
  kind?: 'anime' | 'movie' | 'show' | 'game';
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
        title={title}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-3.5 text-left',
          onOpen && 'cursor-pointer hover:text-[var(--iris)]',
        )}
      >
        <div className="h-[74px] w-[54px] shrink-0 overflow-hidden rounded-[var(--radius-label)] bg-muted">
          <MediaArtwork posterUrl={posterUrl} alt={title} kind={kind} />
        </div>
        <div className="min-w-0 flex-1">
          <div
            title={title}
            className="line-clamp-2 text-sm font-extrabold leading-snug text-foreground sm:text-base"
          >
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
        <div className="w-full text-xs text-muted-foreground sm:w-1/4 sm:shrink-0">
          {stat}
        </div>
      ) : null}

      {actions ? (
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:max-w-[42%]">{actions}</div>
      ) : null}
    </article>
  );
}
