'use client';

import { useEffect, useState } from 'react';
import { Check, ChevronDown, Loader2, Lock, Pin, PinOff, Search, Send, Settings2, Unlock } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  useNotifyTorrentRelease,
  usePinTorrentRelease,
  useTorrentReleaseCandidates,
  useUnpinTorrentRelease,
  useUpdateTorrentWatchlistItem,
} from '@/lib/torrents/hooks';
import { torrentQueryKeys } from '@/lib/torrents/query-keys';
import type { TorrentReleaseCandidate, TorrentWatchlistItem, TorrentWatchlistUpdateInput } from '@/lib/torrents/types';

const QUALITY_PRESETS = ['1080p', '2160p HDR', '2160p SDR', '720p', '480p'] as const;
const AUDIO_PRESETS = ['russian', 'original', 'any'] as const;

type PresetTextFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  presets: readonly string[];
  getPresetLabel: (preset: string) => string;
  appendPresets?: boolean;
};

function PresetTextField({
  id,
  label,
  value,
  onChange,
  placeholder,
  presets,
  getPresetLabel,
  appendPresets = false,
}: PresetTextFieldProps) {
  const applyPreset = (preset: string) => {
    if (appendPresets) {
      const parts = value
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
      const exists = parts.some((part) => part.toLowerCase() === preset.toLowerCase());
      if (!exists) {
        onChange(parts.length ? `${parts.join(', ')}, ${preset}` : preset);
      }
      return;
    }

    onChange(preset);
  };

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs font-bold text-muted-foreground">
        {label}
      </Label>
      <div className="flex gap-1.5">
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          list={`${id}-presets`}
          className="min-h-11 min-w-0 flex-1 bg-background"
        />
        <datalist id={`${id}-presets`}>
          {presets.map((preset) => (
            <option key={preset} value={preset}>
              {getPresetLabel(preset)}
            </option>
          ))}
        </datalist>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              className="h-11 w-11 shrink-0"
              aria-label={label}
            >
              <ChevronDown className="size-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-w-[min(100vw-2rem,20rem)]">
            {presets.map((preset) => (
              <DropdownMenuItem key={preset} onSelect={() => applyPreset(preset)}>
                {getPresetLabel(preset)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function numericValue(value: string) {
  return value.trim() ? Number(value) : null;
}

function resetFormState(item: TorrentWatchlistItem) {
  return {
    quality: item.preferredQuality ?? '',
    audio: item.preferredAudio ?? '',
    season: item.targetSeason?.toString() ?? '',
    maxReleases: item.maxReleasesCount?.toString() ?? '',
    interval: item.checkInterval?.toString() ?? '',
    notifyOnce: item.notifyOnce,
    title: item.title,
    originalTitle: item.originalTitle ?? '',
    year: item.year ?? '',
    genre: item.genre ?? '',
    posterUrl: item.posterUrl ?? '',
    backdropUrl: item.backdropUrl ?? '',
    logoUrl: item.logoUrl ?? '',
  };
}

export function TorrentPreferencesDialog({
  item,
  trigger,
  triggerVariant = 'card',
}: {
  item: TorrentWatchlistItem;
  trigger?: React.ReactNode;
  triggerVariant?: 'card' | 'modal';
}) {
  const t = useTranslations('Torrents.preferences');
  const tFields = useTranslations('Torrents.metadataRefresh');
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [metadataOpen, setMetadataOpen] = useState(false);
  const [quality, setQuality] = useState(item.preferredQuality ?? '');
  const [audio, setAudio] = useState(item.preferredAudio ?? '');
  const [season, setSeason] = useState(item.targetSeason?.toString() ?? '');
  const [maxReleases, setMaxReleases] = useState(item.maxReleasesCount?.toString() ?? '');
  const [interval, setInterval] = useState(item.checkInterval?.toString() ?? '');
  const [notifyOnce, setNotifyOnce] = useState(item.notifyOnce);
  const [title, setTitle] = useState(item.title);
  const [originalTitle, setOriginalTitle] = useState(item.originalTitle ?? '');
  const [year, setYear] = useState(item.year ?? '');
  const [genre, setGenre] = useState(item.genre ?? '');
  const [posterUrl, setPosterUrl] = useState(item.posterUrl ?? '');
  const [backdropUrl, setBackdropUrl] = useState(item.backdropUrl ?? '');
  const [logoUrl, setLogoUrl] = useState(item.logoUrl ?? '');
  const queryClient = useQueryClient();
  const update = useUpdateTorrentWatchlistItem();
  const pin = usePinTorrentRelease();
  const unpin = useUnpinTorrentRelease();
  const notify = useNotifyTorrentRelease();
  const [candidatesEnabled, setCandidatesEnabled] = useState(false);
  const candidates = useTorrentReleaseCandidates(item.id, open && candidatesEnabled);
  const busy = update.isPending || pin.isPending || unpin.isPending || notify.isPending;
  const [notifyKey, setNotifyKey] = useState<string | null>(null);
  const [notifyFeedback, setNotifyFeedback] = useState<'ok' | 'error' | null>(null);
  const [notifyFeedbackReason, setNotifyFeedbackReason] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setCandidatesEnabled(false);
      setNotifyFeedback(null);
      setNotifyFeedbackReason(null);
      setNotifyKey(null);
      return;
    }

    const next = resetFormState(item);
    setQuality(next.quality);
    setAudio(next.audio);
    setSeason(next.season);
    setMaxReleases(next.maxReleases);
    setInterval(next.interval);
    setNotifyOnce(next.notifyOnce);
    setTitle(next.title);
    setOriginalTitle(next.originalTitle);
    setYear(next.year);
    setGenre(next.genre);
    setPosterUrl(next.posterUrl);
    setBackdropUrl(next.backdropUrl);
    setLogoUrl(next.logoUrl);
    setMetadataOpen(false);
    setNotifyFeedback(null);
    setNotifyFeedbackReason(null);
    setNotifyKey(null);
  }, [open, item]);

  const isDirty =
    quality !== (item.preferredQuality ?? '') ||
    audio !== (item.preferredAudio ?? '') ||
    season !== (item.targetSeason?.toString() ?? '') ||
    maxReleases !== (item.maxReleasesCount?.toString() ?? '') ||
    interval !== (item.checkInterval?.toString() ?? '') ||
    notifyOnce !== item.notifyOnce ||
    title !== item.title ||
    originalTitle !== (item.originalTitle ?? '') ||
    year !== (item.year ?? '') ||
    genre !== (item.genre ?? '') ||
    posterUrl !== (item.posterUrl ?? '') ||
    backdropUrl !== (item.backdropUrl ?? '') ||
    logoUrl !== (item.logoUrl ?? '');

  const buildUpdateInput = (): TorrentWatchlistUpdateInput => ({
    preferredQuality: quality.trim() || null,
    preferredAudio: audio.trim() || null,
    targetSeason: numericValue(season),
    maxReleasesCount: numericValue(maxReleases),
    checkInterval: numericValue(interval),
    notifyOnce,
    title: title.trim() || item.title,
    originalTitle: originalTitle.trim() || null,
    year: year.trim() || null,
    genre: genre.trim() || null,
    posterUrl: posterUrl.trim() || null,
    backdropUrl: backdropUrl.trim() || null,
    logoUrl: logoUrl.trim() || null,
  });

  const searchCandidates = async () => {
    if (isDirty) {
      await update.mutateAsync({
        id: item.id,
        input: buildUpdateInput(),
      });
    }
    queryClient.removeQueries({
      queryKey: torrentQueryKeys.watchlist.candidates(item.id),
    });
    if (candidatesEnabled) {
      void candidates.refetch();
      return;
    }
    setCandidatesEnabled(true);
  };

  const sendNotify = async (candidate: TorrentReleaseCandidate) => {
    setNotifyFeedback(null);
    setNotifyFeedbackReason(null);
    setNotifyKey(candidate.releaseKey);
    try {
      const res = await notify.mutateAsync({ id: item.id, candidate });
      if (res && res.ok && res.telegramOk) {
        setNotifyFeedback('ok');
      } else {
        setNotifyFeedback('error');
        setNotifyFeedbackReason(res?.reason || res?.error || null);
      }
    } catch (err: unknown) {
      setNotifyFeedback('error');
      const reason =
        err && typeof err === 'object' && 'reason' in err
          ? (err as { reason?: string }).reason
          : null;
      const message = err instanceof Error ? err.message : null;
      setNotifyFeedbackReason(reason || message);
    } finally {
      setNotifyKey(null);
    }
  };

  const qualityPresetLabel = (preset: string) => {
    switch (preset) {
      case '1080p':
        return t('qualityPreset1080p');
      case '2160p HDR':
        return t('qualityPreset2160pHdr');
      case '2160p SDR':
        return t('qualityPreset2160pSdr');
      case '720p':
        return t('qualityPreset720p');
      case '480p':
        return t('qualityPreset480p');
      default:
        return preset;
    }
  };

  const audioPresetLabel = (preset: string) => {
    switch (preset) {
      case 'russian':
        return t('audioRussian');
      case 'original':
        return t('audioOriginal');
      case 'any':
        return t('audioAny');
      default:
        return t('audioCustom');
    }
  };

  const save = async () => {
    if (isDirty) {
      await update.mutateAsync({
        id: item.id,
        input: buildUpdateInput(),
      });
    }
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ? (
          trigger
        ) : triggerVariant === 'modal' ? (
          <Button
            type="button"
            size="sm"
            className="min-h-11 shrink-0 gap-1.5 px-4 font-bold"
            aria-label={t('action')}
            onClick={(e) => e.stopPropagation()}
          >
            <Settings2 className="h-4 w-4 shrink-0" aria-hidden />
            <span>{t('action')}</span>
          </Button>
        ) : (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-9 w-9 shrink-0 px-0 text-xs font-bold sm:w-auto sm:min-w-0 sm:flex-1 sm:gap-1.5 sm:px-2.5"
            title={t('action')}
            aria-label={t('action')}
            onClick={(e) => e.stopPropagation()}
          >
            <Settings2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="hidden truncate sm:inline">{t('action')}</span>
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] max-w-2xl flex-col gap-0 overflow-hidden rounded-[var(--radius-dialog)] border-border bg-card p-0 max-sm:bottom-0 max-sm:top-auto max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-[var(--radius-dialog)]">
        {/* Шапка диалога в стиле демо preferences(x) */}
        <DialogHeader className="shrink-0 space-y-1 border-b border-border px-6 py-5 text-left">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-[var(--iris)]">
            {locale === 'ru' ? 'Торренты · Мониторинг' : 'Torrents · Monitoring'}
          </p>
          <DialogTitle className="text-xl font-extrabold tracking-tight text-foreground">
            {item.title}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {t('description')}
          </DialogDescription>
        </DialogHeader>

        {/* Скроллируемое тело */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <PresetTextField
              id={`quality-${item.id}`}
              label={t('quality')}
              value={quality}
              onChange={setQuality}
              placeholder={t('qualityPlaceholder')}
              presets={QUALITY_PRESETS}
              getPresetLabel={qualityPresetLabel}
              appendPresets
            />
            <PresetTextField
              id={`audio-${item.id}`}
              label={t('audio')}
              value={audio}
              onChange={setAudio}
              placeholder={t('audioPlaceholder')}
              presets={AUDIO_PRESETS}
              getPresetLabel={audioPresetLabel}
            />
            {item.type === 'tv' ? (
              <div className="space-y-1.5">
                <Label htmlFor={`season-${item.id}`} className="text-xs font-bold text-muted-foreground">
                  {t('season')}
                </Label>
                <Input
                  id={`season-${item.id}`}
                  type="number"
                  min={1}
                  max={99}
                  className="min-h-11 bg-background"
                  value={season}
                  onChange={(event) => setSeason(event.target.value)}
                />
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor={`max-${item.id}`} className="text-xs font-bold text-muted-foreground">
                {t('maxReleases')}
              </Label>
              <Input
                id={`max-${item.id}`}
                type="number"
                min={1}
                max={50}
                className="min-h-11 bg-background"
                value={maxReleases}
                onChange={(event) => setMaxReleases(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`interval-${item.id}`} className="text-xs font-bold text-muted-foreground">
                {t('interval')}
              </Label>
              <Input
                id={`interval-${item.id}`}
                type="number"
                min={1}
                max={10080}
                className="min-h-11 bg-background"
                value={interval}
                onChange={(event) => setInterval(event.target.value)}
              />
            </div>
            <label
              htmlFor={`notify-${item.id}`}
              className="flex min-h-11 cursor-pointer items-center gap-3 self-end rounded-[var(--radius-control)] border border-border bg-muted/20 px-3.5 py-2.5 transition-colors hover:border-[var(--iris)]/50"
            >
              <Checkbox
                id={`notify-${item.id}`}
                checked={notifyOnce}
                onCheckedChange={(value) => setNotifyOnce(value === true)}
              />
              <span className="text-sm font-bold text-foreground">{t('notifyOnce')}</span>
            </label>
          </div>
          <p className="text-xs text-muted-foreground">{t('huntingHint')}</p>

          {/* Раскрывающееся редактирование метаданных (.picker из демо) */}
          <Collapsible
            open={metadataOpen}
            onOpenChange={setMetadataOpen}
            className="rounded-[var(--radius-panel)] border border-border bg-muted/15"
          >
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between px-4 py-3 text-sm font-bold text-foreground transition-colors hover:text-[var(--iris)]"
              >
                <span>{t('metadata.editMetadata')}</span>
                <ChevronDown
                  className={`size-4 text-muted-foreground transition-transform ${metadataOpen ? 'rotate-180' : ''}`}
                  aria-hidden
                />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="border-t border-border px-4 pb-4 pt-4">
              {item.lockedMetadataFields && item.lockedMetadataFields.length > 0 ? (
                <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--iris)]/25 bg-[var(--iris)]/10 px-3 py-2 text-xs">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-foreground">
                    <Lock className="size-3.5 shrink-0 text-[var(--iris)]" aria-hidden />
                    <span className="font-semibold">{t('metadata.lockedHint')}</span>
                    <span className="font-bold text-[var(--iris)]">
                      {item.lockedMetadataFields.map((f) => tFields(f)).join(', ')}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    className="h-7 gap-1 px-2 text-xs font-bold text-[var(--iris)] hover:bg-[var(--iris)]/15"
                    onClick={() =>
                      update.mutate({
                        id: item.id,
                        input: { unlockMetadataFields: [...item.lockedMetadataFields] },
                      })
                    }
                  >
                    <Unlock className="size-3" aria-hidden />
                    {t('metadata.unlockAll')}
                  </Button>
                </div>
              ) : null}
              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor={`meta-title-${item.id}`} className="text-xs font-bold text-muted-foreground">
                    {t('metadata.title')}
                  </Label>
                  <Input
                    id={`meta-title-${item.id}`}
                    className="min-h-11 bg-background"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor={`meta-original-${item.id}`} className="text-xs font-bold text-muted-foreground">
                    {t('metadata.originalTitle')}
                  </Label>
                  <Input
                    id={`meta-original-${item.id}`}
                    className="min-h-11 bg-background"
                    value={originalTitle}
                    onChange={(event) => setOriginalTitle(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`meta-year-${item.id}`} className="text-xs font-bold text-muted-foreground">
                    {t('metadata.year')}
                  </Label>
                  <Input
                    id={`meta-year-${item.id}`}
                    type="number"
                    min={1888}
                    max={2100}
                    className="min-h-11 bg-background"
                    value={year}
                    onChange={(event) => setYear(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`meta-genre-${item.id}`} className="text-xs font-bold text-muted-foreground">
                    {t('metadata.genre')}
                  </Label>
                  <Input
                    id={`meta-genre-${item.id}`}
                    className="min-h-11 bg-background"
                    value={genre}
                    onChange={(event) => setGenre(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor={`meta-poster-${item.id}`} className="text-xs font-bold text-muted-foreground">
                    {t('metadata.posterUrl')}
                  </Label>
                  <Input
                    id={`meta-poster-${item.id}`}
                    type="url"
                    className="min-h-11 bg-background"
                    value={posterUrl}
                    onChange={(event) => setPosterUrl(event.target.value)}
                    placeholder="https://"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor={`meta-backdrop-${item.id}`} className="text-xs font-bold text-muted-foreground">
                    {t('metadata.backdropUrl')}
                  </Label>
                  <Input
                    id={`meta-backdrop-${item.id}`}
                    type="url"
                    className="min-h-11 bg-background"
                    value={backdropUrl}
                    onChange={(event) => setBackdropUrl(event.target.value)}
                    placeholder="https://"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {t('metadata.backdropUrlHint')}
                  </p>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor={`meta-logo-${item.id}`} className="text-xs font-bold text-muted-foreground">
                    {t('metadata.logoUrl')}
                  </Label>
                  <Input
                    id={`meta-logo-${item.id}`}
                    type="url"
                    className="min-h-11 bg-background"
                    value={logoUrl}
                    onChange={(event) => setLogoUrl(event.target.value)}
                    placeholder="https://...png"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {t('metadata.logoUrlHint')}
                  </p>
                </div>
                {backdropUrl.trim() || logoUrl.trim() ? (
                  <div className="space-y-1.5 sm:col-span-2">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      {t('metadata.visualPreview')}
                    </span>
                    <div className="relative aspect-[16/9] w-full max-w-[340px] overflow-hidden rounded-[var(--radius-control)] border border-border bg-[#0e101d]">
                      {backdropUrl.trim() ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={backdropUrl.trim()}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : null}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0b0a15]/90 via-[#0b0a15]/25 to-transparent"
                      />
                      {logoUrl.trim() ? (
                        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-end">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={logoUrl.trim()}
                            alt={title || item.title}
                            className="max-h-11 max-w-[75%] w-auto object-contain object-left drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]"
                          />
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            </CollapsibleContent>
          </Collapsible>

          {/* Закреплённая раздача (.pane из демо) */}
          <div className="space-y-3 rounded-[var(--radius-panel)] border border-border bg-muted/20 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <Pin className="h-3.5 w-3.5 text-[var(--iris)]" aria-hidden />
                  <span>{t('pinTitle')}</span>
                </div>
                <p className="break-words text-sm font-bold text-foreground">
                  {item.pinnedReleaseTitle ?? t('notPinned')}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-10 gap-1.5 font-bold"
                  disabled={busy || candidates.isFetching}
                  onClick={searchCandidates}
                >
                  {candidates.isFetching ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Search className="size-4" aria-hidden />
                  )}
                  <span>{candidatesEnabled ? t('refreshReleases') : t('searchReleases')}</span>
                </Button>
                {item.pinnedReleaseKey ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-10 gap-1.5 font-bold"
                    disabled={busy}
                    onClick={() => unpin.mutate(item.id)}
                  >
                    <PinOff className="size-4" aria-hidden />
                    <span>{t('unpin')}</span>
                  </Button>
                ) : null}
              </div>
            </div>

            <p className="text-xs text-muted-foreground">{t('pinHint')}</p>

            {!candidatesEnabled ? (
              <p className="text-xs text-muted-foreground">{t('searchPrompt')}</p>
            ) : candidates.isLoading ? (
              <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-label={t('loading')} />
                <span>{t('loading')}</span>
              </div>
            ) : candidates.error ? (
              <p className="text-sm text-destructive">
                {candidates.error instanceof Error &&
                candidates.error.message &&
                candidates.error.message !== 'Request failed'
                  ? candidates.error.message
                  : t('candidatesError')}
              </p>
            ) : (
              <>
                {notifyFeedback === 'ok' ? (
                  <p className="text-xs font-semibold text-[var(--mint)]">{t('notifySuccess')}</p>
                ) : null}
                {notifyFeedback === 'error' ? (
                  <p className="text-xs font-semibold text-destructive">
                    {notifyFeedbackReason === 'telegram_chat_not_configured'
                      ? t('notifyChatMissing')
                      : notifyFeedbackReason === 'telegram_bot_not_configured'
                        ? t('notifyBotMissing')
                        : notifyFeedbackReason || t('notifyError')}
                  </p>
                ) : null}
                {!candidates.data?.length ? (
                  <p className="text-xs text-muted-foreground">{t('noCandidates')}</p>
                ) : (
                  <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
                    {candidates.data.map((candidate) => (
                      <li
                        key={candidate.releaseKey}
                        className="flex items-start justify-between gap-2.5 rounded-[var(--radius-control)] border border-border bg-card p-3"
                      >
                        <div className="min-w-0">
                          <p className="line-clamp-2 text-xs font-bold text-foreground sm:text-sm">
                            {candidate.title}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {[
                              candidate.quality,
                              candidate.tracker,
                              candidate.seeders != null ? `${candidate.seeders} seeds` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                        <div className="flex shrink-0 gap-1.5">
                          <Button
                            size="icon"
                            variant="secondary"
                            className="h-9 w-9"
                            disabled={busy}
                            onClick={() => void sendNotify(candidate)}
                            title={t('notify')}
                          >
                            {notifyKey === candidate.releaseKey ? (
                              <Loader2 className="size-4 animate-spin" />
                            ) : (
                              <Send className="size-4" />
                            )}
                            <span className="sr-only">{t('notify')}</span>
                          </Button>
                          <Button
                            size="icon"
                            variant={candidate.pinned ? 'default' : 'secondary'}
                            className="h-9 w-9"
                            disabled={busy || candidate.pinned}
                            onClick={() => pin.mutate({ id: item.id, candidate })}
                            title={
                              candidate.pinned
                                ? t('pinned')
                                : item.pinnedReleaseKey
                                  ? t('replacePin')
                                  : t('pin')
                            }
                          >
                            <Pin className="size-4" />
                            <span className="sr-only">
                              {candidate.pinned
                                ? t('pinned')
                                : item.pinnedReleaseKey
                                  ? t('replacePin')
                                  : t('pin')}
                            </span>
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </div>

        {/* Закреплённый футер как в демо */}
        <DialogFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/95 px-6 py-4">
          <Button
            type="button"
            variant="secondary"
            className="min-h-11 font-bold"
            onClick={() => setOpen(false)}
          >
            {locale === 'ru' ? 'Отмена' : 'Cancel'}
          </Button>
          <Button type="button" className="min-h-11 gap-1.5 font-bold" onClick={save} disabled={busy}>
            {update.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Check className="size-4" aria-hidden />
            )}
            <span>{t('save')}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
