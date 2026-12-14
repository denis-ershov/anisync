'use client';

import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Skeleton } from '@/components/ui/skeleton';
import { useTorrentHealth } from '@/lib/torrents/hooks';
import { cn } from '@/lib/utils';

export function TorrentsHealthBanner() {
  const t = useTranslations('Torrents');
  const { data, isLoading, error } = useTorrentHealth();

  if (isLoading) {
    return <Skeleton className="h-12 w-full rounded-[var(--radius-panel)]" />;
  }

  if (error || !data) {
    return (
      <div className="flex flex-wrap items-center gap-2.5 rounded-[var(--radius-panel)] border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
        <b className="font-bold">{t('health.unavailable')}</b>
      </div>
    );
  }

  const allOk = data.dbOk && data.prowlarrOk !== false && data.telegramOk !== false;
  const services = [
    { label: t('health.db'), ok: data.dbOk },
    { label: t('health.prowlarr'), ok: data.prowlarrOk },
    { label: t('health.telegram'), ok: data.telegramOk },
  ];

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[var(--radius-panel)] border px-4 py-3 text-sm',
        allOk
          ? 'border-[var(--mint)]/30 bg-[var(--mint)]/5'
          : 'border-amber-500/35 bg-amber-500/5',
      )}
    >
      {allOk ? (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--mint)]" aria-hidden />
      ) : (
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden />
      )}
      <b className="font-extrabold text-foreground">{t('health.title')}</b>
      <span className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground sm:text-sm">
        {services.map((svc, idx) => (
          <span key={svc.label} className="inline-flex items-center gap-1.5">
            {idx > 0 ? <span aria-hidden>·</span> : null}
            <span
              aria-hidden
              className={cn(
                'inline-block h-1.5 w-1.5 rounded-full',
                svc.ok === null
                  ? 'bg-muted-foreground/40'
                  : svc.ok
                    ? 'bg-[var(--mint)]'
                    : 'bg-destructive',
              )}
            />
            {svc.label}
          </span>
        ))}
      </span>
      {data.enabledItems !== null && data.totalItems !== null ? (
        <strong className="ml-auto text-xs font-extrabold text-foreground sm:text-sm">
          {t('health.tracking', { enabled: data.enabledItems, total: data.totalItems })}
        </strong>
      ) : null}
    </div>
  );
}
