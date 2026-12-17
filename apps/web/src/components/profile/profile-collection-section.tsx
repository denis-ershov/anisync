'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Heart, Snowflake, Star } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { useMarkEpisode } from '@/hooks/use-mark-episode';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { ReleaseScope } from '@/components/releases/release-scope';
import { useReleasesModule } from '@/components/releases/releases-module-context';
import { ReleaseContentCard } from '@/components/releases/release-content-card';
import { useReleaseWatchlist, useUpdateReleaseWatchlistItem } from '@/lib/releases/hooks';
import { watchlistItemToCatalogItem } from '@/lib/releases/utils';
import { isClientFeatureEnabled } from '@/lib/feature-flags';
import { AnimeDetailModal } from '@/components/anime-detail-modal';
import { GameDetailModal } from '@/components/games/game-detail-modal';
import { localizeGameGenre } from '@/lib/games/dictionaries';
import type { GameLibraryEntryDto } from '@/lib/games/types';
import { mapGameStatusToProfileFilter } from '@/lib/games/week-profile-helpers';
import {
  EpisodeProgressMeter,
  MediaCard,
  MediaRow,
  StateBlock,
  ViewModeSwitch,
  type CatalogViewMode,
} from '@/components/shared';
import {
  getCurrentAnimeSeason,
  getNextAnimeSeason,
} from '@/lib/anime-seasons';
import { mapLibraryResponseToAnimeList } from '@/lib/anime-api-mapper';
import { useSyncUrlQuery } from '@/hooks/use-url-query-sync';
import { parseEnumParam } from '@/lib/ui/url-query';
import type { Anime } from '@/lib/types';
import { cn } from '@/lib/utils';

type CollectionFilter = 'all' | 'watching' | 'planned' | 'completed' | 'on_hold' | 'dropped';
type MediaTypeFilter = 'all' | 'anime' | 'releases' | 'games';

const SEASON_LABELS_RU = {
  winter: 'Зима',
  spring: 'Весна',
  summer: 'Лето',
  fall: 'Осень',
} as const;

const SEASON_LABELS_EN = {
  winter: 'Winter',
  spring: 'Spring',
  summer: 'Summer',
  fall: 'Fall',
} as const;

export function ProfileCollectionSection() {
  return <ReleaseScope><ProfileCollection /></ReleaseScope>;
}

