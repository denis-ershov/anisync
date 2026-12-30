'use client';

import { useCallback, useRef, useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';

import {
  AnimeLicensingSection,
  EpisodeProgressMeter,
  MediaCard,
  MediaDetailDialog,
  MultiSelectFilter,
  PageHeading,
  SourceChip,
  StateBlock,
  SubNav,
  useAnimeLicensing,
  useMediaVisuals,
  ViewModeSwitch,
  type CatalogViewMode,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import {
  ANIME_SEASONS,
  getCurrentAnimeSeason,
  getNextAnimeSeason,
  parseAnimeSeasonParams,
  getPrevAnimeSeason,
  type AnimeSeasonName,
  type AnimeSeasonRef,
  type SeasonalAnimeItem,
} from '@/lib/anime-seasons';
import type { IntegrationServiceName } from '@/lib/integrations/provider-types';
import { useSyncUrlQuery, useUrlDetail } from '@/hooks/use-url-query-sync';
import {
  buildSyncedQueryString,
  parseBoolParam,
  parseEnumParam,
  parseMultiParam,
  serializeMultiParam,
  toggleMultiValue,
} from '@/lib/ui/url-query';
import { cn } from '@/lib/utils';

type SeasonCatalogResponse = {
  season: AnimeSeasonName;
  year: number;
  service: IntegrationServiceName;
  catalogSources: IntegrationServiceName[];
  items: SeasonalAnimeItem[];
  counts: {
    total: number;
    watching: number;
    planned: number;
    onHold: number;
    sequels: number;
    droppedPrequel: number;
  };
};

const SEASON_QUICK_FILTERS = ['watching', 'on_hold', 'planned', 'sequels'] as const;
type QuickFilterKey = (typeof SEASON_QUICK_FILTERS)[number];

const SEASON_SOURCE_ORDER: IntegrationServiceName[] = ['shikimori', 'myanimelist', 'anilist'];

function getOrderedItemSources(item: SeasonalAnimeItem): Array<{ service: IntegrationServiceName; href: string | null }> {
  const byService = new Map<IntegrationServiceName, string | null>();
  for (const src of item.sourceServices?.length ? item.sourceServices : [item.service]) {
    const href = item.urls?.[src] ?? (src === item.service ? item.url : null);
    byService.set(src, href ?? null);
  }
  for (const [src, href] of Object.entries(item.urls ?? {})) {
    if (href && !byService.has(src as IntegrationServiceName)) {
      byService.set(src as IntegrationServiceName, href);
    }
  }
  if (item.malId != null && item.malId > 0 && !byService.has('myanimelist')) {
    byService.set('myanimelist', `https://myanimelist.net/anime/${item.malId}`);
  }
  return SEASON_SOURCE_ORDER.filter((src) => byService.has(src)).map((service) => ({
    service,
    href: byService.get(service) ?? null,
  }));
}

function formatKindLabel(kind: string | null): string | null {
  if (!kind) return null;
  const normalized = kind.toLowerCase();
  if (normalized === 'tv' || normalized === 'tv_short') return 'TV';
  if (normalized === 'movie') return 'Film';
  if (normalized === 'ona') return 'ONA';
  if (normalized === 'ova') return 'OVA';
  return kind.toUpperCase();
}

export function SeasonalCatalogView() {
  const locale = useLocale();
  const t = useTranslations('AnimeSeasons');
  const tCard = useTranslations('AnimeCard');
  const { toast } = useToast();

  const currentSeason = useMemo(() => getCurrentAnimeSeason(), []);
  const nextSeason = useMemo(() => getNextAnimeSeason(currentSeason), [currentSeason]);

  const router = useRouter();
  const params = useSearchParams();
  const season = params.get('season');
  const year = params.get('year');
  const selected = useMemo(() => parseAnimeSeasonParams(season, year, nextSeason), [season, year, nextSeason]);
  const setSelected = (ref: AnimeSeasonRef) => {
    if (ref.year < 1980 || ref.year > 2035) return;
    const qs = buildSyncedQueryString(params.toString(), {
      season: ref.season,
      year: ref.year,
      seasonItem: null,
    });
    router.push(`/seasons?${qs}`, { scroll: false });
  };
  const [data, setData] = useState<SeasonCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedFilters, setSelectedFilters] = useState<QuickFilterKey[]>(() =>
    parseMultiParam(params.get('filter'), SEASON_QUICK_FILTERS),
  );
  const [selectedGenres, setSelectedGenres] = useState<string[]>(() =>
    parseMultiParam(params.get('genres')),
  );
  const [selectedKinds, setSelectedKinds] = useState<string[]>(() =>
    parseMultiParam(params.get('kinds')),
  );
  const [filtersVisible, setFiltersVisible] = useState(() =>
    Boolean(
      params.get('filter') ||
        params.get('genres') ||
        params.get('kinds') ||
        params.get('hideDropped') === '1',
    ),
  );
  const [hideDropped, setHideDropped] = useState(() =>
    parseBoolParam(params.get('hideDropped'), false),
  );
  const [searchQuery, setSearchQuery] = useState(() => params.get('q') ?? '');
  const [addingId, setAddingId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<CatalogViewMode>(() =>
    parseEnumParam(params.get('view'), ['frames', 'portraits', 'list'] as const, 'frames'),
  );
  const [selectedId, selectId, clearInvalidSeasonItem] = useUrlDetail('seasonItem');
  const detailItem = useMemo(() => {
    if (!selectedId || !data?.items) return null;
    const direct = data.items.find((item) => `${item.service}:${item.externalAnimeId}` === selectedId);
    if (direct) return direct;
    const sepIdx = selectedId.indexOf(':');
    if (sepIdx <= 0) return null;
    const selSvc = selectedId.slice(0, sepIdx) as IntegrationServiceName;
    const selId = selectedId.slice(sepIdx + 1);
    return data.items.find((item) => item.externalIds?.[selSvc] === selId) ?? null;
  }, [data?.items, selectedId]);
  const setDetailItem = (item: SeasonalAnimeItem | null) =>
    selectId(item ? `${item.service}:${item.externalAnimeId}` : null);

  useEffect(() => {
    if (!loading && data && selectedId && !detailItem) {
      clearInvalidSeasonItem();
    }
  }, [loading, data, selectedId, detailItem, clearInvalidSeasonItem]);

  const serializedFilters = serializeMultiParam(selectedFilters);
  const serializedGenres = serializeMultiParam(selectedGenres);
  const serializedKinds = serializeMultiParam(selectedKinds);

  useSyncUrlQuery(
    {
      q: searchQuery.trim(),
      filter: serializedFilters,
      genres: serializedGenres,
      kinds: serializedKinds,
      hideDropped,
      view: viewMode,
    },
    {
      q: '',
      filter: '',
      genres: '',
      kinds: '',
      hideDropped: false,
      view: 'frames',
    },
  );

  const detailVisuals = useMediaVisuals({
    enabled: Boolean(detailItem),
    malId: detailItem?.malId ?? null,
    existingBackdropUrl: detailItem?.malId ? null : (detailItem?.bannerImage ?? null),
    mediaType: detailItem?.kind?.toLowerCase() === 'movie' ? 'movie' : 'tv',
    title: detailItem?.titleSecondary || detailItem?.title || null,
    altTitle: detailItem?.title || null,
    year: selected.year,
    isAnime: true,
  });
  const detailBackdrop = detailVisuals.backdropUrl;

  const detailRawAnilistId =
    detailItem?.externalIds?.anilist ??
    (detailItem?.service === 'anilist' ? detailItem.externalAnimeId : null);
  const detailAnilistId = detailRawAnilistId ? Number(detailRawAnilistId) : null;
  const { data: detailLicensing } = useAnimeLicensing({
    enabled: Boolean(detailItem),
    malId: detailItem?.malId ?? null,
    anilistId:
      detailAnilistId != null && Number.isInteger(detailAnilistId) && detailAnilistId > 0
        ? detailAnilistId
        : null,
  });

  const requestId = useRef(0);
  const loadSeason = useCallback(
    async (ref: AnimeSeasonRef, options?: { force?: boolean }) => {
      const request = ++requestId.current;
      try {
        if (options?.force) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }
        setError(null);

        const params = new URLSearchParams({
          season: ref.season,
          year: String(ref.year),
        });
        if (options?.force) {
          params.set('force', '1');
        }

        const res = await fetch(`/api/user/anime/season?${params.toString()}`, {
          credentials: 'include',
          cache: 'no-store',
        });

        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(payload.message || payload.error || t('loadError'));
        }

        const json = (await res.json()) as SeasonCatalogResponse;
        if (request === requestId.current) setData(json);
      } catch (err) {
        if (request === requestId.current) setError(err instanceof Error ? err.message : t('loadError'));
      } finally {
        if (request === requestId.current) { setLoading(false); setRefreshing(false); }
      }
    },
    [t],
  );

  useEffect(() => {
    void loadSeason(selected);
  }, [selected, loadSeason]);

  const changeSeasonStatus = async (item: SeasonalAnimeItem, watchStatus: string) => {
    if (addingId) return;
    const id = item.userEntry?.entryId;
    setAddingId(item.externalAnimeId);
    try {
      const response = await fetch(id ? '/api/user/library/' + id : '/api/user/library', {
        method: id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(id ? { watchStatus } : {
          service: item.service, externalAnimeId: item.externalAnimeId,
          watchStatus, watchedEpisodes: item.userEntry?.watchedEpisodes ?? 0,
        }),
      });
      if (!response.ok) throw new Error(t('addError'));
      setDetailItem(null);
      toast({ title: item.title, description: tCard(`watchStatus.${watchStatus}`) });
      await loadSeason(selected, { force: true });
    } catch {
      toast({ variant: 'destructive', title: t('addError') });
    } finally {
      setAddingId(null);
    }
  };

  const statusControl = (item: SeasonalAnimeItem) => (
    <select className="min-h-11 w-full min-w-0 rounded-[var(--radius-control)] border bg-card px-2 text-sm font-bold"
      aria-label={item.title} disabled={Boolean(addingId)} value={item.userEntry?.watchStatus}
      onChange={event => void changeSeasonStatus(item, event.target.value)}>
      {['planned', 'watching', 'completed', 'on_hold', 'dropped', 'rewatching', 'not_interested'].map(status => (
        <option value={status} key={status}>{tCard(`watchStatus.${status}`)}
          {status === item.userEntry?.watchStatus && item.userEntry.personalRating ? ' · ★ ' + item.userEntry.personalRating : ''}
        </option>
      ))}
    </select>
  );

  const genreOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of data?.items ?? []) {
      const seen = new Set<string>();
      for (const raw of item.genres) {
        const name = raw.trim();
        if (!name || seen.has(name)) continue;
        seen.add(name);
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b, locale))
      .map(([value, count]) => ({ value, label: value, count }));
  }, [data?.items, locale]);

  const kindOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of data?.items ?? []) {
      const label = formatKindLabel(item.kind);
      if (!label) continue;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([value, count]) => ({ value, label: value, count }));
  }, [data?.items]);

  const activeFiltersCount =
    selectedFilters.length +
    selectedGenres.length +
    selectedKinds.length +
    (hideDropped ? 1 : 0);

  const filteredItems = useMemo(() => {
    const items = data?.items ?? [];
    const q = searchQuery.trim().toLowerCase();
    const genreSet = new Set(selectedGenres);
    const kindSet = new Set(selectedKinds);

    return items.filter((item) => {
      if (hideDropped) {
        if (item.userEntry?.watchStatus === 'dropped' || item.prequelMatch?.state === 'dropped') {
          return false;
        }
      }

      if (selectedFilters.length > 0) {
        const matchesQuick = selectedFilters.some((key) => {
          if (key === 'watching') return Boolean(item.userEntry?.isContinuing);
          if (key === 'on_hold') return Boolean(item.userEntry?.isOnHold);
          if (key === 'planned') return item.userEntry?.watchStatus === 'planned';
          return Boolean(item.isSequel);
        });
        if (!matchesQuick) return false;
      }

      if (genreSet.size > 0 && !item.genres.some((g) => genreSet.has(g.trim()))) {
        return false;
      }

      if (kindSet.size > 0) {
        const kindLabel = formatKindLabel(item.kind);
        if (!kindLabel || !kindSet.has(kindLabel)) return false;
      }

      if (q) {
        const haystack = [
          item.title,
          item.titleSecondary ?? '',
          ...(item.titleAliases ?? []),
          ...item.studios,
          ...item.genres,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [data, hideDropped, selectedFilters, selectedGenres, selectedKinds, searchQuery]);

  const isCurrentSelected =
    selected.season === currentSeason.season && selected.year === currentSeason.year;
  const isNextSelected =
    selected.season === nextSeason.season && selected.year === nextSeason.year;

  return (
    <div className="mx-auto w-[min(1280px,93%)] pb-8">
      <SubNav
        items={[
          { href: '/anime', label: locale === 'ru' ? 'Расписание' : 'Schedule', active: false },
          { href: '/seasons', label: locale === 'ru' ? 'Сезоны' : 'Seasons', active: true },
        ]}
      />

      <PageHeading
        title={`${t(`seasonNames.${selected.season}`)} ${selected.year}`}
        subtitle={
          data?.catalogSources?.length
            ? data.catalogSources.map((s) => tCard(`source.${s}`)).join(' + ')
            : undefined
        }
        actions={
          <>
            <Button
              type="button"
              variant={isCurrentSelected ? 'default' : 'secondary'}
              size="sm"
              className="min-h-11 font-bold"
              onClick={() => setSelected(currentSeason)}
            >
              {t('currentSeason')}
            </Button>
            <Button
              type="button"
              variant={isNextSelected ? 'default' : 'secondary'}
              size="sm"
              className="min-h-11 font-bold"
              onClick={() => setSelected(nextSeason)}
            >
              {t('nextSeason')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              className="h-11 w-11"
              onClick={() => void loadSeason(selected, { force: true })}
              disabled={loading || refreshing}
              aria-label={t('refresh')}
              title={t('refresh')}
            >
              <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} aria-hidden />
            </Button>
            <ViewModeSwitch
              value={viewMode}
              onChange={setViewMode}
              modes={['frames', 'portraits']}
              labels={{
                focus: locale === 'ru' ? 'В фокусе' : 'Focus',
                list: locale === 'ru' ? 'Список' : 'List',
                frames: locale === 'ru' ? 'Кадры' : 'Frames',
                portraits: locale === 'ru' ? 'Постеры' : 'Posters',
              }}
            />
          </>
        }
      />

      {/* SeasonNav + Поиск в единой строке на десктопе (как в демо) */}
      <div className="mb-4 grid grid-cols-1 gap-3 xl:grid-cols-2 xl:items-center">
        <div className="flex items-center gap-1.5 rounded-[var(--radius-panel)] border border-border bg-card p-1.5">
          <button
            type="button"
            onClick={() => setSelected(getPrevAnimeSeason(selected))}
            aria-label={t('prevSeason')}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </button>

          {ANIME_SEASONS.map((seasonKey) => {
            const active = selected.season === seasonKey;
            return (
              <button
                key={seasonKey}
                type="button"
                aria-pressed={active}
                onClick={() => setSelected({ ...selected, season: seasonKey })}
                className={cn(
                  'min-h-11 flex-1 rounded-[var(--radius-control)] px-0 text-[11px] font-bold transition-colors sm:px-2 sm:text-sm',
                  active
                    ? 'bg-accent text-[var(--iris)]'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {t(`seasonNames.${seasonKey}`)}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setSelected(getNextAnimeSeason(selected))}
            aria-label={t('nextSeasonShort')}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="min-h-11 bg-card pl-9 pr-9"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={t('clearSearch')}
                className="absolute right-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            ) : null}
          </div>

          <Button
            className="min-h-11 gap-1.5 sm:hidden"
            variant="secondary"
            aria-expanded={filtersVisible}
            onClick={() => setFiltersVisible((v) => !v)}
          >
            <span>{locale === 'ru' ? 'Фильтры' : 'Filters'}</span>
            {activeFiltersCount > 0 ? (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--iris)] px-1 text-[11px] font-extrabold text-[var(--iris-ink)]">
                {activeFiltersCount}
              </span>
            ) : null}
          </Button>
          <label className={cn('min-h-11 cursor-pointer items-center gap-2 text-sm font-bold sm:inline-flex', filtersVisible ? 'inline-flex' : 'hidden')}>
            <input
              type="checkbox"
              checked={hideDropped}
              onChange={(e) => setHideDropped(e.target.checked)}
              className="h-5 w-5 accent-[var(--iris)]"
            />
            <span>{t('filters.hideDropped')}</span>
          </label>
        </div>
      </div>

      {/* Быстрые фильтры + мультивыбор жанров и форматов */}
      <div className={cn('mb-5 flex-wrap items-center gap-2 sm:flex', filtersVisible ? 'flex' : 'hidden')}>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={selectedFilters.length === 0}
            onClick={() => setSelectedFilters([])}
            className={cn(
              'min-h-11 rounded-[var(--radius-control)] px-3.5 text-xs font-bold transition-colors sm:text-sm',
              selectedFilters.length === 0
                ? 'bg-accent text-[var(--iris)]'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {t('filters.all', { count: data?.counts.total ?? 0 })}
          </button>
          {(
            [
              ['watching', t('filters.watching', { count: data?.counts.watching ?? 0 })],
              ['on_hold', t('filters.onHold', { count: data?.counts.onHold ?? 0 })],
              ['planned', t('filters.planned', { count: data?.counts.planned ?? 0 })],
              ['sequels', t('filters.sequels', { count: data?.counts.sequels ?? 0 })],
            ] as const
          ).map(([key, label]) => {
            const active = selectedFilters.includes(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedFilters((prev) => toggleMultiValue(prev, key))}
                className={cn(
                  'min-h-11 rounded-[var(--radius-control)] px-3.5 text-xs font-bold transition-colors sm:text-sm',
                  active
                    ? 'bg-accent text-[var(--iris)]'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {genreOptions.length > 0 ? (
            <MultiSelectFilter
              options={genreOptions}
              selected={selectedGenres}
              onChange={setSelectedGenres}
              placeholder={locale === 'ru' ? 'Все жанры' : 'All genres'}
              label={locale === 'ru' ? 'Жанры' : 'Genres'}
              className="w-full sm:w-48"
            />
          ) : null}
          {kindOptions.length > 1 ? (
            <MultiSelectFilter
              options={kindOptions}
              selected={selectedKinds}
              onChange={setSelectedKinds}
              placeholder={locale === 'ru' ? 'Все форматы' : 'All formats'}
              label={locale === 'ru' ? 'Форматы' : 'Formats'}
              className="w-full sm:w-44"
            />
          ) : null}
          {activeFiltersCount > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-10 px-2.5 text-xs font-bold text-muted-foreground hover:text-foreground"
              onClick={() => {
                setSelectedFilters([]);
                setSelectedGenres([]);
                setSelectedKinds([]);
                setHideDropped(false);
              }}
            >
              {locale === 'ru' ? 'Сбросить' : 'Reset'}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Сетка карточек */}
      {loading ? (
        <StateBlock variant="loading-deck" skeletonCount={8} />
      ) : error ? (
        <StateBlock
          variant="error"
          title={error}
          actionLabel={t('retry')}
          onAction={() => void loadSeason(selected)}
        />
      ) : filteredItems.length === 0 ? (
        <StateBlock variant="empty" title={t('emptyTitle')} description={t('emptyDescription')} />
      ) : (
        <div
          className={cn(
            'grid gap-2 sm:gap-4',
            viewMode === 'portraits'
              ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
              : 'grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4',
          )}
        >
          {filteredItems.map((item) => {
            const kindLabel = formatKindLabel(item.kind);
            const isAdding = addingId === item.externalAnimeId;
            const orderedSources = getOrderedItemSources(item);
            const prequel = item.prequelMatch;
            const prequelBorderClass =
              prequel?.state === 'dropped'
                ? 'border-rose-400 text-rose-400'
                : prequel?.state === 'completed'
                  ? 'border-[var(--mint)] text-[var(--mint)]'
                  : 'border-amber-400 text-amber-400';

            return (
              <MediaCard
                key={`${item.service}-${item.externalAnimeId}`}
                title={item.title}
                posterUrl={item.coverImage}
                backdropUrl={item.bannerImage ?? null}
                backdropQuery={{
                  malId: item.malId ?? null,
                  title: item.titleSecondary || item.title,
                  altTitle: item.title,
                  year: selected.year,
                  mediaType: item.kind?.toLowerCase() === 'movie' ? 'movie' : 'tv',
                  isAnime: true,
                }}
                kind={item.kind?.toLowerCase() === 'movie' ? 'movie' : 'anime'}
                mode={viewMode === 'portraits' ? 'portraits' : 'frames'}
                onOpen={() => setDetailItem(item)}
                stamp={
                  item.airedOn ? (
                    <>
                      <CalendarDays className="h-3.5 w-3.5" aria-hidden />
                      <span>{item.airedOn}</span>
                    </>
                  ) : kindLabel ? (
                    <span>{kindLabel}</span>
                  ) : undefined
                }
                corner={
                  item.score != null && item.score > 0 ? (
                    <span className="inline-flex min-h-7 items-center gap-1 rounded-[var(--radius-label)] border border-white/15 bg-[#0e101d]/85 px-2 py-1 text-xs font-extrabold text-amber-300 backdrop-blur-md">
                      <Star className="h-3.5 w-3.5 fill-current" aria-hidden />
                      {item.score.toFixed(1)}
                    </span>
                  ) : undefined
                }
                metaLine={
                  <>
                    <span className="truncate">{item.studios[0] || item.genres[0] || 'TV'}</span>
                    <span className="shrink-0">
                      {item.episodes && item.episodes > 0
                        ? t('episodesCount', { count: item.episodes })
                        : kindLabel || 'TV'}
                    </span>
                  </>
                }
                footer={
                  !item.userEntry ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={isAdding}
                      onClick={() => void changeSeasonStatus(item, 'planned')}
                      className="min-h-11 w-full gap-1.5 font-bold"
                    >
                      {isAdding ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      ) : (
                        <BookmarkPlus className="h-4 w-4" aria-hidden />
                      )}
                      <span>{t('addToPlanned')}</span>
                    </Button>
                  ) : (
                    statusControl(item)
                  )
                }
              >
                {/* Контекст предыдущего сезона (кликабельная ссылка + оценка) */}
                {prequel ? (
                  prequel.prequelUrl ? (
                    <a
                      href={prequel.prequelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className={cn(
                        'grid grid-cols-[1fr_auto] items-center gap-x-2 border-l-[3px] pl-2.5 text-xs transition-colors hover:underline',
                        prequelBorderClass,
                      )}
                    >
                      <span className="truncate text-muted-foreground">
                        {prequel.prequelTitle} ↗
                      </span>
                      <b className="col-start-1 font-extrabold">
                        {t(`prequel.${prequel.state}`, { status: tCard(`watchStatus.${prequel.watchStatus}`) })}
                      </b>
                      {prequel.personalRating != null && prequel.personalRating > 0 ? (
                        <em className="col-start-2 row-span-2 row-start-1 font-extrabold not-italic">
                          ★ {prequel.personalRating}
                        </em>
                      ) : null}
                    </a>
                  ) : (
                    <div
                      className={cn(
                        'grid grid-cols-[1fr_auto] items-center gap-x-2 border-l-[3px] pl-2.5 text-xs',
                        prequelBorderClass,
                      )}
                    >
                      <span className="truncate text-muted-foreground">{prequel.prequelTitle}</span>
                      <b className="col-start-1 font-extrabold">
                        {t(`prequel.${prequel.state}`, { status: tCard(`watchStatus.${prequel.watchStatus}`) })}
                      </b>
                      {prequel.personalRating != null && prequel.personalRating > 0 ? (
                        <em className="col-start-2 row-span-2 row-start-1 font-extrabold not-italic">
                          ★ {prequel.personalRating}
                        </em>
                      ) : null}
                    </div>
                  )
                ) : item.userEntry && item.userEntry.watchedEpisodes > 0 ? (
                  <EpisodeProgressMeter
                    watchedEpisodes={item.userEntry.watchedEpisodes}
                    totalEpisodes={item.userEntry.totalEpisodes ?? item.episodes ?? 0}
                    episodesAired={item.episodesAired}
                    status={item.status}
                  />
                ) : (
                  <p className="line-clamp-1 text-xs text-muted-foreground">
                    {item.genres.slice(0, 3).join(' · ') || kindLabel || 'TV'}
                  </p>
                )}

                {/* Кликабельные чипы источников (Shikimori / MAL / AniList) */}
                {orderedSources.length > 0 ? (
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(44px,1fr))] gap-1">
                    {orderedSources.map(({ service: src, href }) => {
                      const shortLabel =
                        src === 'shikimori' ? 'Shiki' : src === 'anilist' ? 'AL' : 'MAL';
                      return href ? (
                        <a
                          key={src}
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          title={tCard(`source.${src}`)}
                          className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-control)] bg-[var(--iris)]/12 px-1.5 text-xs font-extrabold text-[var(--iris)] transition-colors hover:bg-[var(--iris)]/24"
                        >
                          {shortLabel}
                        </a>
                      ) : (
                        <span
                          key={src}
                          className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-control)] bg-muted px-1.5 text-xs font-bold text-muted-foreground"
                        >
                          {shortLabel}
                        </span>
                      );
                    })}
                  </div>
                ) : null}
              </MediaCard>
            );
          })}
        </div>
      )}

      {/* Единая модалка подробностей сезонного тайтла */}
      {detailItem ? (
        <MediaDetailDialog
          open={Boolean(detailItem)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setDetailItem(null);
          }}
          title={detailItem.title}
          originalTitle={detailItem.titleSecondary}
          posterUrl={detailItem.coverImage}
          backdropUrl={detailBackdrop}
          logoUrl={detailVisuals.logoUrl}
          kind={detailItem.kind?.toLowerCase() === 'movie' ? 'movie' : 'anime'}
          rating={detailItem.score}
          badges={[
            formatKindLabel(detailItem.kind) || 'TV',
            detailItem.userEntry
              ? tCard(`watchStatus.${detailItem.userEntry.watchStatus}`)
              : `${t(`seasonNames.${selected.season}`)} ${selected.year}`,
          ]}
          tags={[
            detailItem.airedOn || selected.year,
            detailItem.episodes ? t('episodesCount', { count: detailItem.episodes }) : null,
            detailItem.genres[0] || null,
            detailItem.studios[0] || null,
          ]}
          leftColumn={
            <>
              <section className="space-y-2">
                <h3 className="text-sm font-extrabold">
                  {locale === 'ru' ? 'Описание' : 'Synopsis'}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {detailItem.description || '—'}
                </p>
              </section>

              <AnimeLicensingSection
                info={detailLicensing}
                currentTitle={detailItem.title}
                locale={locale}
              />

              <section className="space-y-2">
                <h3 className="text-sm font-extrabold">
                  {locale === 'ru' ? 'На сервисах' : 'Sources'}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {getOrderedItemSources(detailItem).map(({ service: src, href }) =>
                    href ? (
                      <SourceChip key={src} href={href} label={tCard(`source.${src}`)} />
                    ) : null,
                  )}
                  {detailLicensing?.kinopoiskUrl ? (
                    <SourceChip
                      href={detailLicensing.kinopoiskUrl}
                      label={locale === 'ru' ? 'Кинопоиск' : 'Kinopoisk'}
                      tone="kinopoisk"
                    />
                  ) : null}
                </div>
              </section>
            </>
          }
          rightColumn={
            <>
              <div className="flex items-center gap-3 rounded-[var(--radius-panel)] border border-[var(--iris)]/25 bg-[var(--iris)]/10 px-4 py-3">
                <CalendarDays className="h-5 w-5 shrink-0 text-[var(--iris)]" aria-hidden />
                <div>
                  <div className="text-xs font-bold text-[var(--iris)]">
                    {t(`seasonNames.${selected.season}`)} {selected.year}
                  </div>
                  <div className="text-sm font-extrabold">
                    {detailItem.airedOn || `${t(`seasonNames.${selected.season}`)} ${selected.year}`}
                  </div>
                </div>
              </div>

              {detailItem.prequelMatch ? (
                <div className="space-y-1.5 border-t border-border pt-3">
                  <div className="text-xs font-bold text-muted-foreground">
                    {locale === 'ru' ? 'Предыдущий сезон' : 'Previous season'}
                  </div>
                  {detailItem.prequelMatch.prequelUrl ? (
                    <a
                      href={detailItem.prequelMatch.prequelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sm font-extrabold text-[var(--iris)] hover:underline"
                    >
                      <span>{detailItem.prequelMatch.prequelTitle}</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    </a>
                  ) : (
                    <div className="text-sm font-extrabold">
                      {detailItem.prequelMatch.prequelTitle}
                    </div>
                  )}
                  <div className="text-xs text-muted-foreground">
                    {t(`prequel.${detailItem.prequelMatch.state}`, { status: tCard(`watchStatus.${detailItem.prequelMatch.watchStatus}`) })}
                    {detailItem.prequelMatch.personalRating
                      ? ` · ★ ${detailItem.prequelMatch.personalRating}/10`
                      : ''}
                  </div>
                </div>
              ) : null}

              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div className="border-t border-border pt-2.5">
                  <dt className="text-xs text-muted-foreground">
                    {locale === 'ru' ? 'Студия' : 'Studio'}
                  </dt>
                  <dd className="mt-0.5 font-bold">{detailItem.studios.join(', ') || '—'}</dd>
                </div>
                <div className="border-t border-border pt-2.5">
                  <dt className="text-xs text-muted-foreground">
                    {locale === 'ru' ? 'Серий' : 'Episodes'}
                  </dt>
                  <dd className="mt-0.5 font-bold">{detailItem.episodes || '—'}</dd>
                </div>
              </dl>
            </>
          }
          footer={
            !detailItem.userEntry ? (
              <Button
                type="button"
                disabled={addingId === detailItem.externalAnimeId}
                onClick={() => void changeSeasonStatus(detailItem, 'planned')}
                className="min-h-11 gap-1.5 font-extrabold"
              >
                <BookmarkPlus className="h-4 w-4" />
                <span>{t('addToPlanned')}</span>
              </Button>
            ) : (
              statusControl(detailItem)
            )
          }
        />
      ) : null}
    </div>
  );
}
