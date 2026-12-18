'use client';

import { updateUrl } from '@/hooks/use-url-query-sync';
import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import {
  ChevronRight,
  Clock,
  Cpu,
  ExternalLink,
  Gamepad2,
  HardDrive,
  Languages,
  Loader2,
  Play,
  Plus,
  Save,
  Star,
  Trash2,
  Trophy,
  Users,
  ZoomIn,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { parseEnumParam } from '@/lib/ui/url-query';
import { useLocale, useTranslations } from 'next-intl';

import {
  ImageLightboxModal,
  MediaDetailDialog,
  VideoPlayerModal,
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
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import {
  localizeGameGenre,
  localizeGameLanguage,
  localizeGameMode,
  localizeGamePerspective,
  localizeGameRegion,
  localizeGameTheme,
} from '@/lib/games/dictionaries';
import type {
  GameDetailDto,
  GameLibraryEntryDto,
  GameLibraryStatus,
} from '@/lib/games/types';
import { cn } from '@/lib/utils';

type GameDetailModalProps = {
  igdbId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectGame?: (igdbId: number) => void;
  onLibraryChanged?: (igdbId: number, entry: GameLibraryEntryDto | null, community: GameLibraryEntryDto['community']) => void;
};

type DetailTab = 'overview' | 'gallery' | 'requirements' | 'similar';

function toHighResIgdbImage(url: string): string {
  return url.replace('/t_screenshot_big/', '/t_1080p/');
}

function formatGameDate(isoDate: string | null | undefined, locale: string): string {
  if (!isoDate) return '—';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function GameDetailModal({
  igdbId,
  open,
  onOpenChange,
  onSelectGame,
  onLibraryChanged,
}: GameDetailModalProps) {
  const t = useTranslations('Games');
  const td = useTranslations('Games.detail');
  const ts = useTranslations('Games.status');
  const locale = useLocale();
  const { toast } = useToast();

  const [game, setGame] = useState<GameDetailDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const params = useSearchParams();
  const activeTab = parseEnumParam(params.get('tab'), ['overview','gallery','requirements','similar'] as const, 'overview');
  const setActiveTab = (tab: DetailTab) => updateUrl({ tab: tab === 'overview' ? null : tab });
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [activeVideoIndex, setActiveVideoIndex] = useState<number | null>(null);

  // Поля формы «Моя библиотека»
  const [favorite, setFavorite] = useState(false);
  const [status, setStatus] = useState<GameLibraryStatus>('plan');
  const [platformId, setPlatformId] = useState<string>('__none__');
  const [personalRating, setPersonalRating] = useState<string>('__none__');
  const [hoursPlayed, setHoursPlayed] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [showNotes, setShowNotes] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !igdbId) {
      setGame(null);
      setLightboxIndex(null);
      setActiveVideoIndex(null);
      setConfirmDelete(false);
      return;
    }
    let cancelled = false;
    // Сбрасываем предыдущую игру до загрузки новой, чтобы исключить редактирование старой записи
    setGame(null);
    setLoading(true);
    setError(null);

    setLightboxIndex(null);
    setActiveVideoIndex(null);
    setConfirmDelete(false);

    fetch(`/api/games/${igdbId}?locale=${locale === 'en' ? 'en' : 'ru'}`, { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.status === 404 || res.status === 403) {
          if (!cancelled) {
            updateUrl({ game: null, tab: null }, false);
            toast({
              variant: 'destructive',
              title: locale === 'ru' ? 'Игра недоступна' : 'Game unavailable',
              description: data.error || undefined,
            });
          }
          return null;
        }
        if (!res.ok) throw new Error(data.error || 'Failed to load game');
        return data.game as GameDetailDto;
      })
      .then((loaded) => {
        if (cancelled || !loaded) return;
        setGame(loaded);
        const entry = loaded.libraryEntry;
        setFavorite(entry?.favorite ?? false);
        setStatus(entry?.status ?? 'plan');
        setPlatformId(entry?.platformId ? String(entry.platformId) : '__none__');
        setPersonalRating(entry?.personalRating ? String(entry.personalRating) : '__none__');
        setHoursPlayed(entry?.hoursPlayed != null ? String(entry.hoursPlayed) : '');
        setNotes(entry?.notes ?? '');
        setShowNotes(Boolean(entry?.notes));
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load game');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, igdbId, locale, toast]);

  const handleSave = async () => {
    if (!game || loading || game.igdbId !== igdbId) return;
    setSaving(true);
    try {
      const selectedPlatform =
        platformId !== '__none__'
          ? game.platforms.find((p) => String(p.id) === platformId) ?? null
          : null;
      const parsedHours = hoursPlayed.trim() ? Number(hoursPlayed.replace(',', '.')) : null;
      const payload = {
        status,
        favorite,
        platformId: selectedPlatform ? selectedPlatform.id : null,
        platformName: selectedPlatform ? selectedPlatform.name : null,
        personalRating: personalRating !== '__none__' ? Number(personalRating) : null,
        hoursPlayed: parsedHours != null && Number.isFinite(parsedHours) ? parsedHours : null,
        notes: notes.trim() || null,
        meta: {
          slug: game.slug,
          title: game.title,
          coverUrl: game.coverUrl,
          backdropUrl: game.backdropUrl,
          releaseYear: game.releaseYear,
          firstReleaseDate: game.firstReleaseDate,
          genres: game.genres,
          platforms: game.platforms,
          igdbRating: game.igdbRating,
        },
      };

      const res = await fetch(`/api/games/library/${game.igdbId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('saveError'));

      const savedEntry = data.entry as GameLibraryEntryDto;
      setGame((prev) => (prev?.igdbId === game.igdbId ? { ...prev, community: savedEntry.community, libraryEntry: savedEntry } : prev));
      onLibraryChanged?.(game.igdbId, savedEntry, savedEntry.community);
      toast({ title: t('savedToast') });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('saveError'),
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!game || loading || game.igdbId !== igdbId) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/games/library/${game.igdbId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('saveError'));
      const { community } = await res.json();
      setGame((prev) => (prev?.igdbId === game.igdbId ? { ...prev, community, libraryEntry: null } : prev));
      setFavorite(false);
      setStatus('plan');
      setPersonalRating('__none__');
      setPlatformId('__none__');
      setNotes('');
      setHoursPlayed('');
      setConfirmDelete(false);
      onLibraryChanged?.(game.igdbId, null, community);
      toast({ title: t('removedToast') });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('saveError'),
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const russianLabel =
    game?.russianSupport === 'audio_and_text'
      ? td('russianAudioText')
      : game?.russianSupport === 'audio'
        ? td('russianAudio')
        : game?.russianSupport === 'text'
          ? td('russianText')
          : td('russianNone');

  const badges: string[] = [];
  if (game?.criticRating) badges.push(`${game.criticRating} Critics`);
  if (game?.ageRatingLabel) badges.push(game.ageRatingLabel);

  const tags = [
    game?.releaseYear,
    game?.genres
      .slice(0, 2)
      .map((g) => localizeGameGenre(g, locale))
      .join(', '),
    game?.developers[0],
  ].filter(Boolean);

  const mediaCount = (game?.screenshots.length ?? 0) + (game?.videos.length ?? 0);

  const lightboxImages = useMemo(
    () =>
      (game?.screenshots ?? []).map((url, idx) => ({
        thumbSrc: url,
        fullSrc: toHighResIgdbImage(url),
        alt: `${game?.title ?? ''} ${idx + 1}`,
      })),
    [game?.screenshots, game?.title],
  );

  const leftColumn = loading ? (
    <div className="flex min-h-[260px] items-center justify-center">
      <Loader2 className="h-7 w-7 animate-spin text-[var(--iris)]" />
    </div>
  ) : error || !game ? (
    <div className="rounded-[var(--radius-panel)] border border-border bg-card p-6 text-sm text-muted-foreground">
      {error || 'Game not found'}
    </div>
  ) : (
    <div className="space-y-5">
      {/* Вкладки карточки игры */}
      <div className="flex flex-wrap items-center gap-1 border-b border-border pb-2">
        {(
          [
            { id: 'overview', label: td('tabs.overview') },
            {
              id: 'gallery',
              label: mediaCount > 0 ? `${td('tabs.gallery')} · ${mediaCount}` : td('tabs.gallery'),
            },
            { id: 'requirements', label: td('tabs.requirements') },
            { id: 'similar', label: td('tabs.similar') },
          ] as Array<{ id: DetailTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              'min-h-9 rounded-[var(--radius-control)] px-3 text-xs font-bold transition-colors sm:text-sm',
              activeTab === tab.id
                ? 'bg-accent text-[var(--iris)]'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' ? (
        <div className="space-y-5">
          {game.localizedSummary || game.summary ? (
            <p className="text-sm leading-relaxed text-foreground/90">
              {game.localizedSummary || game.summary}
            </p>
          ) : null}

          {/* 4 компактные карточки фактов (2×2 сетка без переноса заголовков) */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="min-w-0 rounded-[var(--radius-control)] border border-border bg-card p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                <Users className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{td('mode')}</span>
              </div>
              <div className="mt-1 truncate text-xs font-bold text-foreground">
                {game.gameModes[0] ? localizeGameMode(game.gameModes[0], locale) : '—'}
              </div>
            </div>

            <div className="min-w-0 rounded-[var(--radius-control)] border border-border bg-card p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                <Languages className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{td('russian')}</span>
              </div>
              <div className="mt-1 truncate text-xs font-bold text-foreground">{russianLabel}</div>
            </div>

            <div className="min-w-0 rounded-[var(--radius-control)] border border-border bg-card p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                {game.pcRequirements?.storageHint ? (
                  <>
                    <HardDrive className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{td('storage')}</span>
                  </>
                ) : (
                  <>
                    <Cpu className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{td('engine')}</span>
                  </>
                )}
              </div>
              <div className="mt-1 truncate text-xs font-bold text-foreground">
                {game.pcRequirements?.storageHint || game.engines[0] || '—'}
              </div>
            </div>

            <div className="min-w-0 rounded-[var(--radius-control)] border border-border bg-card p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                <Trophy className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{td('achievements')}</span>
              </div>
              <div className="mt-1 truncate text-xs font-bold text-foreground">
                {game.steamAchievementsCount != null
                  ? td('achievementsSteam', { count: game.steamAchievementsCount })
                  : '—'}
              </div>
            </div>
          </div>

          {/* Превью скриншотов */}
          {game.screenshots.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-extrabold">{td('screenshots')}</h4>
                <button
                  type="button"
                  onClick={() => setActiveTab('gallery')}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[var(--iris)] hover:underline"
                >
                  {td('allCount', { count: game.screenshots.length })}
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {game.screenshots.slice(0, 3).map((url, index) => (
                  <button
                    key={url}
                    type="button"
                    onClick={() => setLightboxIndex(index)}
                    aria-label={`${game.title} — ${locale === 'ru' ? 'увеличить скриншот' : 'enlarge screenshot'} ${index + 1}`}
                    className="group relative aspect-video overflow-hidden rounded-[var(--radius-control)] border border-border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--iris)]"
                  >
                    <Image
                      src={url}
                      alt={`${game.title} screenshot ${index + 1}`}
                      fill
                      sizes="220px"
                      className="object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                    {index === 2 && game.screenshots.length > 3 ? (
                      <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-sm font-extrabold text-white transition-colors group-hover:bg-black/45">
                        +{game.screenshots.length - 3}
                      </span>
                    ) : (
                      <span
                        aria-hidden
                        className="pointer-events-none absolute right-1.5 top-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Время прохождения (IGDB game_time_to_beats) */}
          {game.timeToBeat ? (
            <div className="rounded-[var(--radius-panel)] border border-border bg-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sm font-extrabold">
                  <Clock className="h-4 w-4 text-[var(--iris)]" />
                  {td('timeToBeat')}
                </div>
                {game.timeToBeat.count ? (
                  <span className="text-xs text-muted-foreground">
                    {td('ttbCount', { count: game.timeToBeat.count })}
                  </span>
                ) : null}
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <div className="text-xs text-muted-foreground">{td('ttbMain')}</div>
                  <div className="mt-0.5 text-base font-extrabold text-[var(--iris)]">
                    {game.timeToBeat.hastilyHours != null
                      ? td('hoursShort', { hours: game.timeToBeat.hastilyHours })
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">{td('ttbPlus')}</div>
                  <div className="mt-0.5 text-base font-extrabold text-[var(--iris)]">
                    {game.timeToBeat.normallyHours != null
                      ? td('hoursShort', { hours: game.timeToBeat.normallyHours })
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">{td('ttbComplete')}</div>
                  <div className="mt-0.5 text-base font-extrabold text-[var(--iris)]">
                    {game.timeToBeat.completelyHours != null
                      ? td('hoursShort', { hours: game.timeToBeat.completelyHours })
                      : '—'}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* Об игре */}
          <div className="space-y-2.5">
            <h4 className="text-sm font-extrabold">{td('aboutGame')}</h4>
            <dl className="divide-y divide-border rounded-[var(--radius-control)] border border-border bg-card px-4 text-xs sm:text-sm">
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="shrink-0 text-muted-foreground">{t('community')}</dt>
                <dd className="min-w-0 text-right font-bold">
                  {game.community
                    ? `${game.community.average.toFixed(1)} / 10 · ${t('votes', { count: game.community.count })}`
                    : t('noVotes')}
                </dd>
              </div>
              {game.igdbRating != null ? (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-muted-foreground">{td('igdbPlayers')}</dt>
                  <dd className="min-w-0 text-right font-bold tabular-nums">
                    {td('igdbRatingValue', {
                      rating: game.igdbRating,
                      count: game.igdbRatingCount ?? 0,
                    })}
                  </dd>
                </div>
              ) : null}
              {game.firstReleaseDate ? (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-muted-foreground">{td('firstRelease')}</dt>
                  <dd className="min-w-0 text-right font-bold tabular-nums">
                    {formatGameDate(game.firstReleaseDate, locale)}
                  </dd>
                </div>
              ) : null}
              {game.steamReleaseDate ? (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-muted-foreground">{td('steamReleaseDate')}</dt>
                  <dd className="min-w-0 text-right font-bold tabular-nums">{game.steamReleaseDate}</dd>
                </div>
              ) : null}
              {game.developers.length > 0 ? (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-muted-foreground">{td('developers')}</dt>
                  <dd className="min-w-0 text-right font-bold">{game.developers.join(', ')}</dd>
                </div>
              ) : null}
              {game.publishers.length > 0 ? (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-muted-foreground">{td('publishers')}</dt>
                  <dd className="min-w-0 text-right font-bold">{game.publishers.join(', ')}</dd>
                </div>
              ) : null}
              {game.platforms.length > 0 ? (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-muted-foreground">{td('platforms')}</dt>
                  <dd className="min-w-0 text-right font-bold">
                    {game.platforms.map((p) => p.name).join(', ')}
                  </dd>
                </div>
              ) : null}
              {game.gameModes.length > 0 ? (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-muted-foreground">{td('gameModes')}</dt>
                  <dd className="min-w-0 text-right font-bold">
                    {game.gameModes.map((m) => localizeGameMode(m, locale)).join(', ')}
                  </dd>
                </div>
              ) : null}
              {game.playerPerspectives.length > 0 ? (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-muted-foreground">{td('perspectives')}</dt>
                  <dd className="min-w-0 text-right font-bold">
                    {game.playerPerspectives.map((p) => localizeGamePerspective(p, locale)).join(', ')}
                  </dd>
                </div>
              ) : null}
              {game.engines.length > 0 ? (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-muted-foreground">{td('engines')}</dt>
                  <dd className="min-w-0 text-right font-bold">{game.engines.join(', ')}</dd>
                </div>
              ) : null}
              {game.controllerSupport ? (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-muted-foreground">{td('controllerSupport')}</dt>
                  <dd className="min-w-0 text-right font-bold">
                    {game.controllerSupport.toLowerCase() === 'full'
                      ? td('controllerFull')
                      : game.controllerSupport.toLowerCase() === 'partial'
                        ? td('controllerPartial')
                        : game.controllerSupport}
                  </dd>
                </div>
              ) : null}
              {game.themes.length > 0 ? (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-muted-foreground">{td('themes')}</dt>
                  <dd className="min-w-0 text-right font-bold">
                    {game.themes.map((th) => localizeGameTheme(th, locale)).join(', ')}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>

          {/* Даты выхода по платформам */}
          {game.releaseDatesByPlatform.length > 0 ? (
            <div className="space-y-2">
              <h4 className="text-sm font-extrabold">{td('releaseDatesByPlatform')}</h4>
              <div className="grid grid-cols-1 gap-1.5 rounded-[var(--radius-control)] border border-border bg-card px-4 py-2.5 text-xs sm:grid-cols-2">
                {game.releaseDatesByPlatform.map((item) => (
                  <div
                    key={`${item.platformName}-${item.region ?? ''}-${item.date || item.human}`}
                    className="flex items-center justify-between gap-2 py-1"
                  >
                    <span className="truncate font-semibold text-muted-foreground">
                      {item.platformName}
                      {item.region ? ` · ${localizeGameRegion(item.region, locale)}` : ''}
                    </span>
                    <span className="shrink-0 font-bold tabular-nums text-foreground">
                      {item.precision === 'day' && item.date
                        ? formatGameDate(item.date, locale)
                        : item.human || 'TBA'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Языки (озвучка, субтитры, полный список Steam) */}
          {game.languages.audio.length > 0 ||
          game.languages.subtitles.length > 0 ||
          game.languages.steamLanguagesText ? (
            <div className="space-y-2">
              <h4 className="text-sm font-extrabold">{td('languagesSection')}</h4>
              <div className="space-y-2 rounded-[var(--radius-control)] border border-border bg-card p-4 text-xs">
                {game.languages.audio.length > 0 ? (
                  <div>
                    <span className="font-bold text-muted-foreground">{td('audioLanguages')}: </span>
                    <span className="text-foreground/90">
                      {game.languages.audio.map((l) => localizeGameLanguage(l, locale)).join(', ')}
                    </span>
                  </div>
                ) : null}
                {game.languages.subtitles.length > 0 ? (
                  <div>
                    <span className="font-bold text-muted-foreground">{td('subtitleLanguages')}: </span>
                    <span className="text-foreground/90">
                      {game.languages.subtitles.map((l) => localizeGameLanguage(l, locale)).join(', ')}
                    </span>
                  </div>
                ) : null}
                {game.languages.steamLanguagesText ? (
                  <div>
                    <span className="font-bold text-muted-foreground">{td('steamLanguages')}: </span>
                    <span className="text-foreground/80">{game.languages.steamLanguagesText}</span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* DLC */}
          {game.dlcs.length > 0 ? (
            <div className="space-y-2.5">
              <h4 className="text-sm font-extrabold">{td('dlcs')}</h4>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {game.dlcs.slice(0, 6).map((dlc) => (
                  <button
                    key={dlc.igdbId}
                    type="button"
                    onClick={() => onSelectGame?.(dlc.igdbId)}
                    className="flex items-center gap-2.5 rounded-[var(--radius-control)] border border-border bg-card p-2 text-left transition-colors hover:border-[var(--iris)]/60"
                  >
                    <div className="relative h-12 w-9 shrink-0 overflow-hidden rounded bg-muted">
                      {dlc.coverUrl ? (
                        <Image src={dlc.coverUrl} alt={dlc.title} fill sizes="36px" className="object-cover" />
                      ) : null}
                    </div>
                    <div className="min-w-0">
                      <div className="line-clamp-2 text-xs font-bold">{dlc.title}</div>
                      {dlc.releaseYear ? (
                        <div className="text-[11px] text-muted-foreground">{dlc.releaseYear}</div>
                      ) : null}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {activeTab === 'gallery' ? (
        <div className="space-y-4">
          {game.screenshots.length > 0 ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {game.screenshots.map((url, idx) => (
                <button
                  key={url}
                  type="button"
                  onClick={() => setLightboxIndex(idx)}
                  aria-label={`${game.title} — ${locale === 'ru' ? 'увеличить скриншот' : 'enlarge screenshot'} ${idx + 1}`}
                  className="group relative aspect-video overflow-hidden rounded-[var(--radius-control)] border border-border bg-muted transition-colors hover:border-[var(--iris)]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--iris)]"
                >
                  <Image
                    src={url}
                    alt={`${game.title} ${idx + 1}`}
                    fill
                    sizes="240px"
                    className="object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          {game.videos.length > 0 ? (
            <div className="space-y-2.5">
              <h4 className="text-sm font-extrabold">{td('trailers')}</h4>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {game.videos.map((v, idx) => (
                  <button
                    key={v.videoId}
                    type="button"
                    onClick={() => setActiveVideoIndex(idx)}
                    aria-label={`${locale === 'ru' ? 'Смотреть видео' : 'Play video'}: ${v.name}`}
                    className="group relative flex aspect-video items-end overflow-hidden rounded-[var(--radius-control)] border border-border bg-black p-3 text-left transition-colors hover:border-[var(--iris)]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--iris)]"
                  >
                    <Image
                      src={`https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`}
                      alt={v.name}
                      fill
                      sizes="320px"
                      className="object-cover opacity-80 transition-transform duration-200 group-hover:scale-105"
                    />
                    <span
                      aria-hidden
                      className="pointer-events-none absolute left-1/2 top-1/2 z-10 inline-flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white shadow-lg backdrop-blur-sm transition-all duration-200 group-hover:scale-110 group-hover:border-[var(--iris)] group-hover:bg-[var(--iris)] group-hover:text-[var(--iris-ink)]"
                    >
                      <Play className="ml-0.5 h-5 w-5 fill-current" />
                    </span>
                    <span className="relative z-10 inline-flex max-w-full items-center gap-1.5 truncate rounded bg-black/75 px-2 py-1 text-xs font-bold text-white backdrop-blur-sm">
                      <span className="truncate">{v.name}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {game.screenshots.length === 0 && game.videos.length === 0 ? (
            <p className="text-sm text-muted-foreground">{td('noGallery')}</p>
          ) : null}
        </div>
      ) : null}

      {activeTab === 'requirements' ? (
        <div className="space-y-4">
          {game.pcRequirements ? (
            <>
              {game.pcRequirements.minimum ? (
                <div className="rounded-[var(--radius-control)] border border-border bg-card p-4">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                    {td('minRequirements')}
                  </h4>
                  <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground/90">
                    {game.pcRequirements.minimum}
                  </pre>
                </div>
              ) : null}
              {game.pcRequirements.recommended ? (
                <div className="rounded-[var(--radius-control)] border border-border bg-card p-4">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                    {td('recRequirements')}
                  </h4>
                  <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground/90">
                    {game.pcRequirements.recommended}
                  </pre>
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{td('noRequirements')}</p>
          )}
        </div>
      ) : null}

      {activeTab === 'similar' ? (
        game.similarGames.length > 0 ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {game.similarGames.map((sim) => (
              <button
                key={sim.igdbId}
                type="button"
                onClick={() => onSelectGame?.(sim.igdbId)}
                className="group overflow-hidden rounded-[var(--radius-control)] border border-border bg-card text-left transition-colors hover:border-[var(--iris)]/60"
              >
                <div className="relative aspect-[3/4] w-full bg-muted">
                  {sim.coverUrl ? (
                    <Image
                      src={sim.coverUrl}
                      alt={sim.title}
                      fill
                      sizes="180px"
                      className="object-cover transition-transform group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-muted-foreground">
                      <Gamepad2 className="h-7 w-7 opacity-40" />
                    </div>
                  )}
                  {sim.igdbRating ? (
                    <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-bold text-amber-300">
                      <Star className="h-3 w-3 fill-current" />
                      {sim.igdbRating}
                    </span>
                  ) : null}
                </div>
                <div className="p-2.5">
                  <div className="line-clamp-2 text-xs font-bold">{sim.title}</div>
                  {sim.releaseYear ? (
                    <div className="mt-0.5 text-[11px] text-muted-foreground">{sim.releaseYear}</div>
                  ) : null}
                </div>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{td('noSimilar')}</p>
        )
      ) : null}
    </div>
  );

  const rightColumn = game && !loading && game.igdbId === igdbId ? (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm font-extrabold">
        <Gamepad2 className="h-4 w-4 text-[var(--iris)]" />
        {td('myLibrary')}
      </div>

      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="size-4 accent-[var(--iris)]" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} />
        {t('favorite')}
      </label>
      <div className="space-y-1.5">
        <Label className="text-xs font-bold text-muted-foreground">{td('listLabel')}</Label>
        <Select value={status} onValueChange={(v) => setStatus(v as GameLibraryStatus)}>
          <SelectTrigger className="min-h-10 bg-background">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(['plan', 'playing', 'completed', 'on_hold', 'dropped'] as GameLibraryStatus[]).map((st) => (
              <SelectItem key={st} value={st}>
                {ts(st)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs font-bold text-muted-foreground">{td('platformLabel')}</Label>
        <Select value={platformId} onValueChange={setPlatformId}>
          <SelectTrigger className="min-h-10 bg-background">
            <SelectValue placeholder={td('platformLater')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">{td('platformLater')}</SelectItem>
            {game.platforms.map((p) => (
              <SelectItem key={p.id} value={String(p.id)}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs font-bold text-muted-foreground">{td('ratingLabel')}</Label>
        <p className="text-xs text-muted-foreground">{t('ratingHint')}</p>
        <Select value={personalRating} onValueChange={setPersonalRating}>
          <SelectTrigger className="min-h-10 bg-background">
            <SelectValue placeholder={td('noRating')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">{td('noRating')}</SelectItem>
            {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n} / 10
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="game-hours-input" className="text-xs font-bold text-muted-foreground">
          {td('hoursLabel')}
        </Label>
        <Input
          id="game-hours-input"
          type="number"
          min={0}
          step="0.5"
          placeholder={td('hoursPlaceholder')}
          value={hoursPlayed}
          onChange={(e) => setHoursPlayed(e.target.value)}
          className="min-h-10 bg-background"
        />
      </div>

      {showNotes ? (
        <div className="space-y-1.5">
          <Label htmlFor="game-notes-input" className="text-xs font-bold text-muted-foreground">
            {td('addNote')}
          </Label>
          <Textarea
            id="game-notes-input"
            rows={3}
            placeholder={td('notePlaceholder')}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="bg-background text-xs"
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setShowNotes(true)}
          className="text-xs font-bold text-[var(--iris)] hover:underline"
        >
          ▸ {td('addNote')}
        </button>
      )}

      <div className="space-y-2 pt-1">
        <Button className="min-h-11 w-full font-bold" onClick={handleSave} disabled={saving}>
          {saving ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : game.libraryEntry ? (
            <Save className="mr-2 h-4 w-4" />
          ) : (
            <Plus className="mr-2 h-4 w-4" />
          )}
          {game.libraryEntry ? td('saveChanges') : td('addToList')}
        </Button>

        {game.libraryEntry ? (
          confirmDelete ? (
            <div className="rounded-[var(--radius-control)] border border-destructive/40 bg-destructive/10 p-3 space-y-2">
              <p className="text-xs font-bold text-destructive">{td('confirmDeletePrompt')}</p>
              <div className="flex items-center gap-2">
                <Button
                  variant="destructive"
                  size="sm"
                  className="min-h-9 flex-1 text-xs font-bold"
                  onClick={handleDelete}
                  disabled={saving}
                >
                  {td('confirmDeleteYes')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-9 flex-1 text-xs font-bold"
                  onClick={() => setConfirmDelete(false)}
                  disabled={saving}
                >
                  {td('confirmDeleteCancel')}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="min-h-9 w-full text-xs font-bold text-destructive hover:text-destructive"
              onClick={() => setConfirmDelete(true)}
              disabled={saving}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              {td('removeFromList')}
            </Button>
          )
        ) : null}
      </div>

      {/* Внешние ссылки */}
      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3 text-xs font-bold text-muted-foreground">
        {game.websites.igdb ? (
          <a
            href={game.websites.igdb}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:text-foreground"
          >
            IGDB <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
        {game.websites.steam ? (
          <a
            href={game.websites.steam}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:text-foreground"
          >
            Steam <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
        {game.websites.official ? (
          <a
            href={game.websites.official}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:text-foreground"
          >
            {td('websiteOfficial')} <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
      </div>
    </div>
  ) : null;

  return (
    <>
      <MediaDetailDialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && (lightboxIndex !== null || activeVideoIndex !== null)) return;
          onOpenChange(nextOpen);
        }}
        title={game?.title || ''}
        posterUrl={game?.coverUrl}
        backdropUrl={game?.backdropUrl}
        rating={game?.igdbRating != null ? `${game.igdbRating} IGDB` : null}
        badges={badges}
        tags={tags}
        leftColumn={leftColumn}
        rightColumn={rightColumn}
      />

      <ImageLightboxModal
        images={lightboxImages}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
        title={game?.title}
      />

      <VideoPlayerModal
        videos={game?.videos ?? []}
        activeIndex={activeVideoIndex}
        onActiveIndexChange={setActiveVideoIndex}
        title={game?.title}
      />
    </>
  );
}
