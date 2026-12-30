'use client';

import { useQuery } from '@tanstack/react-query';
import { ExternalLink, ShieldCheck, Tv } from 'lucide-react';

import type {
  AnimeLicensingInfo,
  StreamingPlatformTone,
} from '@/lib/integrations/anime-licensing';
import { cn } from '@/lib/utils';

const STREAMING_TONE_CLASSES: Record<StreamingPlatformTone, string> = {
  kinopoisk:
    'border-orange-500/25 bg-orange-500/12 text-orange-600 hover:bg-orange-500/20 dark:text-orange-300',
  amediateka:
    'border-violet-500/25 bg-violet-500/12 text-violet-600 hover:bg-violet-500/20 dark:text-violet-300',
  deep:
    'border-indigo-500/25 bg-indigo-500/12 text-indigo-600 hover:bg-indigo-500/20 dark:text-indigo-300',
  ivi:
    'border-rose-500/25 bg-rose-500/12 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300',
  okko:
    'border-purple-500/25 bg-purple-500/12 text-purple-600 hover:bg-purple-500/20 dark:text-purple-300',
  wink:
    'border-amber-500/25 bg-amber-500/12 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300',
  kion:
    'border-red-500/25 bg-red-500/12 text-red-600 hover:bg-red-500/20 dark:text-red-300',
  start:
    'border-red-500/25 bg-red-500/12 text-red-600 hover:bg-red-500/20 dark:text-red-300',
  crunchyroll:
    'border-orange-500/25 bg-orange-500/12 text-orange-600 hover:bg-orange-500/20 dark:text-orange-300',
  netflix:
    'border-red-500/25 bg-red-500/12 text-red-600 hover:bg-red-500/20 dark:text-red-300',
  blue:
    'border-sky-500/25 bg-sky-500/12 text-sky-600 hover:bg-sky-500/20 dark:text-sky-300',
  emerald:
    'border-emerald-500/25 bg-emerald-500/12 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-300',
  red:
    'border-red-500/25 bg-red-500/12 text-red-600 hover:bg-red-500/20 dark:text-red-300',
  default:
    'border-border bg-background/80 text-foreground hover:bg-accent',
};

export function useAnimeLicensing({
  enabled,
  malId,
  anilistId,
}: {
  enabled: boolean;
  malId?: number | null;
  anilistId?: number | null;
}) {
  const validMalId = malId != null && Number.isFinite(malId) && malId > 0 ? Math.trunc(malId) : null;
  const validAnilistId =
    anilistId != null && Number.isFinite(anilistId) && anilistId > 0 ? Math.trunc(anilistId) : null;

  return useQuery<AnimeLicensingInfo | null>({
    queryKey: ['anime-licensing', validMalId, validAnilistId],
    enabled: enabled && Boolean(validMalId || validAnilistId),
    staleTime: 60 * 60 * 1000, // 1 hour
    gcTime: 6 * 60 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (validMalId) params.set('malId', String(validMalId));
      if (validAnilistId) params.set('anilistId', String(validAnilistId));
      const res = await fetch(`/api/anime/licensing?${params.toString()}`);
      if (!res.ok) return null;
      return (await res.json()) as AnimeLicensingInfo;
    },
  });
}

export function AnimeLicensingSection({
  info,
  currentTitle,
  locale,
}: {
  info: AnimeLicensingInfo | null | undefined;
  currentTitle?: string | null;
  locale: string;
}) {
  if (!info) return null;
  const hasLicensors = info.licensors.length > 0;
  const hasStreaming = info.streamingLinks.length > 0;
  if (!hasLicensors && !hasStreaming) return null;

  const isRu = locale === 'ru';
  const showOfficialName =
    Boolean(info.licenseNameRu) &&
    info.licenseNameRu!.trim().toLowerCase() !== (currentTitle || '').trim().toLowerCase();

  return (
    <section
      aria-label={isRu ? 'Лицензия и просмотр' : 'Licensing & Streaming'}
      className="space-y-3 rounded-[var(--radius-panel)] border border-border bg-muted/25 p-3.5 sm:p-4"
    >
      {hasLicensors ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--iris)]" aria-hidden />
              <span>{isRu ? 'Лицензировано' : 'Licensed by'}</span>
            </h3>
            {showOfficialName ? (
              <span className="min-w-0 truncate text-[11px] font-semibold text-muted-foreground">
                {isRu ? 'В РФ:' : 'RU title:'}{' '}
                <strong className="font-bold text-foreground">{info.licenseNameRu}</strong>
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {info.licensors.map((licensor) => (
              <span
                key={licensor}
                className="inline-flex min-h-7 items-center rounded-[var(--radius-label)] border border-border bg-background/85 px-2.5 py-0.5 text-xs font-bold text-foreground"
              >
                {licensor}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {hasStreaming ? (
        <div className={cn('space-y-2', hasLicensors && 'border-t border-border/70 pt-3')}>
          <h3 className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            <Tv className="h-3.5 w-3.5 shrink-0 text-[var(--mint)]" aria-hidden />
            <span>{isRu ? 'Где смотреть' : 'Watch on'}</span>
          </h3>
          <div className="flex flex-wrap gap-2">
            {info.streamingLinks.map((link) => (
              <a
                key={link.id}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  'inline-flex min-h-9 max-sm:min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors',
                  STREAMING_TONE_CLASSES[link.tone] ?? STREAMING_TONE_CLASSES.default,
                )}
              >
                <span>{link.label}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
              </a>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
