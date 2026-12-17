'use client';

import { Film, Gamepad2, Tv } from 'lucide-react';

import { cn } from '@/lib/utils';

type MediaArtworkProps = {
  posterUrl?: string | null;
  backdropUrl?: string | null;
  alt?: string;
  preferWide?: boolean;
  kind?: 'anime' | 'movie' | 'show' | 'game';
  className?: string;
  imgClassName?: string;
};

/**
 * Универсальная обложка медиа-элемента.
 * В режиме `preferWide`:
 * - если есть чистый `backdropUrl`, показывает его с `object-cover`;
 * - если есть только вертикальный `posterUrl`, использует `.fallback` из демо:
 *   размытая подложка (`blur-md brightness-60 scale-125`) + чёткий постер `object-contain` по центру.
 */
export function MediaArtwork({
  posterUrl,
  backdropUrl,
  alt = '',
  preferWide = false,
  kind = 'anime',
  className,
  imgClassName,
}: MediaArtworkProps) {
  const wideSrc = preferWide ? backdropUrl : null;
  const fallbackPoster = posterUrl || backdropUrl;

  if (!wideSrc && !fallbackPoster) {
    return (
      <div
        className={cn(
          'flex h-full w-full items-center justify-center bg-muted text-muted-foreground',
          className,
        )}
      >
        {kind === 'movie' ? (
          <Film className="h-9 w-9 opacity-60" aria-hidden />
        ) : kind === 'game' ? (
          <Gamepad2 className="h-9 w-9 opacity-60" aria-hidden />
        ) : (
          <Tv className="h-9 w-9 opacity-60" aria-hidden />
        )}
      </div>
    );
  }

  if (preferWide && !wideSrc && fallbackPoster) {
    return (
      <span className={cn('relative block h-full w-full overflow-hidden bg-muted', className)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={fallbackPoster}
          alt=""
          aria-hidden="true"
          loading="lazy"
          className="absolute inset-0 h-full w-full scale-125 object-cover blur-md brightness-[0.58]"
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={fallbackPoster}
          alt={alt}
          loading="lazy"
          className={cn(
            'relative z-[1] h-full w-full object-contain object-center transition-transform duration-200',
            imgClassName,
          )}
        />
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={wideSrc || fallbackPoster || ''}
      alt={alt}
      loading="lazy"
      className={cn(
        'h-full w-full object-cover object-[50%_32%] transition-transform duration-200',
        imgClassName,
      )}
    />
  );
}
