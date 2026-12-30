'use client';

import type { ReactNode } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  GalleryHorizontal,
  LayoutGrid,
  List,
  Lock,
  PanelsTopLeft,
  RefreshCw,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Link } from '@/navigation';

export type CatalogViewMode = 'focus' | 'list' | 'frames' | 'portraits';

export function PageHeading({
  title,
  subtitle,
  actions,
  className,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-2 py-3 sm:gap-3 sm:py-5', className)}>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="text-xl font-extrabold tracking-[-0.04em] text-foreground sm:text-3xl">
          {title}
        </h1>
        {subtitle ? (
          <span className="text-sm font-medium text-muted-foreground">{subtitle}</span>
        ) : null}
      </div>
      {actions ? <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SubNav({
  items,
  className,
}: {
  items: Array<{ href: string; label: string; active: boolean }>;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'mt-3 flex flex-wrap items-center gap-1.5 border-b border-border pb-3',
        className,
      )}
    >
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center rounded-[var(--radius-control)] px-3.5 text-sm font-bold transition-colors',
            item.active
              ? 'bg-accent text-[var(--iris)]'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          {item.label}
        </Link>
      ))}
    </div>
  );
}

const VIEW_MODE_META: Record<CatalogViewMode, { icon: typeof LayoutGrid }> = {
  focus: { icon: PanelsTopLeft },
  list: { icon: List },
  frames: { icon: LayoutGrid },
  portraits: { icon: GalleryHorizontal },
};

export function ViewModeSwitch({
  value,
  onChange,
  modes = ['frames', 'portraits', 'list'],
  labels,
  ariaLabel = 'View mode',
}: {
  value: CatalogViewMode;
  onChange: (mode: CatalogViewMode) => void;
  modes?: CatalogViewMode[];
  labels: Record<CatalogViewMode, string>;
  ariaLabel?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex items-center gap-0.5 rounded-[var(--radius-control)] border border-border bg-card p-1"
    >
      {modes.map((mode) => {
        const Icon = VIEW_MODE_META[mode].icon;
        const active = value === mode;
        return (
          <button
            key={mode}
            type="button"
            aria-pressed={active}
            aria-label={labels[mode]}
            title={labels[mode]}
            onClick={() => onChange(mode)}
            className={cn(
              'inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] transition-colors',
              active
                ? 'bg-accent text-[var(--iris)]'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <Icon className="h-[18px] w-[18px]" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

export type SourceChipTone = 'iris' | 'imdb' | 'tmdb' | 'trakt' | 'letterboxd' | 'kinopoisk';

const SOURCE_CHIP_TONE_CLASSES: Record<SourceChipTone, string> = {
  iris: 'bg-[var(--iris)]/12 text-[var(--iris)] hover:bg-[var(--iris)]/22',
  imdb: 'bg-amber-400/15 text-amber-500 hover:bg-amber-400/25 dark:text-amber-300',
  tmdb: 'bg-sky-400/15 text-sky-600 hover:bg-sky-400/25 dark:text-sky-300',
  trakt: 'bg-rose-500/15 text-rose-600 hover:bg-rose-500/25 dark:text-rose-300',
  letterboxd: 'bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25 dark:text-emerald-300',
  kinopoisk: 'bg-orange-500/14 text-orange-600 hover:bg-orange-500/22 dark:text-orange-300',
};

export function SourceChip({
  href,
  label,
  title,
  tone = 'iris',
  className,
}: {
  href: string;
  label: string;
  title?: string;
  tone?: SourceChipTone;
  className?: string;
}) {
  return (
    <a
      href={href}
      title={title}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'inline-flex min-h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] px-2.5 text-xs font-bold transition-colors',
        SOURCE_CHIP_TONE_CLASSES[tone],
        className,
      )}
    >
      <span>{label}</span>
      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
    </a>
  );
}

export function StateBlock({
  variant,
  title,
  description,
  actionLabel,
  onAction,
  skeletonCount = 8,
  className,
}: {
  variant: 'loading-deck' | 'loading-rows' | 'loading-hero' | 'empty' | 'error' | 'degraded' | 'forbidden';
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  skeletonCount?: number;
  className?: string;
}) {
  if (variant === 'loading-deck') {
    return (
      <div
        aria-busy="true"
        aria-label={title || 'Loading'}
        className={cn(
          'grid grid-cols-2 gap-3.5 sm:gap-4 md:grid-cols-3 lg:grid-cols-4',
          className,
        )}
      >
        {Array.from({ length: skeletonCount }, (_, i) => (
          <div key={i} className="anisync-bone aspect-[1/1.08]" />
        ))}
      </div>
    );
  }

  if (variant === 'loading-rows') {
    return (
      <div aria-busy="true" aria-label={title || 'Loading'} className={cn('space-y-3', className)}>
        {Array.from({ length: Math.min(skeletonCount, 6) }, (_, i) => (
          <div key={i} className="anisync-bone h-20 w-full" />
        ))}
      </div>
    );
  }

  if (variant === 'loading-hero') {
    return (
      <div
        aria-busy="true"
        aria-label={title || 'Loading'}
        className={cn('grid grid-cols-1 gap-5 lg:grid-cols-[1.95fr_1fr]', className)}
      >
        <div className="anisync-bone min-h-[340px]" />
        <div className="space-y-3">
          <div className="anisync-bone h-[74px]" />
          <div className="anisync-bone h-[74px]" />
          <div className="anisync-bone h-[74px]" />
          <div className="anisync-bone h-[74px]" />
        </div>
      </div>
    );
  }

  if (variant === 'degraded') {
    return (
      <div
        role="alert"
        className={cn(
          'mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border-l-[3px] border-amber-400 bg-amber-400/10 px-4 py-2.5 text-sm',
          className,
        )}
      >
        <div className="flex items-center gap-2 font-medium">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden />
          <span>{title}</span>
        </div>
        {onAction && actionLabel ? (
          <Button type="button" variant="secondary" size="sm" onClick={onAction} className="min-h-9 gap-1.5">
            <RefreshCw className="h-3.5 w-3.5" />
            {actionLabel}
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-[var(--radius-panel)] border border-dashed border-border bg-card/50 px-6 py-12 text-center',
        className,
      )}
    >
      {variant === 'forbidden' ? (
        <Lock className="h-8 w-8 text-muted-foreground" aria-hidden />
      ) : variant === 'error' ? (
        <AlertTriangle className="h-8 w-8 text-destructive" aria-hidden />
      ) : null}
      {title ? <h3 className="text-lg font-extrabold tracking-tight">{title}</h3> : null}
      {description ? (
        <p className="max-w-md text-sm text-muted-foreground">{description}</p>
      ) : null}
      {onAction && actionLabel ? (
        <Button type="button" variant="secondary" onClick={onAction} className="mt-1 min-h-11 gap-2 font-bold">
          {variant === 'error' ? <RefreshCw className="h-4 w-4" /> : null}
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
