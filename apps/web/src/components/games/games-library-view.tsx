'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Loader2, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { GameCard } from '@/components/games/game-card';
import { GameDetailModal } from '@/components/games/game-detail-modal';
import { GamesSubnav } from '@/components/games/games-subnav';
import { MultiSelectFilter, StateBlock } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { useSyncUrlQuery, useGameUrl, updateUrl } from '@/hooks/use-url-query-sync';
import { localizeGameGenre } from '@/lib/games/dictionaries';
import type { GameLibraryEntryDto, GameLibraryStatus } from '@/lib/games/types';
import { parseMultiParam, serializeMultiParam, toggleMultiValue } from '@/lib/ui/url-query';
import { cn } from '@/lib/utils';
import { useRouter } from '@/navigation';

type StatusTab = 'all' | 'favorites' | GameLibraryStatus;
type LibrarySort = 'updated' | 'rating' | 'personal' | 'year';

const GAME_STATUS_LIST: readonly GameLibraryStatus[] = [
  'plan',
  'playing',
  'completed',
  'on_hold',
  'dropped',
];

const DEFAULT_QUERY = {
  status: '',
  favorites: '',
  q: '',
  platform: '',
  genre: '',
  sort: 'updated',
};

export function GamesLibraryView() {
  const t = useTranslations('Games');
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: authLoading } = useAuth();
  const { toast } = useToast();

  const [selectedStatuses, setSelectedStatuses] = useState<GameLibraryStatus[]>(() =>
    parseMultiParam(searchParams.get('status'), GAME_STATUS_LIST)
  );
  const [onlyFavorites, setOnlyFavorites] = useState<boolean>(
    () =>
      searchParams.get('favorites') === '1' ||
      parseMultiParam(searchParams.get('status')).includes('favorites')
  );
  const [searchInput, setSearchInput] = useState(() => searchParams.get('q') ?? '');
  const [debouncedQuery, setDebouncedQuery] = useState(() => searchParams.get('q') ?? '');
  const [platformFilters, setPlatformFilters] = useState<string[]>(() =>
    parseMultiParam(searchParams.get('platforms') ?? searchParams.get('platform'))
  );
  const [genreFilters, setGenreFilters] = useState<string[]>(() =>
    parseMultiParam(searchParams.get('genres') ?? searchParams.get('genre'))
  );
  const [sort, setSort] = useState<LibrarySort>(() => {
    const raw = searchParams.get('sort') as LibrarySort | null;
    return raw && ['updated', 'rating', 'personal', 'year'].includes(raw) ? raw : 'updated';
  });

  const [items, setItems] = useState<GameLibraryEntryDto[]>([]);
  const [counts, setCounts] = useState<Record<StatusTab, number>>({
    all: 0,
    favorites: 0,
    plan: 0,
    playing: 0,
    completed: 0,
    on_hold: 0,
    dropped: 0,
  });
  const [facets, setFacets] = useState<{ platforms: string[]; genres: string[] }>({
    platforms: [],
    genres: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const restorePage = useRef(Math.min(1000000, Math.max(1, Number.parseInt(searchParams.get('page') ?? '', 10) || 1)));
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [selectedGameId, setSelectedGameId] = useGameUrl();

  const abortRef = useRef<AbortController | null>(null);
  const igdbEnabled = Boolean(user?.settings?.igdbEnabled);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useSyncUrlQuery(
    {
      status: serializeMultiParam(selectedStatuses),
      favorites: onlyFavorites ? '1' : '',
      q: debouncedQuery,
      platform: serializeMultiParam(platformFilters),
      genre: serializeMultiParam(genreFilters),
      sort,
    },
    DEFAULT_QUERY
  );

  const loadLibrary = useCallback(
    async (targetPage = 1, append = false) => {
      if (!igdbEnabled) {
        setLoading(false);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        const qs = new URLSearchParams();
        if (selectedStatuses.length > 0) qs.set('status', serializeMultiParam(selectedStatuses));
        if (onlyFavorites) qs.set('favorites', '1');
        if (debouncedQuery) qs.set('q', debouncedQuery);
        if (platformFilters.length > 0) qs.set('platforms', serializeMultiParam(platformFilters));
        if (genreFilters.length > 0) qs.set('genres', serializeMultiParam(genreFilters));
        qs.set('sort', sort);
        qs.set('page', String(targetPage));
        qs.set('pageSize', '24');

        const res = await fetch(`/api/games/library?${qs.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load library');
        }

        if (controller.signal.aborted) return;
        restorePage.current = 1;
        const fetched = (data.items ?? []) as GameLibraryEntryDto[];
        setItems((prev) => {
          if (!append) return fetched;
          const seen = new Set(prev.map((g) => g.igdbId));
          return [...prev, ...fetched.filter((g) => !seen.has(g.igdbId))];
        });
        if (controller.signal.aborted) return;
        setPage(targetPage);
        updateUrl({ page: targetPage > 1 ? targetPage : null });
        setHasMore(Boolean(data.hasMore));
        if (data.counts) {
          setCounts(data.counts);
        }
        if (data.facets) {
          setFacets(data.facets);
        }
        return Boolean(data.hasMore);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load library');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [igdbEnabled, selectedStatuses, onlyFavorites, debouncedQuery, platformFilters, genreFilters, sort]
  );

  useEffect(() => {
    if (authLoading) return;
    const target = restorePage.current;
    let cancelled = false;
    // Восстанавливаем до четырёх страниц. Для глубокой ссылки сразу запрашиваем её страницу.
    void (async () => {
      const first = target > 4 ? target : 1;
      for (let n = first; n <= target && !cancelled; n++) {
        const more = await loadLibrary(n, n !== first);
        if (!more) break;
      }
    })();
    
    return () => { cancelled = true; abortRef.current?.abort(); };
  }, [authLoading, loadLibrary]);

  const handleStatusChange = async (item: GameLibraryEntryDto, nextStatus: GameLibraryStatus) => {
    setBusyId(item.igdbId);
    try {
      const res = await fetch(`/api/games/library/${item.igdbId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error(t('saveError'));
      await loadLibrary();
      toast({ title: t('savedToast') });
    } catch {
      toast({ variant: 'destructive', title: t('saveError') });
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (igdbId: number) => {
    setBusyId(igdbId);
    try {
      const res = await fetch(`/api/games/library/${igdbId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('saveError'));
      await loadLibrary();
      toast({ title: t('removedToast') });
    } catch {
      toast({ variant: 'destructive', title: t('saveError') });
    } finally {
      setBusyId(null);
    }
  };

  if (!authLoading && !igdbEnabled) {
    return (
      <div>
        <GamesSubnav />
        <div className="mx-auto w-[min(1280px,93%)] py-10">
          <StateBlock
            variant="empty"
            title={t('notConnectedTitle')}
            description={t('notConnectedDescription')}
            actionLabel={t('openIntegrations')}
            onAction={() => router.push('/settings/integrations')}
          />
        </div>
      </div>
    );
  }

  return (
    <div>
      <GamesSubnav libraryCount={counts.all} />

      <div className="mx-auto w-[min(1280px,93%)] space-y-5 py-6">
        {/* Пилюли статусов (мультивыбор + независимый фильтр «Избранное») */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={selectedStatuses.length === 0 && !onlyFavorites}
            onClick={() => {
              setSelectedStatuses([]);
              setOnlyFavorites(false);
            }}
            className={cn(
              'inline-flex min-h-9 items-center gap-2 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors sm:text-sm',
              selectedStatuses.length === 0 && !onlyFavorites
                ? 'border-[var(--iris)]/50 bg-accent text-[var(--iris)]'
                : 'border-border bg-card text-muted-foreground hover:text-foreground'
            )}
          >
            <span>{t('status.all')}</span>
            <span className="rounded bg-background/60 px-1.5 py-0.5 text-[11px]">
              {counts.all ?? 0}
            </span>
          </button>

          <button
            type="button"
            aria-pressed={onlyFavorites}
            onClick={() => setOnlyFavorites((v) => !v)}
            className={cn(
              'inline-flex min-h-9 items-center gap-2 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors sm:text-sm',
              onlyFavorites
                ? 'border-rose-400/60 bg-rose-500/15 text-rose-300'
                : 'border-border bg-card text-muted-foreground hover:text-foreground'
            )}
          >
            <span>{t('status.favorites')}</span>
            <span className="rounded bg-background/60 px-1.5 py-0.5 text-[11px]">
              {counts.favorites ?? 0}
            </span>
          </button>

          {GAME_STATUS_LIST.map((st) => {
            const active = selectedStatuses.includes(st);
            return (
              <button
                key={st}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedStatuses((prev) => toggleMultiValue(prev, st))}
                className={cn(
                  'inline-flex min-h-9 items-center gap-2 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors sm:text-sm',
                  active
                    ? 'border-[var(--iris)]/50 bg-accent text-[var(--iris)]'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                )}
              >
                <span>{t(`status.${st}`)}</span>
                <span className="rounded bg-background/60 px-1.5 py-0.5 text-[11px]">
                  {counts[st] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        {/* Заголовок + фильтры */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="text-lg font-extrabold tracking-tight">
            {t('inLibrary')} · {items.length}
          </h2>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
            <div className="relative min-w-0 sm:col-span-2 lg:w-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="min-h-10 bg-card pl-9"
              />
            </div>

            {facets.platforms.length > 0 ? (
              <MultiSelectFilter
                options={facets.platforms.map((p) => ({ value: p, label: p }))}
                selected={platformFilters}
                onChange={setPlatformFilters}
                placeholder={t('allPlatforms')}
                label={t('allPlatforms')}
                className="w-full lg:w-44"
              />
            ) : null}

            {facets.genres.length > 0 ? (
              <MultiSelectFilter
                options={facets.genres.map((g) => ({
                  value: g,
                  label: localizeGameGenre(g, locale),
                }))}
                selected={genreFilters}
                onChange={setGenreFilters}
                placeholder={t('allGenres')}
                label={t('allGenres')}
                className="w-full lg:w-44"
              />
            ) : null}

            <Select value={sort} onValueChange={(v) => setSort(v as LibrarySort)}>
              <SelectTrigger className="min-h-10 bg-card lg:w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="updated">{t('sort.newest')}</SelectItem>
                <SelectItem value="rating">{t('sort.rating')}</SelectItem>
                <SelectItem value="personal">{t('detail.ratingLabel')}</SelectItem>
                <SelectItem value="year">{t('detail.firstRelease')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Сетка библиотеки / ошибка / пустое состояние */}
        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="aspect-[3/4.6] animate-pulse rounded-[var(--radius-panel)] border border-border bg-card"
              />
            ))}
          </div>
        ) : error ? (
          <StateBlock
            variant="error"
            title={error}
            actionLabel={t('retry')}
            onAction={() => void loadLibrary()}
          />
        ) : items.length === 0 ? (
          <StateBlock
            variant="empty"
            title={t('emptyLibrary')}
            description={t('emptyLibraryHint')}
            actionLabel={t('openCatalog')}
            onAction={() => router.push('/games/catalog')}
          />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {items.map((item) => (
                <GameCard
                  key={item.igdbId}
                  game={{
                    igdbId: item.igdbId,
                    title: item.title,
                    coverUrl: item.coverUrl,
                    releaseYear: item.releaseYear,
                    genres: item.genres,
                    igdbRating: item.igdbRating,
                    favorite: item.favorite,
                    community: item.community,
                    status: item.status,
                    platformName: item.platformName,
                    personalRating: item.personalRating,
                  }}
                  busy={busyId === item.igdbId}
                  onOpen={() => setSelectedGameId(item.igdbId)}
                  onSelectStatus={(nextStatus) => handleStatusChange(item, nextStatus)}
                  onRemove={() => handleRemove(item.igdbId)}
                />
              ))}
            </div>

            {hasMore ? (
              <div className="flex justify-center pt-2">
                <Button
                  variant="secondary"
                  className="min-h-11 px-6 font-bold"
                  disabled={loadingMore}
                  onClick={() => void loadLibrary(page + 1, true)}
                >
                  {loadingMore ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {t('loadMore')}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>

      <GameDetailModal
        igdbId={selectedGameId}
        open={selectedGameId !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedGameId(null);
        }}
        onSelectGame={(nextId) => setSelectedGameId(nextId)}
        onLibraryChanged={() => {
          void loadLibrary();
        }}
      />
    </div>
  );
}
