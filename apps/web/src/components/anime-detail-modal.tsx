'use client';

import { usePublishAnime } from '@/hooks/use-anime-entry';
import { EntryPatchQueue } from '@/lib/anime-entry-queue';
import { mapLibraryEntryToAnime } from '@/lib/anime-api-mapper';
import React from 'react';
import { parseISO } from 'date-fns';
import {
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  Heart,
  Minus,
  Plus,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import {
  AnimeLicensingSection,
  EpisodeProgressMeter,
  MediaDetailDialog,
  SourceChip,
  useAnimeLicensing,
  useMediaVisuals,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { ToastAction } from '@/components/ui/toast';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { resolveAiredEpisodesCount } from '@/lib/anime-episodes';
import { formatNextEpisodeShort, formatZonedTime, zonedDateKey } from '@/lib/timezone';
import type { Anime } from '@/lib/types';
import { cn } from '@/lib/utils';

interface AnimeDetailModalProps {
  anime: Anime;
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onEntryChanged?: (entry: Anime) => void;
  onRemoved?: () => void;
}

const statusTranslationKeys: Record<string, string> = {
  ongoing: 'ongoing',
  released: 'released',
  anons: 'anons',
  completed: 'completed',
  currently_airing: 'currently_airing',
  finished_airing: 'finished_airing',
  not_yet_aired: 'not_yet_aired',
  releasing: 'currently_airing',
  finished: 'finished_airing',
  not_yet_released: 'not_yet_aired',
  cancelled: 'cancelled',
  hiatus: 'hiatus',
};

const getAnimeStatusKey = (status: string) => {
  const normalized = status.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return statusTranslationKeys[normalized] || 'unknown';
};

export function AnimeDetailModal({
  anime,
  children,
  open: controlledOpen,
  onOpenChange,
  onEntryChanged,
  onRemoved,
}: AnimeDetailModalProps) {
  const t = useTranslations('AnimeDetailModal');
  const tAnimeCard = useTranslations('AnimeCard');
  const locale = useLocale();
  const { user } = useAuth();
  const { toast } = useToast();

  const [isFavorite, setIsFavorite] = React.useState(Boolean(anime.isFavorite));
  const [watchStatus, setWatchStatus] = React.useState<string>(anime.watchStatus);
  const [personalRating, setPersonalRating] = React.useState([anime.personalRating || 0]);
  const [watchedEpisodes, setWatchedEpisodes] = React.useState(anime.watchedEpisodes);
  const [manualEpisodeInput, setManualEpisodeInput] = React.useState(String(anime.watchedEpisodes));
  const [notes, setNotes] = React.useState(anime.userNotes || '');
  const [isUpdating, setIsUpdating] = React.useState(false);
  const [outOfSync, setOutOfSync] = React.useState(Boolean(anime.outOfSync));
  const [syncState, setSyncState] = React.useState(
    anime.syncState || (anime.outOfSync ? 'failed' : 'synced'),
  );
  const [internalOpen, setInternalOpen] = React.useState(false);
  const [nowTick, setNowTick] = React.useState(() => Date.now());

  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) {
        setInternalOpen(next);
      }
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange],
  );

  const publish = usePublishAnime();
  const activeIdRef = React.useRef<string | undefined>(anime.userRateId);
  activeIdRef.current = anime.userRateId;
  const dirtyNotes = React.useRef(false);
  const onEntryChangedRef = React.useRef(onEntryChanged);
  onEntryChangedRef.current = onEntryChanged;
  const publishRef = React.useRef(publish);
  publishRef.current = publish;
  const toastRef = React.useRef(toast);
  toastRef.current = toast;
  const localeRef = React.useRef(locale);
  localeRef.current = locale;

  const applyEntry = React.useCallback((entry: Anime, options?: { keepDraftNotes?: boolean }) => {
    setWatchedEpisodes(entry.watchedEpisodes);
    setManualEpisodeInput(String(entry.watchedEpisodes));
    setWatchStatus(entry.watchStatus);
    setPersonalRating([entry.personalRating || 0]);
    if (!dirtyNotes.current && !options?.keepDraftNotes) {
      setNotes(entry.userNotes || '');
    }
    setIsFavorite(Boolean(entry.isFavorite));
    setOutOfSync(Boolean(entry.outOfSync));
    setSyncState(entry.syncState || (entry.outOfSync ? 'failed' : 'synced'));
  }, []);

  const queueRef = React.useRef<EntryPatchQueue<Anime> | null>(null);
  if (!queueRef.current) {
    queueRef.current = new EntryPatchQueue<Anime>({
      send: async (entryId, payload) => {
        const response = await fetch(`/api/user/library/${entryId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!response.ok) throw new Error('Failed to save changes');
        const result = await response.json();
        if (!result.entry) throw new Error('Empty response');
        return mapLibraryEntryToAnime(result.entry);
      },
      onConfirmed: (entryId, updated, appliedPayload) => {
        publishRef.current(entryId, updated);
        onEntryChangedRef.current?.(updated);
        if (activeIdRef.current !== entryId) return;
        if ('notes' in appliedPayload) dirtyNotes.current = false;
        applyEntry(updated);
      },
      onError: (entryId, failedPayload, confirmedEntry, retry) => {
        if (activeIdRef.current === entryId && confirmedEntry) {
          applyEntry(confirmedEntry, { keepDraftNotes: 'notes' in failedPayload });
        }
        const isRu = localeRef.current === 'ru';
        toastRef.current({
          variant: 'destructive',
          title: isRu ? 'Не удалось сохранить изменения' : 'Could not save changes',
          action: (
            <ToastAction altText={isRu ? 'Повторить' : 'Retry'} onClick={() => void retry()}>
              {isRu ? 'Повторить' : 'Retry'}
            </ToastAction>
          ),
        });
      },
      onBusyChange: (entryId, busy) => {
        if (activeIdRef.current === entryId) {
          setIsUpdating(busy);
        }
      },
    });
  }

  const prevEntryIdRef = React.useRef<string | undefined>(anime.userRateId);
  React.useEffect(() => {
    const id = anime.userRateId;
    const switchedEntry = id !== prevEntryIdRef.current;
    prevEntryIdRef.current = id;
    if (id) {
      queueRef.current?.seed(id, anime);
    }
    if (switchedEntry || !open) {
      dirtyNotes.current = false;
      if (!id || !queueRef.current?.isBusy(id)) {
        applyEntry(anime);
      }
    }
  }, [anime, open, applyEntry]);

  const visuals = useMediaVisuals({
    enabled: open,
    malId: anime.malId ?? null,
    mediaType: anime.format?.toLowerCase() === 'movie' ? 'movie' : 'tv',
    title: anime.titleRomaji || anime.titleRussian,
    altTitle: anime.titleRussian || null,
    year: anime.releaseYear || null,
    isAnime: true,
  });
  const cleanBackdrop = visuals.backdropUrl;

  const anilistLink = anime.serviceLinks?.find((link) => link.service === 'anilist');
  const parsedAnilistId = anilistLink ? Number(anilistLink.externalAnimeId) : null;
  const { data: licensing } = useAnimeLicensing({
    enabled: open,
    malId: anime.malId ?? null,
    anilistId:
      parsedAnilistId != null && Number.isInteger(parsedAnilistId) && parsedAnilistId > 0
        ? parsedAnilistId
        : null,
  });

  const primaryTitle = anime.titleRussian || anime.titleRomaji;
  const secondaryTitle =
    anime.titleRomaji && anime.titleRomaji !== primaryTitle ? anime.titleRomaji : null;
  const animeStatusKey = getAnimeStatusKey(anime.status);
  const airedEpisodes = resolveAiredEpisodesCount(anime);
  const timeZone = user?.settings?.timezone;
  const nextEpisodeAt = anime.nextEpisodeDate ? parseISO(anime.nextEpisodeDate) : null;
  const nextEpisodeShort = nextEpisodeAt
    ? formatNextEpisodeShort(nextEpisodeAt, new Date(nowTick), { timeZone, locale })
    : null;
  const nextEpisodeAbsolute = nextEpisodeAt
    ? `${zonedDateKey(nextEpisodeAt, timeZone)} ${formatZonedTime(nextEpisodeAt, timeZone, locale)}`
    : null;

  React.useEffect(() => {
    if (!nextEpisodeAt || !open) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [nextEpisodeAt, open]);

  const statuses = ['watching', 'planned', 'completed', 'on_hold', 'dropped', 'rewatching'];
  const isSynced = syncState === 'synced' && !outOfSync;
  const syncLabel =
    syncState === 'pending' || syncState === 'processing'
      ? tAnimeCard('syncPending')
      : syncState === 'failed' || outOfSync
        ? tAnimeCard('syncFailed')
        : syncState === 'local_only'
          ? tAnimeCard('syncLocalOnly')
          : locale === 'ru'
            ? 'Синхронизировано'
            : 'Synced';

  React.useEffect(() => {
    const id = anime.userRateId;
    if (!open || !id || (syncState !== 'pending' && syncState !== 'processing')) return;
    const controller = new AbortController();
    let reading = false;
    const intervalId = window.setInterval(async () => {
      const queue = queueRef.current;
      if (!queue || queue.isBusy(id) || reading) return;
      const before = queue.getVersion(id);
      reading = true;
      try {
        const response = await fetch(`/api/user/library/${id}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) return;
        const { entry } = await response.json();
        if (
          !entry ||
          controller.signal.aborted ||
          activeIdRef.current !== id ||
          !queue.canApplyBackgroundRead(id, before)
        ) {
          return;
        }
        setOutOfSync(Boolean(entry.out_of_sync));
        setSyncState(entry.sync_state || 'synced');
        if (entry.sync_state !== syncState) {
          const base = queue.getConfirmed(id) ?? anime;
          const updated: Anime = {
            ...base,
            outOfSync: Boolean(entry.out_of_sync),
            syncState: entry.sync_state || 'synced',
          };
          queue.seed(id, updated);
          publishRef.current(id, updated);
          onEntryChangedRef.current?.(updated);
        }
      } catch {
        /* Повторяем при следующем опросе. */
      } finally {
        reading = false;
      }
    }, 3000);
    return () => {
      controller.abort();
      window.clearInterval(intervalId);
    };
  }, [anime, open, syncState]);

  const patchEntry = async (payload: Record<string, unknown>) => {
    const id = anime.userRateId;
    if (!id || !queueRef.current) return;
    queueRef.current.seed(id, anime);
    await queueRef.current.enqueue(id, payload);
  };

  const updateEpisodes = async (newValue: number) => {
    const clamped = Math.max(
      0,
      anime.totalEpisodes > 0 ? Math.min(anime.totalEpisodes, newValue) : newValue,
    );
    setWatchedEpisodes(clamped);
    setManualEpisodeInput(String(clamped));
    await patchEntry({ watchedEpisodes: clamped });
  };

  const retrySync = async () => {
    const id = anime.userRateId;
    if (!id || isUpdating) return;
    setIsUpdating(true);
    try {
      const response = await fetch(`/api/user/library/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retrySync: true }),
      });
      if (!response.ok) throw new Error('Failed to retry sync');
      const result = await response.json();
      if (result.entry) {
        const updated = mapLibraryEntryToAnime(result.entry);
        queueRef.current?.seed(id, updated);
        if (activeIdRef.current === id) {
          setOutOfSync(Boolean(updated.outOfSync));
          setSyncState(updated.syncState || 'pending');
        }
        publishRef.current(id, updated);
        onEntryChangedRef.current?.(updated);
      }
      toast({ title: tAnimeCard('syncRetried') });
    } catch (error) {
      toast({
        variant: 'destructive',
        title: tAnimeCard('syncRetryError'),
        description: error instanceof Error ? error.message : tAnimeCard('syncRetryError'),
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const removeFromList = async () => {
    if (!anime.userRateId || isUpdating) return;
    if (!window.confirm(tAnimeCard('removeFromListConfirm'))) return;

    setIsUpdating(true);
    try {
      const response = await fetch(`/api/user/library/${anime.userRateId}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('Failed to remove entry');
      toast({ title: tAnimeCard('removeSuccess') });
      publish(anime.userRateId, null);
      setOpen(false);
      onRemoved?.();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: tAnimeCard('removeError'),
        description: error instanceof Error ? error.message : tAnimeCard('removeError'),
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const serviceLabel = (service: string) => {
    if (service === 'shikimori') return 'Shikimori';
    if (service === 'anilist') return 'AniList';
    if (service === 'myanimelist') return 'MyAnimeList';
    return service;
  };

  const unwatched = airedEpisodes != null ? Math.max(0, airedEpisodes - watchedEpisodes) : 0;

  return (
    <>
      {children ? (
        <span
          role="presentation"
          className="contents"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
        >
          {children}
        </span>
      ) : null}

      <MediaDetailDialog
        open={open}
        onOpenChange={setOpen}
        title={primaryTitle}
        originalTitle={secondaryTitle}
        posterUrl={anime.coverImage}
        backdropUrl={cleanBackdrop}
        logoUrl={visuals.logoUrl}
        kind="anime"
        rating={anime.rating}
        badges={[
          locale === 'ru' ? 'Аниме' : 'Anime',
          anime.sourceService ? serviceLabel(anime.sourceService) : '',
        ]}
        tags={[
          anime.releaseYear || null,
          t(animeStatusKey),
          anime.genres?.[0]?.name || null,
          anime.studio?.name || null,
        ]}
        leftColumn={
          <>
            {nextEpisodeAt ? (
              <div className="flex items-center gap-3.5 rounded-[var(--radius-panel)] border border-[var(--iris)]/25 bg-[linear-gradient(115deg,rgba(149,114,250,0.16),rgba(125,131,253,0.04))] px-4 py-3.5">
                <CalendarDays className="h-6 w-6 shrink-0 text-[var(--iris)]" aria-hidden />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--iris)]">
                    {t('nextEpisode')}
                    {nextEpisodeShort ? ` · ${nextEpisodeShort}` : ''}
                  </div>
                  <div className="text-base font-extrabold text-foreground">
                    {airedEpisodes != null
                      ? `${locale === 'ru' ? 'Серия' : 'Episode'} ${airedEpisodes + 1}`
                      : nextEpisodeShort || t('nextEpisode')}
                  </div>
                  {nextEpisodeAbsolute ? (
                    <div className="text-xs text-muted-foreground">{nextEpisodeAbsolute}</div>
                  ) : null}
                </div>
              </div>
            ) : null}

            <section className="space-y-2">
              <h3 className="text-sm font-extrabold tracking-tight">{t('synopsis')}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {anime.fullSynopsis || anime.shortDescription || '—'}
              </p>
            </section>

            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="border-t border-border pt-2.5">
                <dt className="text-xs text-muted-foreground">{t('studio')}</dt>
                <dd className="mt-0.5 font-bold">{anime.studio?.name || '—'}</dd>
              </div>
              <div className="border-t border-border pt-2.5">
                <dt className="text-xs text-muted-foreground">{t('status')}</dt>
                <dd className="mt-0.5 font-bold">{t(animeStatusKey)}</dd>
              </div>
              <div className="border-t border-border pt-2.5">
                <dt className="text-xs text-muted-foreground">{t('rating')}</dt>
                <dd className="mt-0.5 font-bold">
                  {anime.rating > 0 ? `${anime.rating.toFixed(1)} / 10` : '—'}
                </dd>
              </div>
              <div className="border-t border-border pt-2.5">
                <dt className="text-xs text-muted-foreground">{t('year')}</dt>
                <dd className="mt-0.5 font-bold">{anime.releaseYear || '—'}</dd>
              </div>
            </dl>

            <AnimeLicensingSection info={licensing} currentTitle={primaryTitle} locale={locale} />

            {(anime.serviceLinks && anime.serviceLinks.length > 0) || licensing?.kinopoiskUrl ? (
              <section className="space-y-2">
                <h3 className="text-sm font-extrabold tracking-tight">
                  {locale === 'ru' ? 'На сервисах' : 'External links'}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {anime.serviceLinks?.map((link) => (
                    <SourceChip
                      key={`${link.service}-${link.externalAnimeId}`}
                      href={link.url}
                      label={serviceLabel(link.service)}
                    />
                  ))}
                  {licensing?.kinopoiskUrl ? (
                    <SourceChip
                      href={licensing.kinopoiskUrl}
                      label={locale === 'ru' ? 'Кинопоиск' : 'Kinopoisk'}
                      tone="kinopoisk"
                    />
                  ) : null}
                </div>
              </section>
            ) : null}
          </>
        }
        rightColumn={
          <>
            <div className="space-y-2">
              <Label htmlFor={`status-${anime.id}`} className="text-xs font-bold">
                {t('watchStatus')}
              </Label>
              <Select
                value={watchStatus}
                onValueChange={(next) => {
                  setWatchStatus(next);
                  void patchEntry({ watchStatus: next });
                }}
              >
                <SelectTrigger id={`status-${anime.id}`} className="min-h-11 bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {statuses.map((s) => (
                    <SelectItem key={s} value={s}>
                      {tAnimeCard(`watchStatus.${s}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div
              className={cn(
                'flex items-center gap-2 text-xs font-semibold',
                isSynced ? 'text-[var(--mint)]' : 'text-muted-foreground',
              )}
            >
              {isSynced ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
              ) : (
                <RefreshCw className="h-4 w-4 shrink-0" aria-hidden />
              )}
              <span>{syncLabel}</span>
              {!isSynced && anime.userRateId ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isUpdating}
                  onClick={() => void retrySync()}
                  className="ml-auto h-8 px-2 text-xs font-bold text-[var(--iris)]"
                >
                  {locale === 'ru' ? 'Повторить' : 'Retry'}
                </Button>
              ) : null}
            </div>

            {/* Прогресс и раскрывающийся выбор серии */}
            <div className="space-y-2 border-t border-border pt-3">
              <div className="flex items-center justify-between text-sm font-extrabold">
                <span>{t('episodes')}</span>
                <span>
                  {watchedEpisodes} / {anime.totalEpisodes || '?'}
                </span>
              </div>
              <EpisodeProgressMeter
                watchedEpisodes={watchedEpisodes}
                totalEpisodes={anime.totalEpisodes}
                episodesAired={airedEpisodes}
                status={anime.status}
                heightClassName="h-[6px]"
              />
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  {airedEpisodes != null
                    ? `${locale === 'ru' ? 'Вышло' : 'Aired'} ${airedEpisodes}${anime.totalEpisodes ? ` / ${anime.totalEpisodes}` : ''}`
                    : `${anime.totalEpisodes || '?'} ${locale === 'ru' ? 'эп.' : 'ep.'}`}
                </span>
                <strong className="text-[var(--mint)]">
                  {unwatched > 0
                    ? `${locale === 'ru' ? 'Доступно' : 'Available'} ${unwatched}`
                    : locale === 'ru'
                      ? 'Догнано'
                      : 'Caught up'}
                </strong>
              </div>

              {anime.totalEpisodes > 0 ? (
                <details className="group border-y border-border py-1">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-bold text-[var(--iris)]">
                    <span>{locale === 'ru' ? 'Выбрать серию' : 'Pick episode'}</span>
                    <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                  </summary>
                  {anime.totalEpisodes <= 26 ? (
                    <div className="grid grid-cols-6 gap-1.5 pb-3 pt-1">
                      {Array.from({ length: anime.totalEpisodes }, (_, idx) => {
                        const ep = idx + 1;
                        const watched = idx < watchedEpisodes;
                        return (
                          <button
                            key={ep}
                            type="button"
                            onClick={() => void updateEpisodes(ep === watchedEpisodes ? ep - 1 : ep)}
                            className={cn(
                              'min-h-10 rounded-[var(--radius-control)] text-xs font-extrabold transition-colors',
                              watched
                                ? 'bg-[#225048] text-[#a6f6dd]'
                                : 'bg-muted text-foreground hover:bg-accent',
                            )}
                          >
                            {ep}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 pb-3 pt-1">
                      <Input
                        type="number"
                        min={0}
                        max={anime.totalEpisodes}
                        value={manualEpisodeInput}
                        onChange={(e) => setManualEpisodeInput(e.target.value)}
                        className="min-h-11 bg-background"
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          const parsed = Number.parseInt(manualEpisodeInput, 10);
                          if (Number.isFinite(parsed)) void updateEpisodes(parsed);
                        }}
                        className="min-h-11 font-bold"
                      >
                        {locale === 'ru' ? 'Применить' : 'Apply'}
                      </Button>
                    </div>
                  )}
                </details>
              ) : null}
            </div>

            {/* Ваша оценка */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="inline-flex items-center gap-1.5">
                  <Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden />
                  {t('yourRating')}
                </span>
                <span className="text-[var(--iris)]">{personalRating[0]} / 10</span>
              </div>
              <Slider
                value={personalRating}
                max={10}
                step={1}
                onValueChange={setPersonalRating}
                onValueCommit={(val) => {
                  setPersonalRating(val);
                  void patchEntry({ personalRating: val[0] });
                }}
              />
            </div>

            {/* Заметки */}
            <div className="space-y-1.5">
              <Label htmlFor={`notes-${anime.id}`} className="text-xs font-bold">
                {t('notes')}
              </Label>
              <Textarea
                id={`notes-${anime.id}`}
                rows={2}
                value={notes}
                onChange={(e) => { dirtyNotes.current = true; setNotes(e.target.value); }}
                onBlur={() => { if (dirtyNotes.current) void patchEntry({ notes }); }}
                placeholder={t('notesPlaceholder')}
                className="bg-background text-sm"
              />
            </div>
          </>
        }
        footer={
          <>
            {anime.userRateId ? (
              <Button
                type="button"
                variant="ghost"
                disabled={isUpdating}
                onClick={() => void removeFromList()}
                className="mr-auto min-h-11 gap-1.5 text-destructive hover:bg-destructive/15 hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
                <span className="hidden sm:inline">{tAnimeCard('removeFromList')}</span>
              </Button>
            ) : null}

            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                const next = !isFavorite;
                setIsFavorite(next);
                void patchEntry({ isFavorite: next });
              }}
              aria-pressed={isFavorite}
              aria-label={t('favorite')}
              className="h-11 w-11 p-0"
            >
              <Heart
                className={cn('h-5 w-5', isFavorite && 'fill-rose-500 text-rose-500')}
                aria-hidden
              />
            </Button>

            <div className="inline-flex items-center rounded-[var(--radius-control)] border border-border bg-background">
              <button
                type="button"
                disabled={watchedEpisodes <= 0}
                onClick={() => void updateEpisodes(watchedEpisodes - 1)}
                aria-label={locale === 'ru' ? 'На серию меньше' : 'Decrease episode'}
                className="inline-flex h-11 w-11 items-center justify-center text-[var(--iris)] disabled:opacity-35"
              >
                <Minus className="h-4 w-4" />
              </button>
              <b className="min-w-8 text-center text-sm font-extrabold" aria-live="polite">
                {watchedEpisodes}
              </b>
              <button
                type="button"
                disabled={anime.totalEpisodes > 0 && watchedEpisodes >= anime.totalEpisodes}
                onClick={() => void updateEpisodes(watchedEpisodes + 1)}
                aria-label={locale === 'ru' ? 'На серию больше' : 'Increase episode'}
                className="inline-flex h-11 w-11 items-center justify-center text-[var(--iris)] disabled:opacity-35"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            <Button
              type="button"
              onClick={() => setOpen(false)}
              className="min-h-11 gap-1.5 font-extrabold"
            >
              <Check className="h-4 w-4" />
              <span>{locale === 'ru' ? 'Готово' : 'Done'}</span>
            </Button>
          </>
        }
      />
    </>
  );
}
