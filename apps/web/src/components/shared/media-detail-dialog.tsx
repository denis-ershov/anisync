'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Star } from 'lucide-react';

import { MediaArtwork } from '@/components/shared/media-artwork';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

type MediaDetailDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  originalTitle?: string | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  logoUrl?: string | null;
  kind?: 'anime' | 'movie' | 'show';
  rating?: number | string | null;
  badges?: string[];
  tags?: Array<string | number | null | undefined>;
  leftColumn: ReactNode;
  rightColumn?: ReactNode;
  fullWidthBottom?: ReactNode;
  footer?: ReactNode;
  className?: string;
};

/**
 * Единый каркас диалога подробностей медиатеки (`.mast` + `.columns` + `.foot`).
 * На мобильных (`< sm`) закрепляется снизу как bottom-sheet (`rounded-t-[var(--radius-dialog)]`).
 */
export function MediaDetailDialog({
  open,
  onOpenChange,
  title,
  originalTitle,
  posterUrl,
  backdropUrl,
  logoUrl,
  kind = 'anime',
  rating,
  badges = [],
  tags = [],
  leftColumn,
  rightColumn,
  fullWidthBottom,
  footer,
  className,
}: MediaDetailDialogProps) {
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [logoUrl]);

  const showLogo = Boolean(logoUrl && !logoFailed);
  const cleanTags = tags
    .map((item) => (item == null ? '' : String(item).trim()))
    .filter(Boolean);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'flex max-h-[92dvh] w-[min(904px,96vw)] max-w-none flex-col gap-0 overflow-hidden border-border bg-background p-0 shadow-[0_28px_120px_rgba(0,0,0,0.6)]',
          'max-sm:bottom-0 max-sm:top-auto max-sm:w-full max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-[var(--radius-dialog)]',
          className,
        )}
      >
        <div className="flex-1 overflow-y-auto overscroll-contain">
          {/* Hero-шапка .mast */}
          <div className="relative isolate flex min-h-[210px] items-end gap-4 px-5 pb-5 pt-12 text-white sm:min-h-[244px] sm:gap-6 sm:px-7 sm:pb-6">
            <div className="absolute inset-0 -z-10 overflow-hidden bg-[#141523]">
              <MediaArtwork
                posterUrl={posterUrl}
                backdropUrl={backdropUrl}
                preferWide
                kind={kind}
                imgClassName="object-[center_30%]"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-[linear-gradient(90deg,rgba(9,11,27,0.78),transparent_95%),linear-gradient(transparent_0%,rgba(9,10,25,0.45)_35%,rgba(13,14,25,0.95)_98%)]"
              />
            </div>

            {posterUrl ? (
              <div className="hidden aspect-[2/3] w-[96px] shrink-0 self-end overflow-hidden rounded-[var(--radius-control)] border border-white/25 shadow-[0_8px_26px_rgba(5,6,19,0.5)] sm:block md:w-[120px]">
                <MediaArtwork posterUrl={posterUrl} alt={title} kind={kind} />
              </div>
            ) : null}

            <div className="min-w-0 flex-1 drop-shadow-[0_1px_5px_rgba(9,9,20,0.55)]">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                {rating != null && String(rating) !== '' && Number(rating) > 0 ? (
                  <span className="inline-flex min-h-7 items-center gap-1 rounded-[var(--radius-label)] border border-white/20 bg-[#111322]/75 px-2.5 py-1 text-amber-300 backdrop-blur-md">
                    <Star className="h-3.5 w-3.5 fill-current" aria-hidden />
                    {typeof rating === 'number' ? rating.toFixed(1) : rating}
                  </span>
                ) : null}
                {badges.filter(Boolean).map((badge) => (
                  <span
                    key={badge}
                    className="inline-flex min-h-7 items-center rounded-[var(--radius-label)] border border-white/20 bg-[#111322]/75 px-2.5 py-1 text-white backdrop-blur-md"
                  >
                    {badge}
                  </span>
                ))}
              </div>

              {showLogo && logoUrl ? (
                <>
                  <DialogTitle className="sr-only">{title}</DialogTitle>
                  <div className="mt-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={logoUrl}
                      alt={title}
                      onError={() => setLogoFailed(true)}
                      className="max-h-[54px] max-w-[min(340px,85%)] w-auto object-contain object-left drop-shadow-[0_4px_14px_rgba(0,0,0,0.88)] sm:max-h-[68px]"
                    />
                  </div>
                  <DialogDescription className="mt-2 text-sm font-semibold text-white/90">
                    {title}
                    {originalTitle && originalTitle !== title ? (
                      <span className="font-normal text-white/70"> · {originalTitle}</span>
                    ) : null}
                  </DialogDescription>
                </>
              ) : (
                <>
                  <DialogTitle className="mt-3 text-2xl font-extrabold leading-[1.13] tracking-[-0.03em] text-white sm:text-3xl">
                    {title}
                  </DialogTitle>
                  {originalTitle && originalTitle !== title ? (
                    <DialogDescription className="mt-1 text-sm font-medium text-white/80">
                      {originalTitle}
                    </DialogDescription>
                  ) : (
                    <DialogDescription className="sr-only">{title}</DialogDescription>
                  )}
                </>
              )}

              {cleanTags.length > 0 ? (
                <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-white/90 sm:text-sm">
                  {cleanTags.map((tag, idx) => (
                    <span key={`${tag}-${idx}`} className="inline-flex items-center gap-2">
                      {idx > 0 ? <span className="text-white/50">·</span> : null}
                      <span>{tag}</span>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {/* Двухколоночный контент .columns */}
          <div className="grid grid-cols-1 items-start gap-5 p-4 sm:p-6 md:grid-cols-[1.16fr_1fr] md:gap-6">
            <div className="min-w-0 space-y-5">{leftColumn}</div>
            {rightColumn ? (
              <div className="min-w-0 space-y-4 rounded-[var(--radius-panel)] border border-border bg-card p-4 sm:p-5">
                {rightColumn}
              </div>
            ) : null}
            {fullWidthBottom ? (
              <div className="min-w-0 md:col-span-2">{fullWidthBottom}</div>
            ) : null}
          </div>
        </div>

        {/* Закреплённый футер .foot */}
        {footer ? (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-border bg-card px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-6">
            {footer}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
