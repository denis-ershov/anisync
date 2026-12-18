'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  CalendarDays,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GalleryHorizontal,
  Gamepad2,
  LayoutDashboard,
  LayoutGrid,
  List,
  Plus,
  Rows3,
  ShieldCheck,
  Star,
  X,
  Zap,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { GameDetailModal } from '@/components/games/game-detail-modal';
import { GameStatusButton } from '@/components/games/game-status-button';
import { GamesSubnav } from '@/components/games/games-subnav';
import { MediaCard, MediaRow, MultiSelectFilter, StateBlock } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { clearModalParams, useSyncUrlQuery, useGameUrl, updateUrl } from '@/hooks/use-url-query-sync';
import {
  isValidDateKey,
  parseDateDayInMonth,
  parseMultiParam,
  serializeMultiParam,
} from '@/lib/ui/url-query';
import { localizeGameGenre } from '@/lib/games/dictionaries';
import {
  buildMonthCalendarMatrix,
  computeBentoWeekTracks,
  computeMosaicColumnTracks,
  dedupeShortPlatformBadges,
  GAME_RELEASES_VIEW_MODES,
  parseMonthParam,
  shiftMonthKey,
  type GameReleasesViewMode,
  type PlatformBadgeTone,
} from '@/lib/games/releases-helpers';
import type {
  GameLibraryEntryDto,
  GameLibraryStatus,
  GameReleaseItemDto,
  GameReleasesMonthResponseDto,
} from '@/lib/games/types';
import { cn } from '@/lib/utils';
import { useRouter } from '@/navigation';

const VIEW_STORAGE_KEY = 'anisync.games.releases.view';

const TONE_DOT: Record<PlatformBadgeTone, string> = {
  pc: 'bg-sky-400',
  ps: 'bg-blue-400',
  xbox: 'bg-emerald-400',
  nintendo: 'bg-rose-400',
  other: 'bg-zinc-400',
};

const TONE_BORDER: Record<PlatformBadgeTone, string> = {
  pc: 'border-sky-400/35',
  ps: 'border-blue-400/35',
  xbox: 'border-emerald-400/35',
  nintendo: 'border-rose-400/35',
  other: 'border-white/15',
};

function PlatformBadges({
  platforms,
  limit = 5,
}: {
  platforms: Array<{ name: string }>;
  limit?: number;
}) {
  const badges = dedupeShortPlatformBadges(platforms, limit);
  if (!badges.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {badges.map((b) => (
        <span
          key={b.label}
          className={cn(
            'inline-flex items-center gap-1 rounded-[4px] border bg-[#0f101a]/85 px-1.5 py-0.5 text-[10px] font-extrabold leading-tight tracking-wide text-[#eef0ff] backdrop-blur-sm',
            TONE_BORDER[b.tone]
          )}
        >
          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', TONE_DOT[b.tone])} aria-hidden />
          {b.label}
        </span>
      ))}
    </div>
  );
}

function getArtUrl(item: GameReleaseItemDto, preferPortrait = false): string | null {
  if (preferPortrait) {
    return item.coverUrl || item.backdropUrl || null;
  }
  return item.backdropUrl || item.coverUrl || null;
}

