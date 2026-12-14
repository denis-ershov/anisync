'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  Star,
  Tv,
  X,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { AnimeEpisodeProgressBar } from '@/components/anime-episode-progress';
import { Badge } from '@/components/ui/badge';
import { SubNav } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import {
  ANIME_SEASONS,
  getCurrentAnimeSeason,
  getNextAnimeSeason,
  getPrevAnimeSeason,
  type AnimeSeasonName,
  type AnimeSeasonRef,
  type SeasonalAnimeItem,
} from '@/lib/anime-seasons';
import type { IntegrationServiceName } from '@/lib/integrations/provider-types';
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

type QuickFilter = 'all' | 'watching' | 'on_hold' | 'planned' | 'sequels';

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

  const [selected, setSelected] = useState<AnimeSeasonRef>(nextSeason);
  const [data, setData] = useState<SeasonCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [hideDropped, setHideDropped] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [addingId, setAddingId] = useState<string | null>(null);

  const loadSeason = useCallback(
    async (ref: AnimeSeasonRef, options?: { force?: boolean }) => {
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
        setData(json);
      } catch (err) {
        setError(err instanceof Error ? err.message : t('loadError'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void loadSeason(selected);
  }, [selected, loadSeason]);

  const handleAddPlanned = async (item: SeasonalAnimeItem) => {
    if (addingId) return;
    setAddingId(item.externalAnimeId);
    try {
      const res = await fetch('/api/user/library', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service: item.service,
          externalAnimeId: item.externalAnimeId,
          watchStatus: 'planned',
          watchedEpisodes: 0,
        }),
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.message || payload.error || t('addError'));
      }

      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          counts: {
            ...prev.counts,
            planned: prev.counts.planned + 1,
          },
          items: prev.items.map((entry) =>
            entry.externalAnimeId === item.externalAnimeId
              ? {
                  ...entry,
                  userEntry: {
                    watchStatus: 'planned',
                    watchedEpisodes: 0,
                    totalEpisodes: entry.episodes,
                    personalRating: null,
                    isContinuing: false,
                    isOnHold: false,
                  },
                }
              : entry,
          ),
        };
      });

      toast({ title: t('addedToPlanned', { title: item.title }) });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('addError'),
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setAddingId(null);
    }
  };

  const filteredItems = useMemo(() => {
    const items = data?.items ?? [];
    const q = searchQuery.trim().toLowerCase();

    return items.filter((item) => {
      if (hideDropped) {
        if (item.userEntry?.watchStatus === 'dropped' || item.prequelMatch?.state === 'dropped') {
          return false;
        }
      }

      if (quickFilter === 'watching' && !item.userEntry?.isContinuing) return false;
      if (quickFilter === 'on_hold' && !item.userEntry?.isOnHold) return false;
      if (quickFilter === 'planned' && item.userEntry?.watchStatus !== 'planned') return false;
      if (quickFilter === 'sequels' && !item.isSequel) return false;

      if (q) {
        const haystack = [
          item.title,
          item.titleSecondary ?? '',
          ...item.studios,
          ...item.genres,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [data, hideDropped, quickFilter, searchQuery]);

  const isCurrentSelected =
    selected.season === currentSeason.season && selected.year === currentSeason.year;
  const isNextSelected =
    selected.season === nextSeason.season && selected.year === nextSeason.year;

  return (
    <div className="mx-auto w-[min(1280px,93%)] space-y-5 pb-8">
      <SubNav
        items={[
          { href: '/anime', label: locale === 'ru' ? 'Расписание' : 'Schedule', active: false },
          { href: '/seasons', label: locale === 'ru' ? 'Сезоны' : 'Seasons', active: true },
        ]}
      />
      {/* Шапка */}
      <div className="flex flex-col gap-4 rounded-xl border border-border/70 bg-card/50 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="ghost" size="sm" asChild className="-ml-2 h-8 px-2 text-muted-foreground">
              <Link href="/anime">
                <ArrowLeft className="mr-1 h-4 w-4" aria-hidden />
                {t('backToSchedule')}
              </Link>
            </Button>
            {data?.catalogSources && data.catalogSources.length > 0 ? (
              <Badge variant="outline" className="text-[11px] whitespace-nowrap">
                {t('catalogSourcesLabel', {
                  sources: data.catalogSources.map((s) => tCard(`source.${s}`)).join(' + '),
                })}
              </Badge>
            ) : null}
            {data?.service ? (
              <Badge variant="secondary" className="text-[11px] whitespace-nowrap">
                {t('userSourceLabel', { source: tCard(`source.${data.service}`) })}
              </Badge>
            ) : null}
          </div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
            <CalendarRange className="h-6 w-6 shrink-0 text-primary" aria-hidden />
            <span>
              {t(`seasonNames.${selected.season}`)} {selected.year}
            </span>
          </h1>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant={isCurrentSelected ? 'default' : 'outline'}
            size="sm"
            className="min-h-10 sm:min-h-9"
            onClick={() => setSelected(currentSeason)}
          >
            {t('currentSeason')}
          </Button>
          <Button
            type="button"
            variant={isNextSelected ? 'default' : 'outline'}
            size="sm"
            className="min-h-10 sm:min-h-9"
            onClick={() => setSelected(nextSeason)}
          >
            {t('nextSeason')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-10 w-10 sm:h-9 sm:w-9"
            onClick={() => void loadSeason(selected, { force: true })}
            disabled={loading || refreshing}
            aria-label={t('refresh')}
            title={t('refresh')}
          >
            <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} aria-hidden />
          </Button>
        </div>
      </div>

      {/* Переключатель сезонов */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card/50 p-2.5 sm:p-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-9 px-2.5"
          onClick={() => setSelected((prev) => getPrevAnimeSeason(prev))}
        >
          <ChevronLeft className="mr-1 h-4 w-4" aria-hidden />
          <span className="hidden sm:inline">{t('prevSeason')}</span>
        </Button>

        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {ANIME_SEASONS.map((seasonKey) => (
            <Button
              key={seasonKey}
              type="button"
              size="sm"
              variant={selected.season === seasonKey ? 'default' : 'ghost'}
              className="h-8 px-3 text-xs sm:text-sm"
              onClick={() => setSelected((prev) => ({ ...prev, season: seasonKey }))}
            >
              {t(`seasonNames.${seasonKey}`)}
            </Button>
          ))}
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-9 px-2.5"
          onClick={() => setSelected((prev) => getNextAnimeSeason(prev))}
        >
          <span className="hidden sm:inline">{t('nextSeasonShort')}</span>
          <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
        </Button>
      </div>

      {/* Поиск и быстрые фильтры */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="min-h-10 pl-9 pr-9"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={t('clearSearch')}
              className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', t('filters.all', { count: data?.counts.total ?? 0 })],
              ['watching', t('filters.watching', { count: data?.counts.watching ?? 0 })],
              ['on_hold', t('filters.onHold', { count: data?.counts.onHold ?? 0 })],
              ['planned', t('filters.planned', { count: data?.counts.planned ?? 0 })],
              ['sequels', t('filters.sequels', { count: data?.counts.sequels ?? 0 })],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              size="sm"
              variant={quickFilter === key ? 'secondary' : 'outline'}
              className="h-8 text-xs"
              onClick={() => setQuickFilter(key)}
            >
              {label}
            </Button>
          ))}

          <Button
            type="button"
            size="sm"
            variant={hideDropped ? 'destructive' : 'outline'}
            className="h-8 text-xs"
            onClick={() => setHideDropped((v) => !v)}
          >
            {t('filters.hideDropped')}
          </Button>
        </div>
      </div>

      {/* Состояния загрузки / ошибки / списка */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 9 }).map((_, idx) => (
            <Skeleton key={idx} className="h-48 w-full rounded-xl" />
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 p-4">
          <p className="text-sm text-destructive">{error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadSeason(selected)}>
            {t('retry')}
          </Button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-xl border border-dashed px-6 py-12 text-center">
          <p className="font-medium">{t('emptyTitle')}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t('emptyDescription')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredItems.map((item) => {
            const kindLabel = formatKindLabel(item.kind);
            const isAdding = addingId === item.externalAnimeId;

            return (
              <article
                key={`${item.service}-${item.externalAnimeId}`}
                className={cn(
                  'group flex overflow-hidden rounded-xl border bg-card/70 transition-colors hover:border-primary/40 hover:bg-card',
                  item.prequelMatch?.state === 'dropped' && 'border-destructive/35',
                  item.userEntry?.isContinuing && 'border-primary/40',
                  item.userEntry?.isOnHold && 'border-amber-500/40',
                )}
              >
                {/* Постер */}
                <div className="relative w-28 shrink-0 bg-muted sm:w-32">
                  {item.coverImage ? (
                    <Image
                      src={item.coverImage}
                      alt={item.title}
                      fill
                      sizes="(max-width: 640px) 112px, 128px"
                      className="object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-full min-h-44 items-center justify-center text-muted-foreground">
                      <Tv className="h-8 w-8 opacity-40" aria-hidden />
                    </div>
                  )}

                  {item.score != null && item.score > 0 ? (
                    <div className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden />
                      {item.score.toFixed(1)}
                    </div>
                  ) : null}

                  {(kindLabel || item.episodes) ? (
                    <div className="absolute bottom-1.5 left-1.5 right-1.5 flex flex-wrap gap-1">
                      {kindLabel ? (
                        <span className="rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                          {kindLabel}
                        </span>
                      ) : null}
                      {item.episodes && item.episodes > 0 ? (
                        <span className="rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                          {t('episodesCount', { count: item.episodes })}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {/* Контент карточки */}
                <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5 p-3">
                  <div className="space-y-2">
                    <div>
                      {item.url ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-start gap-1 text-sm font-semibold leading-snug hover:text-primary hover:underline underline-offset-4"
                        >
                          <span className="line-clamp-2">{item.title}</span>
                          <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 opacity-60" aria-hidden />
                        </a>
                      ) : (
                        <h3 className="line-clamp-2 text-sm font-semibold leading-snug">{item.title}</h3>
                      )}
                      {item.titleSecondary ? (
                        <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                          {item.titleSecondary}
                        </p>
                      ) : null}
                    </div>

                    {/* Студия и дата */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                      {item.studios.length > 0 ? (
                        <span className="font-medium text-foreground/80 line-clamp-1">
                          {item.studios.join(', ')}
                        </span>
                      ) : null}
                      {item.airedOn ? <span>· {item.airedOn}</span> : null}
                    </div>

                    {/* Статус в списке пользователя (прямое совпадение) */}
                    {item.userEntry ? (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant={
                              item.userEntry.isContinuing
                                ? 'default'
                                : item.userEntry.watchStatus === 'dropped'
                                  ? 'destructive'
                                  : 'secondary'
                            }
                            className={cn(
                              'text-[11px] whitespace-nowrap',
                              item.userEntry.isOnHold &&
                                'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300',
                              item.userEntry.watchStatus === 'completed' &&
                                'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                            )}
                          >
                            {item.userEntry.isContinuing
                              ? t('userBadge.continuing', {
                                  watched: item.userEntry.watchedEpisodes,
                                  total: item.userEntry.totalEpisodes ?? '?',
                                })
                              : item.userEntry.isOnHold
                                ? t('userBadge.onHold', {
                                    watched: item.userEntry.watchedEpisodes,
                                    total: item.userEntry.totalEpisodes ?? '?',
                                  })
                                : tCard(`watchStatus.${item.userEntry.watchStatus}`)}
                          </Badge>
                          {item.userEntry.personalRating != null && item.userEntry.personalRating > 0 ? (
                            <Badge variant="outline" className="gap-1 text-[11px] whitespace-nowrap">
                              <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden />
                              {item.userEntry.personalRating}/10
                            </Badge>
                          ) : null}
                        </div>
                        {(item.userEntry.isContinuing || item.userEntry.isOnHold) && (
                          <AnimeEpisodeProgressBar
                            watchedEpisodes={item.userEntry.watchedEpisodes}
                            totalEpisodes={item.userEntry.totalEpisodes ?? item.episodes ?? 0}
                            episodesAired={item.episodesAired}
                            status={item.status}
                            variant="compact"
                          />
                        )}
                      </div>
                    ) : null}

                    {/* Связь с предыдущим сезоном (статус + оценка + кликабельная ссылка) */}
                    {item.prequelMatch ? (
                      <div
                        className={cn(
                          'rounded-lg border px-2.5 py-2 text-xs',
                          item.prequelMatch.state === 'dropped'
                            ? 'border-rose-500/45 bg-rose-500/15 text-rose-800 dark:border-rose-400/40 dark:bg-rose-500/20 dark:text-rose-200'
                            : item.prequelMatch.state === 'unfinished'
                              ? 'border-amber-500/45 bg-amber-500/15 text-amber-900 dark:border-amber-400/40 dark:bg-amber-500/20 dark:text-amber-200'
                              : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-900 dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-200',
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
                          <span className="inline-flex items-center gap-1.5">
                            {item.prequelMatch.state !== 'completed' ? (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            ) : (
                              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            )}
                            {item.prequelMatch.state === 'dropped'
                              ? t('prequel.dropped')
                              : item.prequelMatch.state === 'unfinished'
                                ? t('prequel.unfinished', {
                                    status: tCard(`watchStatus.${item.prequelMatch.watchStatus}`),
                                  })
                                : t('prequel.completed')}
                          </span>
                          {item.prequelMatch.personalRating != null &&
                          item.prequelMatch.personalRating > 0 ? (
                            <span className="inline-flex items-center gap-0.5 rounded bg-black/15 px-1.5 py-0.5 font-semibold dark:bg-black/30">
                              <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden />
                              {item.prequelMatch.personalRating}/10
                            </span>
                          ) : null}
                        </div>
                        {item.prequelMatch.prequelTitle ? (
                          item.prequelMatch.prequelUrl ? (
                            <a
                              href={item.prequelMatch.prequelUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-1 inline-flex max-w-full items-center gap-1 text-[11px] font-medium underline decoration-current/40 underline-offset-2 transition-colors hover:decoration-current"
                            >
                              <span className="truncate">
                                {item.prequelMatch.prequelTitle}
                                {item.prequelMatch.state === 'unfinished' &&
                                item.prequelMatch.totalEpisodes
                                  ? ` (${item.prequelMatch.watchedEpisodes}/${item.prequelMatch.totalEpisodes})`
                                  : ''}
                              </span>
                              <ExternalLink className="h-3 w-3 shrink-0 opacity-80" aria-hidden />
                            </a>
                          ) : (
                            <p className="mt-1 line-clamp-1 text-[11px] opacity-90">
                              {item.prequelMatch.prequelTitle}
                              {item.prequelMatch.state === 'unfinished' &&
                              item.prequelMatch.totalEpisodes
                                ? ` (${item.prequelMatch.watchedEpisodes}/${item.prequelMatch.totalEpisodes})`
                                : ''}
                            </p>
                          )
                        ) : null}
                      </div>
                    ) : null}

                    {/* Жанры */}
                    {item.genres.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {item.genres.slice(0, 3).map((genre) => (
                          <Badge key={genre} variant="outline" className="px-1.5 py-0 text-[10px]">
                            {genre}
                          </Badge>
                        ))}
                      </div>
                    ) : null}

                    {item.description ? (
                      <p className="line-clamp-2 text-xs text-muted-foreground">{item.description}</p>
                    ) : null}
                  </div>

                  {/* Действие + кликабельные источники */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {!item.userEntry ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 min-w-[110px] flex-1 text-xs sm:h-8"
                        disabled={isAdding}
                        onClick={() => void handleAddPlanned(item)}
                      >
                        {isAdding ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
                        ) : (
                          <BookmarkPlus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                        )}
                        {t('addToPlanned')}
                      </Button>
                    ) : (
                      <span />
                    )}
                    {(item.sourceServices?.length ? item.sourceServices : [item.service]).length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1">
                        {(item.sourceServices?.length ? item.sourceServices : [item.service]).map((src) => {
                          const href = item.urls?.[src] ?? (src === item.service ? item.url : null);
                          const label = tCard(`source.${src}`);
                          return href ? (
                            <a
                              key={src}
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-secondary/60 px-2 py-1 text-[11px] font-medium text-foreground/90 whitespace-nowrap transition-colors hover:border-primary/60 hover:bg-primary/15 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span>{label}</span>
                              <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-75" aria-hidden />
                            </a>
                          ) : (
                            <span
                              key={src}
                              className="rounded-md border border-border/70 bg-muted/60 px-2 py-1 text-[11px] font-medium text-foreground/80 whitespace-nowrap"
                            >
                              {label}
                            </span>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
