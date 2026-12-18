'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { localizeGameGenre } from '@/lib/games/dictionaries';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  Loader2,
  Plus,
  Search,
  Star,
} from 'lucide-react';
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
import { parseMultiParam, serializeMultiParam } from '@/lib/ui/url-query';
import {
  GAME_GENRES_FILTER,
  GAME_PLATFORMS_FILTER,
  type GameCatalogCardDto,
  type GameCatalogSort,
  type GameLibraryEntryDto,
  type GameLibraryStatus,
} from '@/lib/games/types';
import { useRouter } from '@/navigation';

const DEFAULT_QUERY = {
  q: '',
  platform: '',
  genre: '',
  sort: 'trending',
};

export function GamesCatalogView() {
  const t = useTranslations('Games');
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: authLoading } = useAuth();
  const { toast } = useToast();

  const [searchInput, setSearchInput] = useState(() => searchParams.get('q') ?? '');
  const [debouncedQuery, setDebouncedQuery] = useState(() => searchParams.get('q') ?? '');
  const [platforms, setPlatforms] = useState<string[]>(() =>
    parseMultiParam(searchParams.get('platforms') ?? searchParams.get('platform'))
  );
  const [genres, setGenres] = useState<string[]>(() =>
    parseMultiParam(searchParams.get('genres') ?? searchParams.get('genre'))
  );
  const [sort, setSort] = useState<GameCatalogSort>(() => {
    const raw = searchParams.get('sort') as GameCatalogSort | null;
    return raw && ['trending', 'popular', 'rating', 'newest', 'upcoming'].includes(raw) ? raw : 'trending';
  });

  const [items, setItems] = useState<GameCatalogCardDto[]>([]);
  const [spotlightItems, setSpotlightItems] = useState<GameCatalogCardDto[]>([]);
  const [page, setPage] = useState(1);
  const restorePage = useRef(Math.min(20, Math.max(1, Number.parseInt(searchParams.get('page') ?? '', 10) || 1)));
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [libraryCount, setLibraryCount] = useState<number | undefined>(undefined);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const [selectedGameId, setSelectedGameId] = useGameUrl();

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useSyncUrlQuery(
    {
      q: debouncedQuery,
      platform: serializeMultiParam(platforms),
      genre: serializeMultiParam(genres),
      sort,
    },
    DEFAULT_QUERY
  );

  const igdbEnabled = Boolean(user?.settings?.igdbEnabled);

  const loadLibraryCount = useCallback(async () => {
    try {
      const res = await fetch('/api/games/library?summary=1', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setLibraryCount(typeof data.counts?.all === 'number' ? data.counts.all : 0);
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchCatalog = useCallback(
    async (targetPage: number, append: boolean) => {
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
        if (debouncedQuery) qs.set('q', debouncedQuery);
        if (platforms.length > 0) qs.set('platforms', serializeMultiParam(platforms));
        if (genres.length > 0) qs.set('genres', serializeMultiParam(genres));
        qs.set('sort', sort);
        qs.set('page', String(targetPage));
        qs.set('pageSize', '24');

        const res = await fetch(`/api/games?${qs.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load catalog');
        }

        if (controller.signal.aborted) return;
        restorePage.current = 1;
        const fetched = (data.items ?? []) as GameCatalogCardDto[];
        setItems((prev) => {
          if (!append) return fetched;
          const seen = new Set(prev.map((g) => g.igdbId));
          return [...prev, ...fetched.filter((g) => !seen.has(g.igdbId))];
        });
        if (!append && Array.isArray(data.spotlight)) {
          setSpotlightItems(data.spotlight as GameCatalogCardDto[]);
          setSpotlightIndex(0);
        }
        if (controller.signal.aborted) return;
        setPage(targetPage);
        updateUrl({ page: targetPage > 1 ? targetPage : null });
        setHasMore(Boolean(data.hasMore));
        return Boolean(data.hasMore);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load catalog');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [igdbEnabled, debouncedQuery, platforms, genres, sort]
  );

  useEffect(() => {
    if (authLoading) return;
    if (!igdbEnabled) {
      setLoading(false);
      return;
    }
    const target = restorePage.current;
    let cancelled = false;
    // Восстанавливаем до четырёх страниц. Для глубокой ссылки сразу запрашиваем её страницу.
    void (async () => {
      const first = target > 4 ? target : 1;
      for (let n = first; n <= target && !cancelled; n++) {
        const more = await fetchCatalog(n, n !== first);
        if (!more) break;
      }
    })();
    void loadLibraryCount();
    return () => { cancelled = true; abortRef.current?.abort(); };
  }, [authLoading, igdbEnabled, fetchCatalog, loadLibraryCount]);

  const isFiltered = Boolean(
    debouncedQuery || platforms.length > 0 || genres.length > 0 || sort !== 'trending'
  );

  const spotlightGames = useMemo(() => {
    if (isFiltered) return [];
    const source = spotlightItems.length > 0 ? spotlightItems : items;
    return source.filter((g) => Boolean(g.backdropUrl)).slice(0, 5);
  }, [spotlightItems, items, isFiltered]);

  const currentSpotlight = spotlightGames[spotlightIndex % Math.max(1, spotlightGames.length)] ?? null;

  const handleStatusChange = async (game: GameCatalogCardDto, status: GameLibraryStatus) => {
    setBusyId(game.igdbId);
    try {
      const res = await fetch(`/api/games/library/${game.igdbId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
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
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('saveError'));

      const saved = data.entry as GameLibraryEntryDto;
      const wasInLibrary = Boolean(game.libraryEntry);
      setItems((prev) =>
        prev.map((item) => (item.igdbId === game.igdbId ? { ...item, community: saved.community, libraryEntry: saved } : item))
      );
      setSpotlightItems((prev) =>
        prev.map((item) => (item.igdbId === game.igdbId ? { ...item, community: saved.community, libraryEntry: saved } : item))
      );
      if (!wasInLibrary) {
        setLibraryCount((c) => (c ?? 0) + 1);
      }
      toast({ title: t('savedToast') });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('saveError'),
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (game: GameCatalogCardDto) => {
    setBusyId(game.igdbId);
    try {
      const res = await fetch(`/api/games/library/${game.igdbId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('saveError'));
      const { community } = await res.json();
      setItems((prev) =>
        prev.map((item) => (item.igdbId === game.igdbId ? { ...item, community, libraryEntry: null } : item))
      );
      setSpotlightItems((prev) =>
        prev.map((item) => (item.igdbId === game.igdbId ? { ...item, community, libraryEntry: null } : item))
      );
      setLibraryCount((c) => Math.max(0, (c ?? 1) - 1));
      toast({ title: t('removedToast') });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('saveError'),
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleModalLibraryChanged = (igdbId: number, entry: GameLibraryEntryDto | null, community: GameLibraryEntryDto['community']) => {
    setItems((prev) =>
      prev.map((item) => (item.igdbId === igdbId ? { ...item, community, libraryEntry: entry } : item))
    );
    setSpotlightItems((prev) =>
      prev.map((item) => (item.igdbId === igdbId ? { ...item, community, libraryEntry: entry } : item))
    );
    void loadLibraryCount();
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
      <GamesSubnav libraryCount={libraryCount} />

      <div className="mx-auto w-[min(1280px,93%)] space-y-6 py-6">
        {/* Hero-баннер «В центре внимания» (только до поиска и фильтрации) */}
        {currentSpotlight && !loading ? (
          <section className="relative isolate overflow-hidden rounded-[var(--radius-panel)] border border-border bg-[#111322] min-h-[260px] sm:min-h-[300px] flex items-end p-5 sm:p-8">
            <Image
              src={currentSpotlight.backdropUrl!}
              alt={currentSpotlight.title}
              fill
              priority
              sizes="(max-width: 1280px) 93vw, 1280px"
              className="object-cover object-[center_28%] -z-10"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(9,10,22,0.92)_0%,rgba(9,10,22,0.68)_48%,rgba(9,10,22,0.22)_100%),linear-gradient(180deg,transparent_20%,rgba(9,10,22,0.88)_100%)]"
            />

            <div className="flex w-full flex-wrap items-end justify-between gap-4">
              <div className="max-w-xl space-y-3 text-white">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-white/80">
                  <Gamepad2 className="h-3.5 w-3.5 text-[var(--iris)]" />
                  {t('spotlight')}
                </div>
                <h2 className="text-2xl font-extrabold leading-tight tracking-tight sm:text-4xl">
                  {currentSpotlight.title}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-white/85 sm:text-sm">
                  {currentSpotlight.igdbRating ? (
                    <span className="inline-flex items-center gap-1 font-extrabold text-amber-300">
                      <Star className="h-3.5 w-3.5 fill-current" />
                      {currentSpotlight.igdbRating}
                    </span>
                  ) : null}
                  {[
                    currentSpotlight.releaseYear,
                    currentSpotlight.genres[0] && localizeGameGenre(currentSpotlight.genres[0], locale),
                    currentSpotlight.platforms
                      .slice(0, 3)
                      .map((p) => p.name)
                      .join(' / '),
                  ]
                    .filter(Boolean)
                    .map((part, idx) => (
                      <span key={`${part}-${idx}`}>· {part}</span>
                    ))}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <Button
                    size="sm"
                    className="min-h-10 font-bold"
                    disabled={busyId === currentSpotlight.igdbId}
                    onClick={() =>
                      handleStatusChange(
                        currentSpotlight,
                        currentSpotlight.libraryEntry?.status ?? 'plan'
                      )
                    }
                  >
                    <Plus className="mr-1.5 h-4 w-4" />
                    {currentSpotlight.libraryEntry
                      ? t(`status.${currentSpotlight.libraryEntry.status}`)
                      : t('status.add')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="min-h-10 border border-white/20 bg-white/10 font-bold text-white hover:bg-white/20"
                    onClick={() => setSelectedGameId(currentSpotlight.igdbId)}
                  >
                    {t('detailsButton')}
                    <ArrowRight className="ml-1.5 h-4 w-4" />
                  </Button>
                </div>
              </div>

              {spotlightGames.length > 1 ? (
                <div className="flex items-center gap-2 text-xs font-bold text-white/80">
                  <span>
                    0{(spotlightIndex % spotlightGames.length) + 1} / 0{spotlightGames.length}
                  </span>
                  <button
                    type="button"
                    aria-label="Previous spotlight"
                    onClick={() =>
                      setSpotlightIndex((i) => (i - 1 + spotlightGames.length) % spotlightGames.length)
                    }
                    className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] border border-white/20 bg-black/40 text-white hover:bg-black/65"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next spotlight"
                    onClick={() => setSpotlightIndex((i) => (i + 1) % spotlightGames.length)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] border border-white/20 bg-black/40 text-white hover:bg-black/65"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* Панель заголовка и фильтров */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="text-lg font-extrabold tracking-tight">{t('allGames')}</h2>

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

            <MultiSelectFilter
              options={GAME_PLATFORMS_FILTER.map((p) => ({
                value: String(p.id),
                label: p.label,
              }))}
              selected={platforms}
              onChange={setPlatforms}
              placeholder={t('allPlatforms')}
              label={t('allPlatforms')}
              className="w-full lg:w-44"
            />

            <MultiSelectFilter
              options={GAME_GENRES_FILTER.map((g) => ({
                value: String(g.id),
                label: locale === 'en' ? g.labelEn : g.labelRu,
              }))}
              selected={genres}
              onChange={setGenres}
              placeholder={t('allGenres')}
              label={t('allGenres')}
              className="w-full lg:w-44"
            />

            <Select value={sort} onValueChange={(v) => setSort(v as GameCatalogSort)}>
              <SelectTrigger className="min-h-10 bg-card lg:w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="trending">{t('sort.trending')}</SelectItem>
                <SelectItem value="popular">{t('sort.popular')}</SelectItem>
                <SelectItem value="rating">{t('sort.rating')}</SelectItem>
                <SelectItem value="newest">{t('sort.newest')}</SelectItem>
                <SelectItem value="upcoming">{t('sort.upcoming')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Сетка игр */}
        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {Array.from({ length: 12 }).map((_, i) => (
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
            onAction={() => void fetchCatalog(1, false)}
          />
        ) : items.length === 0 ? (
          <StateBlock
            variant="empty"
            title={t('emptyCatalog')}
            description={t('emptyCatalogHint')}
          />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {items.map((game) => (
                <GameCard
                  key={game.igdbId}
                  game={{
                    igdbId: game.igdbId,
                    title: game.title,
                    coverUrl: game.coverUrl,
                    releaseYear: game.releaseYear,
                    genres: game.genres,
                    igdbRating: game.igdbRating,
                    community: game.community,
                    favorite: game.libraryEntry?.favorite,
                    status: game.libraryEntry?.status ?? null,
                    platformName: game.libraryEntry?.platformName ?? null,
                    personalRating: game.libraryEntry?.personalRating ?? null,
                  }}
                  busy={busyId === game.igdbId}
                  onOpen={() => setSelectedGameId(game.igdbId)}
                  onSelectStatus={(nextStatus) => handleStatusChange(game, nextStatus)}
                  onRemove={() => handleRemove(game)}
                />
              ))}
            </div>

            {hasMore ? (
              <div className="flex justify-center pt-2">
                <Button
                  variant="secondary"
                  className="min-h-11 px-6 font-bold"
                  disabled={loadingMore}
                  onClick={() => fetchCatalog(page + 1, true)}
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
        onLibraryChanged={handleModalLibraryChanged}
      />
    </div>
  );
}