function ProfileCollection() {
  const { handleMarkEpisode, markingId } = useMarkEpisode();
  const { openDetail } = useReleasesModule();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const t = useTranslations('Profile');
  const locale = useLocale();
  const isRu = locale === 'ru';
  const lang = isRu ? 'ru' : 'en';
  const searchParams = useSearchParams();
  const releasesEnabled = isClientFeatureEnabled('releases');
  const gamesEnabled = isClientFeatureEnabled('games') && Boolean(user?.settings?.igdbEnabled);
  const releases = useReleaseWatchlist(lang, releasesEnabled);
  const update = useUpdateReleaseWatchlistItem();
  const [filter, setFilter] = useState<CollectionFilter>(() =>
    parseEnumParam(
      searchParams.get('filter'),
      ['all', 'watching', 'planned', 'completed', 'on_hold', 'dropped'] as const,
      'all',
    ),
  );
  const [mediaFilter, setMediaFilter] = useState<MediaTypeFilter>(() =>
    parseEnumParam(
      searchParams.get('media'),
      ['all', 'anime', 'releases', 'games'] as const,
      'all',
    ),
  );
  const [viewMode, setViewMode] = useState<CatalogViewMode>(() =>
    parseEnumParam(searchParams.get('view'), ['frames', 'portraits', 'list'] as const, 'frames'),
  );
  const [selectedAnime, setSelectedAnime] = useState<Anime | null>(null);
  const [selectedGameId, setSelectedGameId] = useState<number | null>(null);

  const effectiveMediaFilter: MediaTypeFilter =
    mediaFilter === 'games' && !gamesEnabled
      ? 'all'
      : mediaFilter === 'releases' && !releasesEnabled
        ? 'all'
        : mediaFilter;

  useSyncUrlQuery(
    { filter, view: viewMode, media: effectiveMediaFilter },
    { filter: 'all', view: 'frames', media: 'all' },
  );

  const animeQuery = useQuery<Anime[]>({
    queryKey: ['profile', 'collection'],
    queryFn: async () => {
      const res = await fetch('/api/user/library', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to load collection');
      const data = await res.json();
      return mapLibraryResponseToAnimeList(data.entries);
    },
    staleTime: 60_000,
  });

  const gamesQuery = useQuery<GameLibraryEntryDto[]>({
    queryKey: ['profile', 'games'],
    enabled: gamesEnabled,
    queryFn: async () => {
      const res = await fetch('/api/games/library?pageSize=60', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to load games library');
      const data = (await res.json()) as { entries?: GameLibraryEntryDto[] };
      return Array.isArray(data.entries) ? data.entries : [];
    },
    staleTime: 60_000,
  });

  const allItems = useMemo(() => animeQuery.data ?? [], [animeQuery.data]);
  const allGames = useMemo(() => gamesQuery.data ?? [], [gamesQuery.data]);

  const showAnime = effectiveMediaFilter === 'all' || effectiveMediaFilter === 'anime';
  const showReleases =
    releasesEnabled && (effectiveMediaFilter === 'all' || effectiveMediaFilter === 'releases');
  const showGames =
    gamesEnabled && (effectiveMediaFilter === 'all' || effectiveMediaFilter === 'games');

  const counts = useMemo(() => {
    const map = { all: 0, watching: 0, planned: 0, completed: 0, on_hold: 0, dropped: 0 };
    if (showAnime) {
      for (const item of allItems) {
        map.all += 1;
        if (item.watchStatus === 'watching' || item.watchStatus === 'rewatching') map.watching += 1;
        else if (item.watchStatus === 'planned') map.planned += 1;
        else if (item.watchStatus === 'completed') map.completed += 1;
        else if (item.watchStatus === 'on_hold') map.on_hold += 1;
        else if (item.watchStatus === 'dropped') map.dropped += 1;
      }
    }
    if (showReleases) {
      for (const release of releases.data ?? []) {
        map.all += 1;
        const key = release.status === 'plan' ? 'planned' : release.status === 'watched' ? 'completed' : release.status;
        map[key] += 1;
      }
    }
    if (showGames) {
      for (const game of allGames) {
        map.all += 1;
        const key = mapGameStatusToProfileFilter(game.status);
        map[key] += 1;
      }
    }
    return map;
  }, [allItems, releases.data, allGames, showAnime, showReleases, showGames]);

  const visibleItems = useMemo(() => {
    if (!showAnime) return [];
    return allItems.filter((item) => {
      if (filter === 'all') return true;
      if (filter === 'watching') {
        return item.watchStatus === 'watching' || item.watchStatus === 'rewatching';
      }
      return item.watchStatus === filter;
    });
  }, [allItems, filter, showAnime]);

  const releaseStatus = filter === 'planned' ? 'plan' : filter === 'completed' ? 'watched' : filter;
  const visibleReleases = useMemo(() => {
    if (!showReleases) return [];
    return (releases.data ?? []).filter((r) => filter === 'all' || r.status === releaseStatus);
  }, [releases.data, filter, releaseStatus, showReleases]);

  const visibleGames = useMemo(() => {
    if (!showGames) return [];
    return allGames.filter(
      (game) => filter === 'all' || mapGameStatusToProfileFilter(game.status) === filter,
    );
  }, [allGames, filter, showGames]);

  const totalVisibleCount = visibleItems.length + visibleReleases.length + visibleGames.length;
  const anyLoading =
    (showAnime && animeQuery.isLoading) ||
    (showReleases && releases.isLoading) ||
    (showGames && gamesQuery.isLoading);
  const anyError =
    (showAnime && Boolean(animeQuery.error)) ||
    (showReleases && Boolean(releases.error)) ||
    (showGames && Boolean(gamesQuery.error));

  const plans = allItems.filter(item => item.watchStatus === 'planned');
  const currentSeason = useMemo(() => getCurrentAnimeSeason(), []);
  const nextSeason = useMemo(() => getNextAnimeSeason(currentSeason), [currentSeason]);
  const seasonNames = isRu ? SEASON_LABELS_RU : SEASON_LABELS_EN;

  const mediaChips: Array<[MediaTypeFilter, string]> = [
    ['all', t('mediaFilter.all')],
    ['anime', t('mediaFilter.anime')],
    ...(releasesEnabled ? ([['releases', t('mediaFilter.releases')]] as Array<[MediaTypeFilter, string]>) : []),
    ...(gamesEnabled ? ([['games', t('mediaFilter.games')]] as Array<[MediaTypeFilter, string]>) : []),
  ];

  const filterChips: Array<[CollectionFilter, string, number]> = [
    ['all', isRu ? 'Все' : 'All', counts.all],
    ['watching', isRu ? 'Смотрю' : 'Watching', counts.watching],
    ['planned', isRu ? 'В планах' : 'Planned', counts.planned],
    ['completed', isRu ? 'Просмотрено' : 'Completed', counts.completed],
    ['on_hold', isRu ? 'Отложено' : 'On hold', counts.on_hold],
    ['dropped', isRu ? 'Брошено' : 'Dropped', counts.dropped],
  ];

  return (
    <div className="space-y-8">
      {/* Секция «Моя коллекция» */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-extrabold tracking-tight">
              {isRu ? 'Моя коллекция' : 'My collection'}
            </h2>
            <span className="rounded-[var(--radius-label)] bg-card px-2 py-0.5 text-xs font-bold text-muted-foreground">
              {totalVisibleCount}
            </span>
          </div>

          <ViewModeSwitch
            value={viewMode}
            modes={['frames', 'portraits', 'list']}
            onChange={setViewMode}
            labels={{
              focus: isRu ? 'В фокусе' : 'Focus',
              list: isRu ? 'Список' : 'List',
              frames: isRu ? 'Кадры' : 'Frames',
              portraits: isRu ? 'Постеры' : 'Posters',
            }}
          />
        </div>

        {mediaChips.length > 2 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {mediaChips.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={effectiveMediaFilter === key}
                onClick={() => setMediaFilter(key)}
                className={cn(
                  'min-h-10 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors sm:text-sm',
                  effectiveMediaFilter === key
                    ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-1.5">
          {filterChips.map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={cn(
                'min-h-11 rounded-[var(--radius-control)] px-3.5 text-xs font-bold transition-colors sm:text-sm',
                filter === key
                  ? 'bg-accent text-[var(--iris)]'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {label} · {count}
            </button>
          ))}
        </div>

        {showAnime && animeQuery.isLoading ? (
          <StateBlock variant={viewMode === 'list' ? 'loading-rows' : 'loading-deck'} skeletonCount={8} />
        ) : showAnime && animeQuery.error ? (
          <StateBlock
            variant="error"
            title={isRu ? 'Не удалось загрузить коллекцию' : 'Failed to load collection'}
          />
        ) : visibleItems.length === 0 ? (
          totalVisibleCount > 0 || anyLoading || anyError ? null : (
            <StateBlock
              variant="empty"
              title={isRu ? 'В этом разделе пока пусто' : 'Nothing here yet'}
              description={
                isRu
                  ? 'Подключите Shikimori, AniList, MyAnimeList или IGDB в настройках интеграций или выберите другой фильтр.'
                  : 'Connect Shikimori, AniList, MyAnimeList, or IGDB in integrations or try another filter.'
              }
            />
          )
        ) : viewMode === 'list' ? (
          <div className="rounded-[var(--radius-panel)] border border-border bg-card px-4 sm:px-5">
            {visibleItems.map((item) => {
              const displayTitle = isRu
                ? item.titleRussian || item.titleRomaji
                : item.titleRomaji || item.titleRussian;
              return (
                <MediaRow
                  key={item.id}
                  title={displayTitle}
                  subtitle={[
                    item.releaseYear ? String(item.releaseYear) : null,
                    item.genres?.[0]?.name,
                    item.personalRating ? `★ ${item.personalRating}/10` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  posterUrl={item.coverImage}
                  kind="anime"
                  onOpen={() => setSelectedAnime(item)}
                  stat={
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-bold text-foreground">
                        <span>
                          {item.watchedEpisodes} / {item.totalEpisodes || '?'}
                        </span>
                        {item.rating > 0 ? (
                          <span className="text-amber-400">★ {item.rating.toFixed(1)}</span>
                        ) : null}
                      </div>
                      <EpisodeProgressMeter
                        watchedEpisodes={item.watchedEpisodes}
                        totalEpisodes={item.totalEpisodes}
                        episodesAired={item.episodesAired}
                        status={item.status}
                      />
                    </div>
                  }
                />
              );
            })}
          </div>
        ) : (
          <div
            className={cn(
              'grid gap-2 sm:gap-4',
              viewMode === 'portraits'
                ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
                : 'grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4',
            )}
          >
            {visibleItems.map((item) => {
              const displayTitle = isRu
                ? item.titleRussian || item.titleRomaji
                : item.titleRomaji || item.titleRussian;
              return (
                <MediaCard
                  key={item.id}
                  title={displayTitle}
                  posterUrl={item.coverImage}
                  backdropQuery={{
                    title: item.titleRomaji || item.titleRussian,
                    altTitle: item.titleRussian,
                    year: item.releaseYear || null,
                    mediaType: 'tv',
                    isAnime: true,
                  }}
                  kind="anime"
                  mode={viewMode === 'portraits' ? 'portraits' : 'frames'}
                  onOpen={() => setSelectedAnime(item)}
                  footer={['watching', 'rewatching'].includes(item.watchStatus ?? '') &&
                    item.watchedEpisodes < (item.episodesAired ?? item.totalEpisodes) ? (
                      <Button type="button" className="min-h-11 w-full" disabled={markingId !== null}
                        onClick={() => handleMarkEpisode(item, item.watchedEpisodes + 1, item.watchedEpisodes)}>
                        {isRu ? 'Серия' : 'Episode'} {item.watchedEpisodes + 1} ✓
                      </Button>
                    ) : undefined}
                  stamp={
                    item.personalRating ? (
                      <>
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
                        <span>{item.personalRating}/10</span>
                      </>
                    ) : item.rating > 0 ? (
                      <>
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
                        <span>{item.rating.toFixed(1)}</span>
                      </>
                    ) : undefined
                  }
                  metaLine={
                    <>
                      <span className="truncate">
                        {item.genres?.[0]?.name || (item.releaseYear ? String(item.releaseYear) : 'TV')}
                      </span>
                      <span>
                        {item.watchedEpisodes} / {item.totalEpisodes || '?'}
                      </span>
                    </>
                  }
                >
                  <EpisodeProgressMeter
                    watchedEpisodes={item.watchedEpisodes}
                    totalEpisodes={item.totalEpisodes}
                    episodesAired={item.episodesAired}
                    status={item.status}
                  />
                </MediaCard>
              );
            })}
          </div>
        )}
      </section>

      {showReleases && releases.isLoading && <StateBlock variant="loading-deck" skeletonCount={2} />}
      {showReleases && releases.isError && <button type="button" className="min-h-11 text-primary" onClick={() => void releases.refetch()}>
        {isRu ? 'Не удалось загрузить релизы · Повторить' : 'Could not load releases · Retry'}
      </button>}
      {showReleases && visibleReleases.length > 0 && <section className="space-y-4">
        <h2 className="text-xl font-extrabold">{isRu ? 'Релизы' : 'Releases'} · {visibleReleases.length}</h2>
        <div className={cn('grid gap-2 sm:gap-4', viewMode === 'list' ? 'grid-cols-1' : 'grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4')}>
          {visibleReleases.map(item => <ReleaseContentCard key={item.id} item={watchlistItemToCatalogItem(item)}
            layout={viewMode === 'list' ? 'list' : viewMode === 'portraits' ? 'portraits' : 'frames'}
            watchlistStatus={item.status} onOpen={openDetail}
            onStatusChange={(_, status) => update.mutate({ id: item.id, status })} />)}
        </div>
      </section>}

      {showGames && gamesQuery.isLoading && <StateBlock variant={viewMode === 'list' ? 'loading-rows' : 'loading-deck'} skeletonCount={4} />}
      {showGames && gamesQuery.isError && (
        <button type="button" className="min-h-11 text-primary" onClick={() => void gamesQuery.refetch()}>
          {isRu ? 'Не удалось загрузить игры · Повторить' : 'Could not load games · Retry'}
        </button>
      )}
      {showGames && visibleGames.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-extrabold tracking-tight">
              {t('gamesStatsTitle')} · {visibleGames.length}
            </h2>
            <Link
              href="/games/library"
              className="inline-flex items-center gap-1 text-sm font-bold text-[var(--iris)] hover:underline"
            >
              <span>{t('allGamesLink')}</span>
              <ArrowUpRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>

          {viewMode === 'list' ? (
            <div className="rounded-[var(--radius-panel)] border border-border bg-card px-4 sm:px-5">
              {visibleGames.map((game) => {
                const genre = game.genres?.[0] ? localizeGameGenre(game.genres[0], lang) : null;
                const platform =
                  game.platformName ||
                  game.platforms?.[0]?.name ||
                  null;
                return (
                  <MediaRow
                    key={game.igdbId}
                    title={game.title}
                    subtitle={[
                      game.releaseYear ? String(game.releaseYear) : null,
                      genre,
                      platform,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    posterUrl={game.coverUrl}
                    kind="game"
                    onOpen={() => setSelectedGameId(game.igdbId)}
                    stat={
                      <div className="flex items-center justify-end gap-2 text-xs font-bold">
                        {game.favorite ? (
                          <Heart className="h-3.5 w-3.5 fill-rose-400 text-rose-400" aria-hidden />
                        ) : null}
                        {game.hoursPlayed != null && game.hoursPlayed > 0 ? (
                          <span className="text-muted-foreground">
                            {game.hoursPlayed} {isRu ? 'ч' : 'h'}
                          </span>
                        ) : null}
                        {game.personalRating ? (
                          <span className="text-amber-400">★ {game.personalRating}/10</span>
                        ) : game.igdbRating != null ? (
                          <span className="text-amber-400">IGDB {Math.round(game.igdbRating)}</span>
                        ) : null}
                      </div>
                    }
                  />
                );
              })}
            </div>
          ) : (
            <div
              className={cn(
                'grid gap-2 sm:gap-4',
                viewMode === 'portraits'
                  ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
                  : 'grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4',
              )}
            >
              {visibleGames.map((game) => {
                const genre = game.genres?.[0] ? localizeGameGenre(game.genres[0], lang) : null;
                const platform =
                  game.platformName ||
                  game.platforms?.[0]?.name ||
                  null;
                return (
                  <MediaCard
                    key={game.igdbId}
                    title={game.title}
                    posterUrl={game.coverUrl}
                    backdropUrl={game.backdropUrl}
                    kind="game"
                    mode={viewMode === 'portraits' ? 'portraits' : 'frames'}
                    onOpen={() => setSelectedGameId(game.igdbId)}
                    stamp={
                      game.personalRating ? (
                        <>
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
                          <span>{game.personalRating}/10</span>
                        </>
                      ) : game.igdbRating != null ? (
                        <>
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
                          <span>IGDB {Math.round(game.igdbRating)}</span>
                        </>
                      ) : undefined
                    }
                    metaLine={
                      <>
                        <span className="truncate">
                          {genre || (game.releaseYear ? String(game.releaseYear) : t('mediaFilter.games'))}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1">
                          {game.favorite ? (
                            <Heart className="h-3 w-3 fill-rose-400 text-rose-400" aria-hidden />
                          ) : null}
                          {game.hoursPlayed != null && game.hoursPlayed > 0
                            ? `${game.hoursPlayed} ${isRu ? 'ч' : 'h'}`
                            : platform || (game.releaseYear ? String(game.releaseYear) : '')}
                        </span>
                      </>
                    }
                  />
                );
              })}
            </div>
          )}
        </section>
      )}
      {/* Секция «В планах на сезоны» (как plannedSeasons() в демо) */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold tracking-tight">
            {isRu ? 'В планах на сезоны' : 'Planned seasons'}
          </h2>
          <Link
            href="/seasons"
            className="inline-flex items-center gap-1 text-sm font-bold text-[var(--iris)] hover:underline"
          >
            <span>{isRu ? 'Все сезоны' : 'All seasons'}</span>
            <ArrowUpRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>

        {plans.length > 0 && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {plans.map(item => <MediaCard key={item.id} kind="anime" title={(isRu && item.titleRussian) || item.titleRomaji || item.titleRussian}
            posterUrl={item.coverImage} onOpen={() => setSelectedAnime(item)} mode="frames"
            metaLine={<span>{item.releaseYear ?? '—'}</span>} />)}
        </div>}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {[
            {
              ref: currentSeason,
              badge: isRu ? 'Текущий сезон' : 'Current season',
            },
            {
              ref: nextSeason,
              badge: isRu ? 'Следующий сезон' : 'Next season',
            },
          ].map(({ ref, badge }) => (
            <Link
              key={`${ref.season}-${ref.year}`}
              href={`/seasons?season=${ref.season}&year=${ref.year}`}
              className="group flex items-center justify-between gap-4 rounded-[var(--radius-panel)] border border-border bg-card p-5 transition-colors hover:border-[var(--iris)]/70"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] bg-accent text-[var(--iris)]">
                  <Snowflake className="h-5 w-5" aria-hidden />
                </div>
                <div>
                  <p className="text-xs font-bold text-muted-foreground">{badge}</p>
                  <p className="mt-0.5 text-lg font-extrabold tracking-tight text-foreground group-hover:text-[var(--iris)]">
                    {seasonNames[ref.season]} {ref.year}
                  </p>
                </div>
              </div>
              <ArrowUpRight
                className="h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--iris)]"
                aria-hidden
              />
            </Link>
          ))}
        </div>
      </section>

      {selectedAnime ? (
        <AnimeDetailModal
          anime={selectedAnime}
          open={Boolean(selectedAnime)}
          onOpenChange={(open) => {
            if (!open) { setSelectedAnime(null); void animeQuery.refetch(); }
          }}
        />
      ) : null}

      {selectedGameId != null ? (
        <GameDetailModal
          igdbId={selectedGameId}
          open={selectedGameId != null}
          onOpenChange={(open) => {
            if (!open) setSelectedGameId(null);
          }}
          onSelectGame={(nextId) => setSelectedGameId(nextId)}
          onLibraryChanged={() => {
            void queryClient.invalidateQueries({ queryKey: ['profile', 'games'] });
          }}
        />
      ) : null}
    </div>
  );
}