export function GamesReleasesView() {
  const t = useTranslations('Games');
  const tr = useTranslations('Games.releases');
  const locale = useLocale();
  const isRu = locale === 'ru';
  const intlLocale = isRu ? 'ru-RU' : 'en-US';
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: authLoading } = useAuth();
  const { toast } = useToast();

  const currentMonth = useMemo(() => parseMonthParam(null), []);
  const [monthKey, setMonthKey] = useState<string>(() => {
    const rawMonth = searchParams.get('month');
    const rawDate = searchParams.get('date');
    if (!rawMonth && isValidDateKey(rawDate)) {
      return parseMonthParam(rawDate.slice(0, 7)).key;
    }
    return parseMonthParam(rawMonth).key;
  });
  const [viewMode, setViewMode] = useState<GameReleasesViewMode>(() => {
    const fromUrl = searchParams.get('view') as GameReleasesViewMode | null;
    if (fromUrl && GAME_RELEASES_VIEW_MODES.includes(fromUrl)) return fromUrl;
    return 'bento';
  });
  const [platformFilters, setPlatformFilters] = useState<string[]>(() =>
    parseMultiParam(searchParams.get('platforms') ?? searchParams.get('platform'))
  );
  const [genreFilters, setGenreFilters] = useState<string[]>(() =>
    parseMultiParam(searchParams.get('genres') ?? searchParams.get('genre'))
  );
  const [onlyMine, setOnlyMine] = useState<boolean>(() => searchParams.get('mine') === '1');
  const [hidePorts, setHidePorts] = useState<boolean>(() => searchParams.get('noport') === '1');
  const [flatSort, setFlatSort] = useState<'date' | 'rating' | 'mine'>(() => {
    const raw = searchParams.get('sort');
    return raw === 'rating' || raw === 'mine' ? raw : 'date';
  });
  const rawDate = searchParams.get('date');
  const expandedDay = parseDateDayInMonth(rawDate, monthKey);
  useEffect(() => {
    if (rawDate && !isValidDateKey(rawDate)) {
      updateUrl({ date: null }, false);
    }
  }, [rawDate]);
  const setExpandedDay = (day: number | null) =>
    updateUrl(
      { ...clearModalParams(), date: day ? `${monthKey}-${String(day).padStart(2, '0')}` : null },
      true,
    );

  const [payload, setPayload] = useState<GameReleasesMonthResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [libraryCount, setLibraryCount] = useState<number | undefined>(undefined);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [selectedGameId, setSelectedGameId] = useGameUrl();

  // Восстанавливаем предпочитаемый режим из localStorage, если в URL не задан ?view=
  useEffect(() => {
    if (searchParams.get('view')) return;
    try {
      const saved = window.localStorage.getItem(VIEW_STORAGE_KEY) as GameReleasesViewMode | null;
      if (saved && GAME_RELEASES_VIEW_MODES.includes(saved)) {
        setViewMode(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, [searchParams]);

  const handleChangeView = useCallback((next: GameReleasesViewMode) => {
    setViewMode(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  useSyncUrlQuery(
    {
      month: monthKey,
      view: viewMode,
      platform: serializeMultiParam(platformFilters),
      genre: serializeMultiParam(genreFilters),
      mine: onlyMine ? '1' : '',
      noport: hidePorts ? '1' : '',
      sort: flatSort,
    },
    {
      month: currentMonth.key,
      view: 'bento',
      platform: '',
      genre: '',
      mine: '',
      noport: '',
      sort: 'date',
    }
  );

  const igdbEnabled = Boolean(user?.settings?.igdbEnabled);

  const loadLibraryCount = useCallback(async () => {
    try {
      const res = await fetch('/api/games/library?summary=1', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { counts?: { all?: number } };
      if (typeof data.counts?.all === 'number') {
        setLibraryCount(data.counts.all);
      }
    } catch {
      // non-critical
    }
  }, []);

  const loadMonth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/games/releases?month=${encodeURIComponent(monthKey)}`, {
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as GameReleasesMonthResponseDto & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || tr('loadError'));
      }
      setPayload(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr('loadError'));
    } finally {
      setLoading(false);
    }
  }, [monthKey, tr]);

  useEffect(() => {
    if (authLoading || !igdbEnabled) return;
    void loadLibraryCount();
  }, [authLoading, igdbEnabled, loadLibraryCount]);

  useEffect(() => {
    if (authLoading || !igdbEnabled) return;
    void loadMonth();
  }, [authLoading, igdbEnabled, loadMonth]);

  const parsedMonth = useMemo(() => parseMonthParam(monthKey), [monthKey]);

  const monthTitle = useMemo(() => {
    const dt = new Date(Date.UTC(parsedMonth.year, parsedMonth.month - 1, 1));
    const formatted = new Intl.DateTimeFormat(intlLocale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dt);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }, [parsedMonth, intlLocale]);

  const dowShort = useMemo(() => {
    // 2024-01-01 = Понедельник
    return Array.from({ length: 7 }, (_, i) => {
      const dt = new Date(Date.UTC(2024, 0, 1 + i));
      return new Intl.DateTimeFormat(intlLocale, { weekday: 'short', timeZone: 'UTC' })
        .format(dt)
        .replace('.', '')
        .toUpperCase();
    });
  }, [intlLocale]);

  const formatDayHeader = useCallback(
    (day: number) => {
      const dt = new Date(Date.UTC(parsedMonth.year, parsedMonth.month - 1, day));
      const str = new Intl.DateTimeFormat(intlLocale, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      }).format(dt);
      return str.charAt(0).toUpperCase() + str.slice(1);
    },
    [parsedMonth, intlLocale]
  );

  const formatShortDate = useCallback(
    (day: number) => {
      const dt = new Date(Date.UTC(parsedMonth.year, parsedMonth.month - 1, day));
      const monthShort = new Intl.DateTimeFormat(intlLocale, {
        month: 'short',
        timeZone: 'UTC',
      })
        .format(dt)
        .replace('.', '');
      const dow = (dt.getUTCDay() + 6) % 7;
      return { dayStr: String(day).padStart(2, '0'), monthShort, dowLabel: dowShort[dow] };
    },
    [parsedMonth, intlLocale, dowShort]
  );

  const allItems = useMemo(() => payload?.items ?? [], [payload]);

  const availablePlatforms = useMemo(() => {
    const names = new Set<string>();
    for (const item of allItems) {
      for (const p of item.platforms) {
        if (p.name) names.add(p.name);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [allItems]);

  const availableGenres = useMemo(() => {
    const names = new Set<string>();
    for (const item of allItems) {
      for (const g of item.genres) {
        if (g) names.add(g);
      }
    }
    return Array.from(names).sort((a, b) =>
      localizeGameGenre(a, isRu ? 'ru' : 'en').localeCompare(
        localizeGameGenre(b, isRu ? 'ru' : 'en'),
        intlLocale
      )
    );
  }, [allItems, isRu, intlLocale]);

  const filteredItems = useMemo(() => {
    const platSet = platformFilters.length > 0 ? new Set(platformFilters) : null;
    const genreSet = genreFilters.length > 0 ? new Set(genreFilters) : null;
    return allItems.filter((item) => {
      if (hidePorts && item.isPort) return false;
      if (onlyMine && !item.libraryEntry) return false;
      if (platSet && !item.platforms.some((p) => platSet.has(p.name))) {
        return false;
      }
      if (genreSet && !item.genres.some((g) => genreSet.has(g))) {
        return false;
      }
      return true;
    });
  }, [allItems, hidePorts, onlyMine, platformFilters, genreFilters]);

  const byDay = useMemo(() => {
    const map = new Map<number, GameReleaseItemDto[]>();
    for (const item of filteredItems) {
      const list = map.get(item.releaseDay);
      if (list) list.push(item);
      else map.set(item.releaseDay, [item]);
    }
    return map;
  }, [filteredItems]);

  const countByDay = useMemo(() => {
    const map = new Map<number, number>();
    for (const [day, list] of byDay.entries()) {
      map.set(day, list.length);
    }
    return map;
  }, [byDay]);

  const mineCount = useMemo(
    () => filteredItems.filter((item) => Boolean(item.libraryEntry)).length,
    [filteredItems]
  );

  const heroItem = useMemo(() => {
    if (!allItems.length) return null;
    if (payload?.heroGameId) {
      const found = allItems.find((i) => i.igdbId === payload.heroGameId);
      if (found) return found;
    }
    return allItems.find((i) => Boolean(i.backdropUrl)) ?? allItems[0];
  }, [allItems, payload?.heroGameId]);

  const sortedFlatItems = useMemo(() => {
    return [...filteredItems].sort((a, b) => {
      if (flatSort === 'rating') {
        return (b.igdbRating ?? -1) - (a.igdbRating ?? -1) || a.releaseDay - b.releaseDay;
      }
      if (flatSort === 'mine') {
        return (
          (b.libraryEntry ? 1 : 0) - (a.libraryEntry ? 1 : 0) ||
          a.releaseDay - b.releaseDay
        );
      }
      return (
        a.releaseDay - b.releaseDay ||
        (b.featured ? 1 : 0) - (a.featured ? 1 : 0) ||
        (b.hypes ?? 0) - (a.hypes ?? 0)
      );
    });
  }, [filteredItems, flatSort]);

  const { weeks, daysInMonth } = useMemo(
    () => buildMonthCalendarMatrix(parsedMonth.year, parsedMonth.month),
    [parsedMonth]
  );

  const handleLibraryPatch = useCallback(
    (
      igdbId: number,
      entry: GameLibraryEntryDto | null,
      community?: GameLibraryEntryDto['community']
    ) => {
      setPayload((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          items: prev.items.map((item) =>
            item.igdbId === igdbId
              ? {
                  ...item,
                  libraryEntry: entry,
                  ...(community !== undefined ? { community } : {}),
                }
              : item
          ),
        };
      });
      void loadLibraryCount();
    },
    [loadLibraryCount]
  );

  const handleQuickStatus = useCallback(
    async (item: GameReleaseItemDto, status: GameLibraryStatus) => {
      setBusyId(item.igdbId);
      try {
        const res = await fetch(`/api/games/library/${item.igdbId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status,
            title: item.title,
            slug: item.slug,
            coverUrl: item.coverUrl,
            backdropUrl: item.backdropUrl,
            releaseYear: item.releaseYear,
            firstReleaseDate: item.firstReleaseDate,
            genres: item.genres,
            platforms: item.platforms,
            igdbRating: item.igdbRating,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          entry?: GameLibraryEntryDto;
          error?: string;
        };
        if (!res.ok || !data.entry) {
          throw new Error(data.error || t('saveError'));
        }
        handleLibraryPatch(item.igdbId, data.entry, data.entry.community);
        toast({ title: `${item.title} · ${t('savedToast')}` });
      } catch (err) {
        toast({
          variant: 'destructive',
          title: t('saveError'),
          description: err instanceof Error ? err.message : undefined,
        });
      } finally {
        setBusyId(null);
      }
    },
    [handleLibraryPatch, t, toast]
  );

  const handleRemove = useCallback(
    async (item: GameReleaseItemDto) => {
      setBusyId(item.igdbId);
      try {
        const res = await fetch(`/api/games/library/${item.igdbId}`, { method: 'DELETE' });
        if (!res.ok) throw new Error(t('saveError'));
        handleLibraryPatch(item.igdbId, null);
        toast({ title: `${item.title} · ${t('removedToast')}` });
      } catch (err) {
        toast({
          variant: 'destructive',
          title: t('saveError'),
          description: err instanceof Error ? err.message : undefined,
        });
      } finally {
        setBusyId(null);
      }
    },
    [handleLibraryPatch, t, toast]
  );

  const getPortNote = useCallback(
    (item: GameReleaseItemDto): string | null => {
      if (!item.isPort) return null;
      if (item.portPlatforms.length > 0) {
        return tr('portOn', { platforms: item.portPlatforms.slice(0, 2).join(', ') });
      }
      return tr('portGeneric');
    },
    [tr]
  );

  const viewSwitchItems: Array<{
    id: GameReleasesViewMode;
    label: string;
    icon: typeof CalendarRange;
    group: 'calendar' | 'flat';
  }> = useMemo(
    () => [
      { id: 'mosaic', label: tr('views.mosaic'), icon: CalendarRange, group: 'calendar' },
      { id: 'bento', label: tr('views.bento'), icon: LayoutDashboard, group: 'calendar' },
      { id: 'weeks', label: tr('views.weeks'), icon: Rows3, group: 'calendar' },
      { id: 'frames', label: tr('views.frames'), icon: LayoutGrid, group: 'flat' },
      { id: 'portraits', label: tr('views.portraits'), icon: GalleryHorizontal, group: 'flat' },
      { id: 'list', label: tr('views.list'), icon: List, group: 'flat' },
    ],
    [tr]
  );

  const modeSwitcher = (
    <div
      role="group"
      aria-label={tr('views.ariaLabel')}
      className="inline-flex items-center gap-0.5 rounded-[var(--radius-control)] border border-border bg-card p-1"
    >
      {viewSwitchItems.map((entry, idx) => {
        const Icon = entry.icon;
        const active = viewMode === entry.id;
        const showDivider = idx === 3;
        return (
          <div key={entry.id} className="inline-flex items-center">
            {showDivider ? (
              <span aria-hidden className="mx-1 h-5 w-px bg-border" />
            ) : null}
            <button
              type="button"
              aria-pressed={active}
              aria-label={entry.label}
              title={entry.label}
              onClick={() => handleChangeView(entry.id)}
              className={cn(
                'inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-control)] transition-colors',
                active
                  ? 'bg-accent text-[var(--iris)]'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );

  if (!authLoading && !igdbEnabled) {
    return (
      <>
        <GamesSubnav />
        <div className="mx-auto w-[min(1280px,93%)] py-8">
          <StateBlock
            variant="empty"
            title={t('notConnectedTitle')}
            description={t('notConnectedDescription')}
            actionLabel={t('openIntegrations')}
            onAction={() => router.push('/settings/integrations')}
          />
        </div>
      </>
    );
  }

  /* ----- Переиспользуемые рендеры карточек ----- */
  const renderPosterTile = (item: GameReleaseItemDto, showRating = false, extraClass = '') => {
    const art = getArtUrl(item, false);
    const saved = item.libraryEntry;
    const note = getPortNote(item);
    return (
      <div
        key={item.igdbId}
        className={cn(
          'group/tile relative flex min-h-[126px] cursor-pointer items-end overflow-hidden bg-[#1c1d2a]',
          saved && 'shadow-[inset_0_0_0_2px_var(--iris)]',
          extraClass
        )}
      >
        {art ? (
          <Image
            src={art}
            alt={item.title}
            fill
            sizes="(max-width: 768px) 50vw, 25vw"
            unoptimized
            className="object-cover transition-transform duration-300 group-hover/tile:scale-105"
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center text-muted-foreground/40">
            <Gamepad2 className="h-8 w-8" />
          </div>
        )}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 z-[1] bg-[linear-gradient(180deg,rgba(14,15,24,0.08)_22%,rgba(12,13,22,0.8)_66%,rgba(10,11,18,0.97)_100%)]"
        />
        <button
          type="button"
          aria-label={item.title}
          onClick={() => setSelectedGameId(item.igdbId)}
          className="absolute inset-0 z-[2] cursor-pointer bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--iris)]"
        />

        {/* Быстрый статус в правом верхнем углу */}
        <button
          type="button"
          disabled={busyId === item.igdbId}
          onClick={(e) => {
            e.stopPropagation();
            if (saved) {
              setSelectedGameId(item.igdbId);
            } else {
              void handleQuickStatus(item, 'plan');
            }
          }}
          title={saved ? t(`status.${saved.status}`) : tr('quickAddPlan')}
          className={cn(
            'absolute right-1.5 top-1.5 z-[3] inline-flex h-7 items-center gap-1 rounded-[5px] border px-2 text-[11px] font-extrabold backdrop-blur-md transition-opacity',
            saved
              ? 'border-[var(--iris)]/65 bg-[#332b4b]/90 text-[#efeaff] opacity-100'
              : 'border-white/20 bg-[#0e0f19]/80 text-white opacity-0 hover:border-[var(--iris)] hover:bg-[var(--iris)] hover:text-[#19112f] group-hover/tile:opacity-100 group-focus-within/tile:opacity-100'
          )}
        >
          {saved ? <BookmarkCheck className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
          {saved ? <span>{t(`status.${saved.status}`)}</span> : null}
        </button>

        <div className="pointer-events-none relative z-[2] w-full p-2.5">
          {showRating && item.igdbRating != null ? (
            <span className="mb-1 inline-flex items-center gap-1 rounded-[4px] bg-[#0a0b13]/80 px-1.5 py-0.5 text-[11px] font-extrabold text-[#ffda81]">
              <Star className="h-3 w-3 fill-current" aria-hidden />
              {item.igdbRating}
            </span>
          ) : null}
          <div className="line-clamp-2 text-[13px] font-extrabold leading-snug text-white drop-shadow-[0_1px_8px_rgba(0,0,0,0.85)]">
            {item.title}
          </div>
          {note ? (
            <div className="mt-0.5 truncate text-[11px] font-bold text-[var(--mint)]">{note}</div>
          ) : null}
          <PlatformBadges platforms={item.platforms} limit={4} />
        </div>
      </div>
    );
  };

  const renderSingleShowcaseCard = (item: GameReleaseItemDto) => {
    const art = getArtUrl(item, false);
    const saved = item.libraryEntry;
    const note = getPortNote(item);
    const genre = item.genres[0] ? localizeGameGenre(item.genres[0], isRu ? 'ru' : 'en') : null;
    return (
      <article
        key={item.igdbId}
        className={cn(
          'grid grid-cols-1 overflow-hidden rounded-[var(--radius-panel)] border bg-card transition-colors hover:border-[var(--iris)]/60 md:grid-cols-[minmax(240px,38%)_minmax(0,1fr)]',
          saved ? 'border-[var(--iris)]/55' : 'border-border'
        )}
      >
        <button
          type="button"
          onClick={() => setSelectedGameId(item.igdbId)}
          className="group/shot relative aspect-video w-full overflow-hidden bg-muted text-left md:aspect-auto md:min-h-[196px]"
        >
          {art ? (
            <Image
              src={art}
              alt={item.title}
              fill
              sizes="(max-width: 768px) 100vw, 38vw"
              unoptimized
              className="object-cover transition-transform duration-300 group-hover/shot:scale-105"
            />
          ) : (
            <div className="grid h-full w-full place-items-center text-muted-foreground/40">
              <Gamepad2 className="h-10 w-10" />
            </div>
          )}
          <div className="absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
            {item.igdbRating != null ? (
              <span className="inline-flex items-center gap-1 rounded-[5px] bg-[#0a0b13]/85 px-2 py-0.5 text-xs font-extrabold text-[#ffda81] backdrop-blur-sm">
                <Star className="h-3.5 w-3.5 fill-current" aria-hidden />
                {item.igdbRating}
              </span>
            ) : (
              <span />
            )}
            {saved ? (
              <span className="rounded-[5px] border border-[var(--iris)]/55 bg-[#332b4b]/90 px-2 py-0.5 text-[11px] font-extrabold text-[#f1ebff]">
                {t(`status.${saved.status}`)}
              </span>
            ) : null}
          </div>
        </button>

        <div className="flex flex-col justify-center gap-2 p-4 sm:p-5">
          <button
            type="button"
            onClick={() => setSelectedGameId(item.igdbId)}
            className="text-left text-lg font-extrabold leading-tight tracking-tight text-foreground transition-colors hover:text-[var(--iris)] sm:text-xl"
          >
            {item.title}
          </button>
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            {genre ? <span>{genre}</span> : null}
            {genre && item.studio ? <span>·</span> : null}
            {item.studio ? <span>{item.studio}</span> : null}
            {note ? (
              <span className="font-bold text-[var(--mint)]">· {note}</span>
            ) : null}
          </div>
          {item.summary ? (
            <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {item.summary}
            </p>
          ) : null}
          <PlatformBadges platforms={item.platforms} limit={6} />
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <GameStatusButton
              status={saved?.status ?? null}
              gameTitle={item.title}
              disabled={busyId === item.igdbId}
              onSelectStatus={(s) => void handleQuickStatus(item, s)}
              onRemove={saved ? () => void handleRemove(item) : undefined}
              className="w-auto min-w-[148px]"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-10 gap-1.5 font-bold"
              onClick={() => setSelectedGameId(item.igdbId)}
            >
              <span>{tr('details')}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </article>
    );
  };

  const renderShowcaseGrid = (items: GameReleaseItemDto[]) => {
    if (items.length === 1) return renderSingleShowcaseCard(items[0]);

    // Если при сетке 3 колонки остаётся 1 сирота (4, 7, 10...) — выносим флагман широким баннером сверху
    let lead: GameReleaseItemDto | null = null;
    let rest = items;
    if (items.length >= 4 && items.length % 3 === 1) {
      lead = items.find((i) => i.featured) ?? items[0];
      rest = items.filter((i) => i.igdbId !== lead!.igdbId);
    }

    const grid = (
      <div
        className={cn(
          'grid grid-cols-1 gap-3 sm:grid-cols-2',
          rest.length === 2 ? 'lg:grid-cols-2' : 'lg:grid-cols-3'
        )}
      >
        {rest.map((item) => {
          const art = getArtUrl(item, false);
          const saved = item.libraryEntry;
          const note = getPortNote(item);
          const genre = item.genres[0]
            ? localizeGameGenre(item.genres[0], isRu ? 'ru' : 'en')
            : null;
          return (
            <article
              key={item.igdbId}
              className={cn(
                'flex flex-col overflow-hidden rounded-[var(--radius-panel)] border bg-card transition-colors hover:border-[var(--iris)]/60',
                saved ? 'border-[var(--iris)]/55' : 'border-border'
              )}
            >
              <button
                type="button"
                onClick={() => setSelectedGameId(item.igdbId)}
                className="group/shot relative aspect-video w-full overflow-hidden bg-muted text-left"
              >
                {art ? (
                  <Image
                    src={art}
                    alt={item.title}
                    fill
                    sizes="(max-width: 768px) 100vw, 33vw"
                    unoptimized
                    className="object-cover transition-transform duration-300 group-hover/shot:scale-105"
                  />
                ) : (
                  <div className="grid h-full w-full place-items-center text-muted-foreground/40">
                    <Gamepad2 className="h-8 w-8" />
                  </div>
                )}
                <div className="absolute inset-x-2 top-2 flex items-center justify-between gap-2">
                  {item.igdbRating != null ? (
                    <span className="inline-flex items-center gap-1 rounded-[5px] bg-[#0a0b13]/85 px-2 py-0.5 text-xs font-extrabold text-[#ffda81] backdrop-blur-sm">
                      <Star className="h-3 w-3 fill-current" aria-hidden />
                      {item.igdbRating}
                    </span>
                  ) : (
                    <span />
                  )}
                  {saved ? (
                    <span className="rounded-[5px] border border-[var(--iris)]/55 bg-[#332b4b]/90 px-2 py-0.5 text-[11px] font-extrabold text-[#f1ebff]">
                      {t(`status.${saved.status}`)}
                    </span>
                  ) : null}
                </div>
              </button>
              <div className="flex flex-1 flex-col gap-1.5 p-3.5">
                <button
                  type="button"
                  onClick={() => setSelectedGameId(item.igdbId)}
                  className="line-clamp-2 text-left text-sm font-extrabold leading-snug text-foreground transition-colors hover:text-[var(--iris)]"
                >
                  {item.title}
                </button>
                {note ? (
                  <div className="text-xs font-bold text-[var(--mint)]">{note}</div>
                ) : (
                  <div className="truncate text-xs text-muted-foreground">
                    {[genre, item.studio].filter(Boolean).join(' · ')}
                  </div>
                )}
                <PlatformBadges platforms={item.platforms} limit={5} />
                <div className="mt-auto flex items-center gap-2 pt-2">
                  <GameStatusButton
                    status={saved?.status ?? null}
                    gameTitle={item.title}
                    disabled={busyId === item.igdbId}
                    onSelectStatus={(s) => void handleQuickStatus(item, s)}
                    onRemove={saved ? () => void handleRemove(item) : undefined}
                    className="flex-1"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-10 shrink-0 px-2.5 text-xs font-bold"
                    onClick={() => setSelectedGameId(item.igdbId)}
                  >
                    {tr('details')}
                  </Button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    );

    if (!lead) return grid;
    return (
      <div className="space-y-3">
        {renderSingleShowcaseCard(lead)}
        {grid}
      </div>
    );
  };

  /* ----- Мини-карта чисел 1..31 (для bento и weeks) ----- */
  const renderMiniDateMap = (onJump: (day: number) => void) => (
    <div
      role="navigation"
      aria-label={tr('miniMapAria')}
      className="mb-4 flex gap-1 overflow-x-auto rounded-[var(--radius-panel)] border border-border bg-card/70 p-2.5"
    >
      {Array.from({ length: daysInMonth }, (_, idx) => {
        const day = idx + 1;
        const items = byDay.get(day) ?? [];
        const hasGames = items.length > 0;
        const hasMine = items.some((x) => Boolean(x.libraryEntry));
        const isExp = viewMode === 'bento' && expandedDay === day;
        const dow = (new Date(Date.UTC(parsedMonth.year, parsedMonth.month - 1, day)).getUTCDay() + 6) % 7;
        return (
          <button
            key={day}
            type="button"
            disabled={!hasGames}
            onClick={() => onJump(day)}
            className={cn(
              'flex min-h-12 min-w-[34px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[6px] border px-1 py-1 text-xs font-bold transition-colors',
              !hasGames && 'cursor-default border-transparent text-muted-foreground/40',
              hasGames && !hasMine && !isExp && 'border-border bg-card text-foreground hover:border-[var(--iris)] hover:text-[var(--iris)]',
              hasGames && hasMine && !isExp && 'border-[var(--mint)]/45 bg-[var(--mint)]/10 text-foreground hover:border-[var(--mint)]',
              isExp && 'border-[var(--iris)] bg-accent text-[var(--iris)]'
            )}
          >
            <span className="text-[9px] font-extrabold uppercase opacity-75">{dowShort[dow]}</span>
            <span>{day}</span>
            <span className="flex h-1.5 items-center gap-0.5" aria-hidden>
              {items.slice(0, 4).map((it) => (
                <i
                  key={it.igdbId}
                  className={cn(
                    'h-1 w-1 rounded-full',
                    it.libraryEntry ? 'bg-[var(--mint)]' : 'bg-[var(--iris)]'
                  )}
                />
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );

  /* ----- Режим 1: Мозаичный календарь (как на референсе) ----- */
  const renderMosaicView = () => {
    const { colMax, templateColumns } = computeMosaicColumnTracks(weeks, countByDay);

    const mobileDays = Array.from(byDay.entries()).sort((a, b) => a[0] - b[0]);

    return (
      <>
        <div className="hidden flex-col gap-2 lg:flex">
          <div className="grid items-center gap-2" style={{ gridTemplateColumns: templateColumns }}>
            {dowShort.map((d, idx) => (
              <div
                key={d}
                className={cn(
                  'rounded-[6px] border px-1 py-1.5 text-center text-[11px] font-extrabold tracking-wider',
                  colMax[idx] === 0
                    ? 'border-border/50 bg-card/40 text-muted-foreground/50'
                    : 'border-border bg-card text-foreground'
                )}
              >
                {d}
              </div>
            ))}
          </div>

          {weeks.map((wk, wIdx) => {
            const maxInWeek = Math.max(
              0,
              ...wk.map((c) => (c.inMonth ? (countByDay.get(c.day) ?? 0) : 0))
            );
            const rowHeight =
              maxInWeek === 0 ? 'min-h-[44px]' : maxInWeek >= 4 ? 'min-h-[296px]' : 'min-h-[214px]';

            return (
              <div
                key={wIdx}
                className={cn('grid gap-2', rowHeight)}
                style={{ gridTemplateColumns: templateColumns }}
              >
                {wk.map((cell, cIdx) => {
                  const items = cell.inMonth ? (byDay.get(cell.day) ?? []) : [];
                  if (!items.length) {
                    return (
                      <div
                        key={`${wIdx}-${cIdx}`}
                        className={cn(
                          'relative overflow-hidden rounded-[9px] border border-border/50 bg-card/40',
                          !cell.inMonth && 'opacity-40'
                        )}
                      >
                        <span className="absolute left-2 top-2 select-none text-xs font-bold text-muted-foreground/55">
                          {cell.day}
                        </span>
                      </div>
                    );
                  }

                  const hasMine = items.some((x) => Boolean(x.libraryEntry));
                  const ordered = [...items].sort(
                    (a, b) => (a.featured ? 1 : 0) - (b.featured ? 1 : 0)
                  );
                  const visibleCount = Math.min(ordered.length, 7);
                  const overflowCount = Math.max(0, ordered.length - 6);
                  const displaySlice =
                    overflowCount > 1 ? ordered.slice(0, 6) : ordered.slice(0, 7);

                  const mosaicCls =
                    visibleCount === 1
                      ? 'grid-cols-1'
                      : visibleCount === 2
                        ? 'grid-cols-2'
                        : visibleCount === 3
                          ? 'grid-cols-3'
                          : visibleCount === 4
                            ? 'grid-cols-2 grid-rows-2'
                            : visibleCount <= 6
                              ? 'grid-cols-3 grid-rows-2'
                              : 'grid-cols-4 grid-rows-2';

                  return (
                    <div
                      key={`${wIdx}-${cIdx}`}
                      className={cn(
                        'relative overflow-hidden rounded-[9px] border bg-[#141520]',
                        hasMine
                          ? 'border-[var(--mint)]/55 shadow-[0_0_0_1px_rgba(113,225,196,0.16)]'
                          : 'border-border'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setViewMode('bento');
                          setExpandedDay(cell.day);
                        }}
                        title={tr('openDayFocus')}
                        className="absolute left-0 top-0 z-[4] h-11 w-11 text-left focus-visible:outline-none"
                      >
                        <span
                          aria-hidden
                          className={cn(
                            'absolute inset-0 [clip-path:polygon(0_0,100%_0,0_100%)]',
                            hasMine ? 'bg-[var(--mint)]' : 'bg-[var(--iris)]'
                          )}
                        />
                        <span
                          className={cn(
                            'relative block pl-1.5 pt-1 text-xs font-black leading-none',
                            hasMine ? 'text-[#09211b]' : 'text-[#17112b]'
                          )}
                        >
                          {cell.day}
                        </span>
                      </button>

                      <div className={cn('grid h-full w-full gap-[2px] bg-[#0e0f17]', mosaicCls)}>
                        {displaySlice.map((it, tileIdx) => {
                          const isTallRight =
                            overflowCount <= 1 &&
                            ((visibleCount === 7 && tileIdx === 6) ||
                              (visibleCount === 5 && tileIdx === 4));
                          return renderPosterTile(
                            it,
                            false,
                            isTallRight
                              ? visibleCount === 7
                                ? 'col-start-4 row-span-2 row-start-1'
                                : 'col-start-3 row-span-2 row-start-1'
                              : ''
                          );
                        })}
                        {overflowCount > 1 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setViewMode('bento');
                              setExpandedDay(cell.day);
                            }}
                            className="col-start-4 row-span-2 row-start-1 flex flex-col items-center justify-center gap-1 bg-accent/50 p-2 text-center transition-colors hover:bg-accent"
                          >
                            <span className="text-xl font-black text-[var(--iris)]">
                              +{ordered.length - 6}
                            </span>
                            <span className="text-[11px] font-bold text-foreground">
                              {tr('showAllDay', { count: ordered.length })}
                            </span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        {/* Мобильная лента дней для < lg */}
        <div className="flex flex-col gap-3 lg:hidden">
          {mobileDays.map(([day, items]) => {
            const hasMine = items.some((x) => Boolean(x.libraryEntry));
            return (
              <article
                key={day}
                className="overflow-hidden rounded-[var(--radius-panel)] border border-border bg-card"
              >
                <div className="flex items-center justify-between border-b border-border bg-muted/30 px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5 font-extrabold">
                    <span
                      className={cn(
                        'inline-grid h-7 w-7 place-items-center rounded-[6px] text-xs font-black',
                        hasMine
                          ? 'bg-[var(--mint)] text-[#09211b]'
                          : 'bg-[var(--iris)] text-[#1a1130]'
                      )}
                    >
                      {day}
                    </span>
                    <span className="text-sm">{formatDayHeader(day)}</span>
                  </div>
                  <span className="text-xs font-bold text-muted-foreground">
                    {tr('countReleases', { count: items.length })}
                  </span>
                </div>
                <div
                  className={cn(
                    'grid gap-[2px] bg-[#0e0f17]',
                    items.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                  )}
                >
                  {items.map((it) => renderPosterTile(it, true, 'min-h-[164px]'))}
                </div>
              </article>
            );
          })}
        </div>
      </>
    );
  };

  /* ----- Режим 2: Бенто-недели (гибрид 01 + 03, по умолчанию) ----- */
  const renderBentoView = () => {
    const blocks: React.ReactNode[] = [];
    let emptyDaysAccum: number[] = [];

    const flushEmpty = (key: string) => {
      if (!emptyDaysAccum.length) return;
      const first = emptyDaysAccum[0];
      const last = emptyDaysAccum[emptyDaysAccum.length - 1];
      const daysCopy = [...emptyDaysAccum];
      emptyDaysAccum = [];
      blocks.push(
        <div
          key={key}
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-border/70 bg-card/50 px-4 py-3 text-xs text-muted-foreground"
        >
          <span>
            <b className="text-foreground">
              {first}–{last}
            </b>{' '}
            · {tr('noMajorReleases')}
          </span>
          <div className="flex flex-wrap gap-1">
            {daysCopy.map((n) => (
              <span
                key={n}
                className="grid h-5 w-6 place-items-center rounded-[4px] bg-muted/60 text-[11px] font-bold text-muted-foreground/70"
              >
                {n}
              </span>
            ))}
          </div>
        </div>
      );
    };

    weeks.forEach((wk, wIdx) => {
      const inMonthDays = wk.filter((c) => c.inMonth);
      const activeInWeek = inMonthDays.filter((c) => (countByDay.get(c.day) ?? 0) > 0);

      if (!activeInWeek.length) {
        emptyDaysAccum.push(...inMonthDays.map((c) => c.day));
        return;
      }
      flushEmpty(`empty-${wIdx}`);

      const wkTotal = activeInWeek.reduce((s, c) => s + (countByDay.get(c.day) ?? 0), 0);
      const firstD = inMonthDays[0].day;
      const lastD = inMonthDays[inMonthDays.length - 1].day;
      const maxDayCnt = Math.max(...activeInWeek.map((c) => countByDay.get(c.day) ?? 0));
      const tpl = computeBentoWeekTracks(wk, countByDay);

      const expCell = inMonthDays.find((c) => c.day === expandedDay);
      const expItems = expCell ? (byDay.get(expCell.day) ?? []) : [];
      const expHasMine = expItems.some((x) => Boolean(x.libraryEntry));

      blocks.push(
        <section key={`wk-${wIdx}`} className="space-y-2.5">
          <div className="flex items-center justify-between px-0.5 text-xs">
            <b className="font-extrabold uppercase tracking-wider text-foreground/85">
              {tr('weekTitle', { num: wIdx + 1, from: firstD, to: lastD })}
            </b>
            <span className="font-bold text-muted-foreground">
              {tr('countReleases', { count: wkTotal })}
            </span>
          </div>

          {/* Десктопная бенто-полоса недели */}
          <div
            className={cn(
              'hidden gap-2 lg:grid',
              maxDayCnt >= 4 ? 'min-h-[268px]' : 'min-h-[224px]'
            )}
            style={{ gridTemplateColumns: tpl }}
          >
            {wk.map((cell, cIdx) => {
              const items = cell.inMonth ? (byDay.get(cell.day) ?? []) : [];
              if (!items.length) {
                return (
                  <div
                    key={`${wIdx}-${cIdx}`}
                    className={cn(
                      'flex select-none flex-col items-center justify-between rounded-[9px] border border-border/50 bg-card/40 py-2 text-muted-foreground/55',
                      !cell.inMonth && 'opacity-40'
                    )}
                  >
                    <span className="text-[9px] font-extrabold uppercase">{dowShort[cell.dow]}</span>
                    <span className="text-xs font-bold">{cell.day}</span>
                  </div>
                );
              }

              const hasMine = items.some((x) => Boolean(x.libraryEntry));
              const isExp = expandedDay === cell.day;
              const sorted = [...items].sort(
                (a, b) =>
                  ((b.featured ? 2 : 0) + (b.libraryEntry ? 1 : 0)) -
                  ((a.featured ? 2 : 0) + (a.libraryEntry ? 1 : 0))
              );

              const gridCls =
                sorted.length === 1
                  ? 'grid-cols-1'
                  : sorted.length === 2
                    ? 'grid-cols-2'
                    : sorted.length === 3
                      ? 'grid-cols-3'
                      : 'grid-cols-2 grid-rows-2';

              const showMoreTile = sorted.length >= 5;
              const hiddenItems = showMoreTile ? sorted.slice(3) : [];
              const previewArt = hiddenItems[0] ? getArtUrl(hiddenItems[0], false) : null;

              return (
                <div
                  key={`${wIdx}-${cIdx}`}
                  id={`bento-day-${cell.day}`}
                  className={cn(
                    'relative flex min-w-0 flex-col overflow-hidden rounded-[10px] border bg-[#141520] transition-shadow',
                    isExp
                      ? 'border-[var(--iris)] shadow-[0_0_0_2px_rgba(186,167,255,0.28)]'
                      : hasMine
                        ? 'border-[var(--mint)]/50'
                        : 'border-border'
                  )}
                >
                  <div className="pointer-events-none absolute left-0 top-0 z-[4]">
                    <button
                      type="button"
                      onClick={() => setExpandedDay(isExp ? null : cell.day)}
                      title={isExp ? tr('collapseDay') : tr('expandDay')}
                      className={cn(
                        'pointer-events-auto inline-flex items-center gap-1.5 rounded-br-[9px] px-2.5 py-1.5 text-xs font-black leading-none transition-colors',
                        hasMine
                          ? 'bg-[var(--mint)] text-[#09211b] hover:bg-[#93eed6]'
                          : 'bg-[var(--iris)] text-[#17102c] hover:bg-[#d2c4ff]'
                      )}
                    >
                      <span className="text-[10px] font-extrabold opacity-75">
                        {dowShort[cell.dow]}
                      </span>
                      <span>{cell.day}</span>
                    </button>
                  </div>

                  <div className={cn('grid flex-1 gap-[2px] bg-[#0e0f17]', gridCls)}>
                    {(showMoreTile ? sorted.slice(0, 3) : sorted).map((it) =>
                      renderPosterTile(it, true)
                    )}
                    {showMoreTile ? (
                      <button
                        type="button"
                        aria-expanded={isExp}
                        onClick={() => setExpandedDay(isExp ? null : cell.day)}
                        className="group/more relative flex min-h-[120px] flex-col items-center justify-center gap-1 overflow-hidden bg-[#1b1a2d] p-3 text-center text-white"
                      >
                        {previewArt ? (
                          <Image
                            src={previewArt}
                            alt=""
                            fill
                            sizes="20vw"
                            unoptimized
                            className="object-cover opacity-30 blur-[2px] transition-transform duration-300 group-hover/more:scale-105 group-hover/more:opacity-40"
                          />
                        ) : null}
                        <span
                          aria-hidden
                          className="absolute inset-0 bg-gradient-to-br from-[#2d234c]/80 to-[#11121e]/90"
                        />
                        <span className="relative z-[1] text-2xl font-black leading-none text-[var(--iris)]">
                          {isExp ? tr('collapseShort') : `+${hiddenItems.length}`}
                        </span>
                        <span className="relative z-[1] text-xs font-extrabold text-[#f2efff]">
                          {isExp
                            ? tr('hideDayDrawer')
                            : tr('moreCount', { count: hiddenItems.length })}
                        </span>
                        <span className="relative z-[1] inline-flex items-center gap-1 text-[11px] text-[#c9c4e2]">
                          {isExp ? (
                            tr('allShownBelow', { count: sorted.length })
                          ) : (
                            <>
                              {tr('showAllDay', { count: sorted.length })}
                              <ChevronDown className="h-3.5 w-3.5" />
                            </>
                          )}
                        </span>
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Мобильная лента этой недели */}
          <div className="flex flex-col gap-2.5 lg:hidden">
            {activeInWeek.map((cell) => {
              const items = byDay.get(cell.day) ?? [];
              const hasMine = items.some((x) => Boolean(x.libraryEntry));
              return (
                <article
                  key={cell.day}
                  id={`bento-mob-day-${cell.day}`}
                  className="overflow-hidden rounded-[var(--radius-panel)] border border-border bg-card"
                >
                  <div className="flex items-center justify-between border-b border-border bg-muted/30 px-3.5 py-2.5">
                    <div className="flex items-center gap-2.5 font-extrabold">
                      <span
                        className={cn(
                          'inline-grid h-7 w-7 place-items-center rounded-[6px] text-xs font-black',
                          hasMine
                            ? 'bg-[var(--mint)] text-[#09211b]'
                            : 'bg-[var(--iris)] text-[#1a1130]'
                        )}
                      >
                        {cell.day}
                      </span>
                      <span className="text-sm">{formatDayHeader(cell.day)}</span>
                    </div>
                    <span className="text-xs font-bold text-muted-foreground">
                      {tr('countReleases', { count: items.length })}
                    </span>
                  </div>
                  <div
                    className={cn(
                      'grid gap-[2px] bg-[#0e0f17]',
                      items.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                    )}
                  >
                    {items.map((it) => renderPosterTile(it, true, 'min-h-[164px]'))}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Раскрываемая витрина выбранного дня прямо под неделей */}
          {expCell && expItems.length > 0 ? (
            <div
              id={`bento-drawer-${expCell.day}`}
              className="rounded-[var(--radius-panel)] border border-[var(--iris)]/45 bg-gradient-to-b from-[#1a192b] to-card p-4 shadow-xl"
            >
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className={cn(
                      'grid h-9 w-9 place-items-center rounded-[7px] text-sm font-black',
                      expHasMine
                        ? 'bg-[var(--mint)] text-[#09211b]'
                        : 'bg-[var(--iris)] text-[#17102c]'
                    )}
                  >
                    {expCell.day}
                  </span>
                  <div>
                    <h3 className="text-base font-extrabold leading-tight">
                      {formatDayHeader(expCell.day)}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {tr('countReleases', { count: expItems.length })} · {tr('dayShowcaseHint')}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-9 gap-1.5 text-xs font-bold"
                  onClick={() => setExpandedDay(null)}
                >
                  <X className="h-3.5 w-3.5" />
                  <span>{tr('collapseDay')}</span>
                </Button>
              </div>
              {renderShowcaseGrid(expItems)}
            </div>
          ) : null}
        </section>
      );
    });

    flushEmpty('empty-tail');

    return (
      <>
        {renderMiniDateMap((day) => {
          setExpandedDay(day);
          window.requestAnimationFrame(() => {
            const target =
              document.getElementById(`bento-day-${day}`) ||
              document.getElementById(`bento-mob-day-${day}`);
            target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        })}
        <div className="space-y-4">{blocks}</div>
      </>
    );
  };

  /* ----- Режим 3: Постерные недели (редакционная витрина) ----- */
  const renderWeeksView = () => {
    const blocks: React.ReactNode[] = [];
    let emptyStart: number | null = null;
    let emptyEnd: number | null = null;

    const flushEmpty = (key: string) => {
      if (emptyStart === null || emptyEnd === null) return;
      blocks.push(
        <div
          key={key}
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-panel)] border border-dashed border-border bg-card/40 px-4 py-3.5 text-xs font-semibold text-muted-foreground"
        >
          <span>
            {emptyStart}–{emptyEnd}
          </span>
          <span>{tr('noMajorReleases')}</span>
        </div>
      );
      emptyStart = null;
      emptyEnd = null;
    };

    weeks.forEach((wk, wIdx) => {
      const inMonthDays = wk.filter((c) => c.inMonth);
      const activeDays = inMonthDays.filter((c) => (countByDay.get(c.day) ?? 0) > 0);
      if (!activeDays.length) {
        if (emptyStart === null) emptyStart = inMonthDays[0].day;
        emptyEnd = inMonthDays[inMonthDays.length - 1].day;
        return;
      }
      flushEmpty(`w-empty-${wIdx}`);

      const wkTotal = activeDays.reduce((s, c) => s + (countByDay.get(c.day) ?? 0), 0);
      const firstD = inMonthDays[0].day;
      const lastD = inMonthDays[inMonthDays.length - 1].day;

      blocks.push(
        <section key={`weeks-${wIdx}`} className="space-y-3.5">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h3 className="text-sm font-extrabold uppercase tracking-wider text-foreground/90">
              {tr('weekTitle', { num: wIdx + 1, from: firstD, to: lastD })}
            </h3>
            <span className="text-xs font-bold text-muted-foreground">
              {tr('countReleases', { count: wkTotal })}
            </span>
          </div>

          <div className="space-y-4">
            {activeDays.map((cell) => {
              const items = byDay.get(cell.day) ?? [];
              const hasMine = items.some((x) => Boolean(x.libraryEntry));
              const mineInDay = items.filter((x) => Boolean(x.libraryEntry)).length;
              return (
                <div
                  key={cell.day}
                  id={`weeks-day-${cell.day}`}
                  className="grid grid-cols-1 items-start gap-3 md:grid-cols-[88px_minmax(0,1fr)]"
                >
                  <div
                    className={cn(
                      'flex items-center gap-3 rounded-[var(--radius-panel)] border px-3 py-2.5 md:sticky md:top-20 md:flex-col md:gap-0.5 md:py-3 md:text-center',
                      hasMine
                        ? 'border-[var(--mint)]/45 bg-gradient-to-b from-[var(--mint)]/12 to-card'
                        : 'border-border bg-card'
                    )}
                  >
                    <span
                      className={cn(
                        'text-[11px] font-extrabold uppercase tracking-wider',
                        hasMine ? 'text-[var(--mint)]' : 'text-[var(--iris)]'
                      )}
                    >
                      {dowShort[cell.dow]}
                    </span>
                    <b className="text-xl font-black leading-none tracking-tight md:my-1 md:text-3xl">
                      {String(cell.day).padStart(2, '0')}
                    </b>
                    <span className="ml-auto text-[11px] font-bold text-muted-foreground md:ml-0">
                      {tr('countReleases', { count: items.length })}
                      {mineInDay > 0 ? (
                        <span className="text-[var(--mint)]"> · {mineInDay} ★</span>
                      ) : null}
                    </span>
                  </div>

                  <div>{renderShowcaseGrid(items)}</div>
                </div>
              );
            })}
          </div>
        </section>
      );
    });

    flushEmpty('w-empty-tail');

    return (
      <>
        {renderMiniDateMap((day) => {
          document
            .getElementById(`weeks-day-${day}`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        })}
        <div className="space-y-6">{blocks}</div>
      </>
    );
  };

  /* ----- Режимы 4 & 5: Кадры (frames) и Постеры (portraits) как у аниме ----- */
  const renderFlatGrid = (mode: 'frames' | 'portraits') => (
    <div
      className={cn(
        'grid gap-3 sm:gap-4',
        mode === 'portraits'
          ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
          : 'grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4'
      )}
    >
      {sortedFlatItems.map((item) => {
        const saved = item.libraryEntry;
        const note = getPortNote(item);
        const { dayStr, monthShort, dowLabel } = formatShortDate(item.releaseDay);
        const genre = item.genres[0]
          ? localizeGameGenre(item.genres[0], isRu ? 'ru' : 'en')
          : null;
        return (
          <MediaCard
            key={item.igdbId}
            title={item.title}
            posterUrl={item.coverUrl}
            backdropUrl={item.backdropUrl}
            kind="game"
            mode={mode}
            onOpen={() => setSelectedGameId(item.igdbId)}
            className={saved ? 'border-[var(--mint)]/45' : undefined}
            stamp={
              <span className={saved ? 'text-[var(--mint)]' : undefined}>
                {Number(dayStr)} {monthShort} · {dowLabel}
              </span>
            }
            corner={
              item.igdbRating != null ? (
                <span className="inline-flex items-center gap-1 rounded-[var(--radius-label)] border border-white/15 bg-[#0e101d]/85 px-2 py-1 text-xs font-extrabold text-[#ffda81] backdrop-blur-md">
                  <Star className="h-3 w-3 fill-current" aria-hidden />
                  {item.igdbRating}
                </span>
              ) : undefined
            }
            metaLine={
              <>
                <span className="truncate">
                  {[genre, item.studio].filter(Boolean).join(' · ') || tr('gameFallback')}
                </span>
                {note ? (
                  <span className="shrink-0 font-bold text-[var(--mint)]">{note}</span>
                ) : null}
              </>
            }
            footer={
              <GameStatusButton
                status={saved?.status ?? null}
                gameTitle={item.title}
                disabled={busyId === item.igdbId}
                onSelectStatus={(s) => void handleQuickStatus(item, s)}
                onRemove={saved ? () => void handleRemove(item) : undefined}
                className="w-full"
              />
            }
          >
            <PlatformBadges platforms={item.platforms} limit={mode === 'frames' ? 5 : 4} />
          </MediaCard>
        );
      })}
    </div>
  );

  /* ----- Режим 6: Список (MediaRow как у аниме) ----- */
  const renderListView = () => (
    <div className="rounded-[var(--radius-panel)] border border-border bg-card px-4 sm:px-5">
      {sortedFlatItems.map((item) => {
        const saved = item.libraryEntry;
        const note = getPortNote(item);
        const { dayStr, monthShort, dowLabel } = formatShortDate(item.releaseDay);
        const genre = item.genres[0]
          ? localizeGameGenre(item.genres[0], isRu ? 'ru' : 'en')
          : null;
        return (
          <MediaRow
            key={item.igdbId}
            title={item.title}
            posterUrl={item.coverUrl}
            kind="game"
            onOpen={() => setSelectedGameId(item.igdbId)}
            subtitle={
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={cn(
                      'inline-flex items-center rounded-[4px] border px-1.5 py-0.5 text-[11px] font-extrabold',
                      saved
                        ? 'border-[var(--mint)]/45 bg-[var(--mint)]/10 text-[var(--mint)]'
                        : 'border-border bg-muted/60 text-foreground'
                    )}
                  >
                    {dayStr} {monthShort} · {dowLabel}
                  </span>
                  {note ? (
                    <span className="rounded-[4px] bg-[var(--mint)]/12 px-1.5 py-0.5 text-[11px] font-bold text-[var(--mint)]">
                      {note}
                    </span>
                  ) : null}
                  <span>{[genre, item.studio].filter(Boolean).join(' · ')}</span>
                </div>
                <PlatformBadges platforms={item.platforms} limit={6} />
              </div>
            }
            stat={
              <div className="flex flex-col items-end gap-0.5 text-xs font-bold">
                {item.igdbRating != null ? (
                  <span className="inline-flex items-center gap-1 text-amber-400">
                    <Star className="h-3.5 w-3.5 fill-current" aria-hidden />
                    {item.igdbRating}
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
                {item.igdbRatingCount ? (
                  <span className="text-[11px] font-medium text-muted-foreground">
                    IGDB · {item.igdbRatingCount}
                  </span>
                ) : null}
              </div>
            }
            actions={
              <div className="flex items-center gap-2">
                <GameStatusButton
                  status={saved?.status ?? null}
                  gameTitle={item.title}
                  disabled={busyId === item.igdbId}
                  onSelectStatus={(s) => void handleQuickStatus(item, s)}
                  onRemove={saved ? () => void handleRemove(item) : undefined}
                  className="w-auto min-w-[136px]"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-10 font-bold"
                  onClick={() => setSelectedGameId(item.igdbId)}
                >
                  {tr('details')}
                </Button>
              </div>
            }
          />
        );
      })}
    </div>
  );

  const isFlatMode = viewMode === 'frames' || viewMode === 'portraits' || viewMode === 'list';

  return (
    <>
      <GamesSubnav
        libraryCount={libraryCount}
        releasesCount={allItems.length}
        rightSlot={modeSwitcher}
      />

      <div className="mx-auto w-[min(1280px,93%)] space-y-5 py-5">
        {/* Атмосферная шапка месяца */}
        <section className="relative isolate overflow-hidden rounded-[var(--radius-panel)] border border-white/10 bg-[#141521] p-4 text-white sm:p-6">
          {heroItem?.backdropUrl ? (
            <Image
              src={heroItem.backdropUrl}
              alt=""
              fill
              sizes="100vw"
              unoptimized
              className="-z-20 object-cover object-[center_26%] opacity-50"
            />
          ) : null}
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#11121cf2_0%,#11121cd6_40%,#11121c6e_74%,#11121cc2_100%),linear-gradient(180deg,rgba(16,16,22,0.12)_0%,#11121cf4_100%)]"
          />

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-[12px] border border-[var(--iris)]/40 bg-[var(--iris)]/15 text-[var(--iris)] shadow-lg">
                <CalendarDays className="h-5 w-5" aria-hidden />
              </div>
              <div>
                <h2 className="text-xl font-black uppercase tracking-tight sm:text-3xl">
                  {tr('heroPrefix')}{' '}
                  <span className="font-normal text-[#d6d5ea]">{tr('heroSuffix')}</span>
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-[#c9c7de] sm:text-sm">
                  <span>{monthTitle}</span>
                  <span>·</span>
                  <span>{tr('countReleases', { count: filteredItems.length })}</span>
                  {mineCount > 0 ? (
                    <span className="rounded-full border border-[var(--mint)]/35 bg-[var(--mint)]/15 px-2.5 py-0.5 text-xs font-bold text-[var(--mint)]">
                      {tr('inYourList', { count: mineCount })}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 rounded-[var(--radius-control)] border border-white/15 bg-[#10111c]/80 p-1 backdrop-blur-md">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={tr('prevMonth')}
                className="h-9 w-9 text-white hover:bg-white/10 hover:text-white"
                onClick={() => setMonthKey((prev) => shiftMonthKey(prev, -1))}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="min-w-[132px] px-2 text-center text-sm font-extrabold">
                {monthTitle}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={tr('nextMonth')}
                className="h-9 w-9 text-white hover:bg-white/10 hover:text-white"
                onClick={() => setMonthKey((prev) => shiftMonthKey(prev, 1))}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              {monthKey !== currentMonth.key ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-9 px-2.5 text-xs font-bold text-[var(--iris)] hover:bg-white/10 hover:text-[var(--iris)]"
                  onClick={() => setMonthKey(currentMonth.key)}
                >
                  {tr('todayMonth')}
                </Button>
              ) : null}
            </div>
          </div>

          {/* Панель фильтров */}
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3.5">
            <MultiSelectFilter
              variant="overlay"
              options={availablePlatforms.map((name) => ({ value: name, label: name }))}
              selected={platformFilters}
              onChange={setPlatformFilters}
              placeholder={t('allPlatforms')}
              label={t('allPlatforms')}
              className="w-[180px]"
            />

            {availableGenres.length > 0 ? (
              <MultiSelectFilter
                variant="overlay"
                options={availableGenres.map((g) => ({
                  value: g,
                  label: localizeGameGenre(g, isRu ? 'ru' : 'en'),
                }))}
                selected={genreFilters}
                onChange={setGenreFilters}
                placeholder={t('allGenres')}
                label={t('allGenres')}
                className="w-[180px]"
              />
            ) : null}

            {isFlatMode ? (
              <Select
                value={flatSort}
                onValueChange={(v) => setFlatSort(v as 'date' | 'rating' | 'mine')}
              >
                <SelectTrigger className="h-10 w-[185px] border-white/15 bg-[#141521]/85 text-xs font-bold text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="date">{tr('sort.date')}</SelectItem>
                  <SelectItem value="rating">{tr('sort.rating')}</SelectItem>
                  <SelectItem value="mine">{tr('sort.mine')}</SelectItem>
                </SelectContent>
              </Select>
            ) : null}

            <button
              type="button"
              aria-pressed={onlyMine}
              onClick={() => setOnlyMine((v) => !v)}
              className={cn(
                'inline-flex h-10 items-center gap-1.5 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors',
                onlyMine
                  ? 'border-[var(--mint)] bg-[var(--mint)]/15 text-[#c8fff0]'
                  : 'border-white/15 bg-[#141521]/75 text-[#d7d6ea] hover:border-white/30'
              )}
            >
              <Bookmark className="h-3.5 w-3.5" aria-hidden />
              <span>{tr('filterOnlyMine')}</span>
            </button>

            <button
              type="button"
              aria-pressed={hidePorts}
              onClick={() => setHidePorts((v) => !v)}
              className={cn(
                'inline-flex h-10 items-center gap-1.5 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors',
                hidePorts
                  ? 'border-[var(--iris)] bg-[var(--iris)]/20 text-[#eee6ff]'
                  : 'border-white/15 bg-[#141521]/75 text-[#d7d6ea] hover:border-white/30'
              )}
            >
              <Zap className="h-3.5 w-3.5" aria-hidden />
              <span>{tr('filterNoPorts')}</span>
            </button>

            <div className="ml-auto hidden items-center gap-3.5 text-xs text-[#c3c2d8] md:flex">
              <span className="inline-flex items-center gap-1.5">
                <i className="h-2 w-2 rounded-full bg-[var(--iris)]" aria-hidden />
                {tr('legendRelease')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="h-2 w-2 rounded-full bg-[var(--mint)]" aria-hidden />
                {tr('legendInList')}
              </span>
            </div>
          </div>
        </section>

        {/* Основной контент выбранного режима */}
        {loading ? (
          <StateBlock
            variant={viewMode === 'list' ? 'loading-rows' : 'loading-deck'}
            skeletonCount={8}
          />
        ) : error ? (
          <StateBlock
            variant="error"
            title={tr('loadError')}
            description={error}
            actionLabel={t('retry')}
            onAction={() => void loadMonth()}
          />
        ) : filteredItems.length === 0 ? (
          <StateBlock
            variant="empty"
            title={tr('emptyTitle')}
            description={tr('emptyDescription')}
            actionLabel={
              platformFilters.length > 0 || genreFilters.length > 0 || onlyMine || hidePorts
                ? tr('resetFilters')
                : undefined
            }
            onAction={
              platformFilters.length > 0 || genreFilters.length > 0 || onlyMine || hidePorts
                ? () => {
                    setPlatformFilters([]);
                    setGenreFilters([]);
                    setOnlyMine(false);
                    setHidePorts(false);
                  }
                : undefined
            }
          />
        ) : viewMode === 'mosaic' ? (
          renderMosaicView()
        ) : viewMode === 'bento' ? (
          renderBentoView()
        ) : viewMode === 'weeks' ? (
          renderWeeksView()
        ) : viewMode === 'list' ? (
          renderListView()
        ) : (
          renderFlatGrid(viewMode)
        )}

        {/* Пояснение критериев отбора */}
        <section
          aria-label={tr('criteriaAria')}
          className="grid grid-cols-1 gap-3 rounded-[var(--radius-panel)] border border-border bg-card/70 p-4 md:grid-cols-3"
        >
          <div className="flex items-start gap-2.5">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-[6px] bg-accent/70 text-[var(--iris)]">
              <ShieldCheck className="h-4 w-4" aria-hidden />
            </div>
            <div>
              <b className="block text-xs font-extrabold text-foreground">
                {tr('criteria.qualityTitle')}
              </b>
              <p className="mt-0.5 text-xs text-muted-foreground">{tr('criteria.qualityText')}</p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-[6px] bg-accent/70 text-[var(--iris)]">
              <BookmarkCheck className="h-4 w-4" aria-hidden />
            </div>
            <div>
              <b className="block text-xs font-extrabold text-foreground">
                {tr('criteria.libraryTitle')}
              </b>
              <p className="mt-0.5 text-xs text-muted-foreground">{tr('criteria.libraryText')}</p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-[6px] bg-accent/70 text-[var(--iris)]">
              <Zap className="h-4 w-4" aria-hidden />
            </div>
            <div>
              <b className="block text-xs font-extrabold text-foreground">
                {tr('criteria.portsTitle')}
              </b>
              <p className="mt-0.5 text-xs text-muted-foreground">{tr('criteria.portsText')}</p>
            </div>
          </div>
        </section>
      </div>

      <GameDetailModal
        igdbId={selectedGameId}
        open={selectedGameId !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedGameId(null);
        }}
        onSelectGame={(nextId) => setSelectedGameId(nextId)}
        onLibraryChanged={(id, entry, community) => handleLibraryPatch(id, entry, community)}
      />
    </>
  );
}
