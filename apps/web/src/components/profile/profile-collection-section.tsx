'use client';

import { useAnimeEntry } from '@/hooks/use-anime-entry';
import { useGameUrl } from '@/hooks/use-url-query-sync';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Film, Gamepad2, Heart, MonitorPlay, Snowflake, Star, Tv } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { useMarkEpisode } from '@/hooks/use-mark-episode';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { ReleaseScope } from '@/components/releases/release-scope';
import { useReleasesModule } from '@/components/releases/releases-module-context';
import { useReleaseWatchlist, useUpdateReleaseWatchlistItem } from '@/lib/releases/hooks';
import { watchlistItemToCatalogItem } from '@/lib/releases/utils';
import type { ReleaseWatchlistItem, ReleaseWatchlistStatus } from '@/lib/releases/types';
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
  MultiSelectFilter,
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
import {
  parseEnumParam,
  parseMultiParam,
  serializeMultiParam,
  toggleMultiValue,
} from '@/lib/ui/url-query';
import type { Anime } from '@/lib/types';
import { cn } from '@/lib/utils';

const ALLOWED_COLLECTION_STATUSES = ['watching', 'planned', 'completed', 'on_hold', 'dropped'] as const;
const ALLOWED_MEDIA_TYPES = ['anime', 'releases', 'games'] as const;

type UnifiedStatusBucket = (typeof ALLOWED_COLLECTION_STATUSES)[number];
type CollectionFilter = 'all' | UnifiedStatusBucket;
type MediaTypeKey = (typeof ALLOWED_MEDIA_TYPES)[number];

type UnifiedCollectionItem = {
  key: string;
  kind: 'anime' | 'release' | 'game';
  status: UnifiedStatusBucket;
  sortRank: number;
  updatedTs: number;
  rating: number;
  title: string;
  genres: string[];
  anime?: Anime;
  release?: ReleaseWatchlistItem;
  game?: GameLibraryEntryDto;
};

const STATUS_SORT_RANK: Record<UnifiedStatusBucket, number> = {
  watching: 0,
  planned: 1,
  on_hold: 2,
  completed: 3,
  dropped: 4,
};

const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w342';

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

function mapAnimeStatusToUnified(status: Anime['watchStatus']): UnifiedStatusBucket {
  if (status === 'watching' || status === 'rewatching') return 'watching';
  if (status === 'planned') return 'planned';
  if (status === 'completed') return 'completed';
  if (status === 'on_hold') return 'on_hold';
  if (status === 'dropped') return 'dropped';
  return 'planned';
}

function mapReleaseStatusToUnified(status: ReleaseWatchlistStatus): UnifiedStatusBucket {
  if (status === 'watching') return 'watching';
  if (status === 'plan') return 'planned';
  if (status === 'watched') return 'completed';
  if (status === 'on_hold') return 'on_hold';
  return 'dropped';
}

function toTimestamp(value: string | null | undefined): number {
  if (!value) return 0;
  const ts = Date.parse(value);
  return Number.isFinite(ts) ? ts : 0;
}

export function ProfileCollectionSection() {
  return <ReleaseScope><ProfileCollection /></ReleaseScope>;
}

function ProfileCollection() {
  const { handleMarkEpisode, markingId } = useMarkEpisode();
  const { openDetail } = useReleasesModule();
  const { user, isLoading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  const t = useTranslations('Profile');
  const locale = useLocale();
  const isRu = locale === 'ru';
  const lang = isRu ? 'ru' : 'en';
  const searchParams = useSearchParams();
  const releasesEnabled = isClientFeatureEnabled('releases');
  const gamesModuleEnabled = isClientFeatureEnabled('games');
  const gamesEnabled = gamesModuleEnabled && Boolean(user?.settings?.igdbEnabled);
  const releases = useReleaseWatchlist(lang, releasesEnabled);
  const updateRelease = useUpdateReleaseWatchlistItem();

  const [selectedStatuses, setSelectedStatuses] = useState<UnifiedStatusBucket[]>(() =>
    parseMultiParam(searchParams.get('filter'), ALLOWED_COLLECTION_STATUSES),
  );
  const [selectedMedia, setSelectedMedia] = useState<MediaTypeKey[]>(() =>
    parseMultiParam(searchParams.get('media'), ALLOWED_MEDIA_TYPES),
  );
  const [selectedGenres, setSelectedGenres] = useState<string[]>(() =>
    parseMultiParam(searchParams.get('genre')),
  );
  const [viewMode, setViewMode] = useState<CatalogViewMode>(() =>
    parseEnumParam(searchParams.get('view'), ['frames', 'portraits', 'list'] as const, 'frames'),
  );
  const [selectedGameId, setSelectedGameId] = useGameUrl();

  // Не сбрасываем ?media=games пока загружается пользователь
  const effectiveMedia = useMemo<MediaTypeKey[]>(
    () =>
      selectedMedia.filter((m) => {
        if (m === 'games' && !authLoading && !gamesEnabled) return false;
        if (m === 'releases' && !releasesEnabled) return false;
        return true;
      }),
    [selectedMedia, authLoading, gamesEnabled, releasesEnabled],
  );
  const isAllMedia = effectiveMedia.length === 0;
  const isOnlyGames = effectiveMedia.length === 1 && effectiveMedia[0] === 'games';
  const includesGames = effectiveMedia.includes('games') || (isAllMedia && gamesEnabled);
  const showStatusPill = selectedStatuses.length !== 1;

  const serializedStatuses = serializeMultiParam(selectedStatuses);
  const serializedMedia = serializeMultiParam(effectiveMedia);
  const serializedGenres = serializeMultiParam(selectedGenres);

  useSyncUrlQuery(
    {
      filter: serializedStatuses,
      view: viewMode,
      media: serializedMedia,
      genre: serializedGenres,
    },
    { filter: '', view: 'frames', media: '', genre: '' },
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
  const [selectedAnime, setSelectedAnime, setSnapshot] = useAnimeEntry(animeQuery.data);

  const gamesQuery = useQuery<GameLibraryEntryDto[]>({
    queryKey: ['profile', 'games'],
    enabled: gamesEnabled,
    queryFn: async () => {
      const res = await fetch('/api/games/library?pageSize=200', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to load games library');
      const data = (await res.json()) as {
        items?: GameLibraryEntryDto[];
        entries?: GameLibraryEntryDto[];
      };
      if (Array.isArray(data.items)) return data.items;
      return Array.isArray(data.entries) ? data.entries : [];
    },
    staleTime: 60_000,
  });

  const allAnime = useMemo(() => animeQuery.data ?? [], [animeQuery.data]);
  const allReleases = useMemo(() => releases.data ?? [], [releases.data]);
  const allGames = useMemo(() => gamesQuery.data ?? [], [gamesQuery.data]);

  const showAnime = isAllMedia || effectiveMedia.includes('anime');
  const showReleases =
    releasesEnabled && (isAllMedia || effectiveMedia.includes('releases'));
  const showGames =
    (gamesEnabled || (authLoading && effectiveMedia.includes('games'))) &&
    (isAllMedia || effectiveMedia.includes('games'));

  // Собираем единый объединённый список аниме, релизов и игр
  const unifiedAll = useMemo<UnifiedCollectionItem[]>(() => {
    const list: UnifiedCollectionItem[] = [];

    for (const item of allAnime) {
      const status = mapAnimeStatusToUnified(item.watchStatus);
      const displayTitle = isRu
        ? item.titleRussian || item.titleRomaji
        : item.titleRomaji || item.titleRussian;
      const genres = (item.genres ?? []).map((g) => g.name.trim()).filter(Boolean);
      list.push({
        key: `anime:${item.id}`,
        kind: 'anime',
        status,
        sortRank: STATUS_SORT_RANK[status],
        updatedTs: 0,
        rating: item.personalRating || item.rating || 0,
        title: displayTitle,
        genres,
        anime: item,
      });
    }

    if (releasesEnabled) {
      for (const rel of allReleases) {
        const status = mapReleaseStatusToUnified(rel.status);
        const displayTitle = isRu && rel.titleRu ? rel.titleRu : rel.title;
        const rawGenre = (isRu ? rel.genreRu : rel.genre) || rel.genre || rel.genreRu || '';
        const genres = rawGenre
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean);
        list.push({
          key: `release:${rel.id}`,
          kind: 'release',
          status,
          sortRank: STATUS_SORT_RANK[status],
          updatedTs: toTimestamp(rel.addedAt),
          rating: rel.rating ?? 0,
          title: displayTitle,
          genres,
          release: rel,
        });
      }
    }

    if (gamesEnabled) {
      for (const game of allGames) {
        const status = mapGameStatusToProfileFilter(game.status);
        const genres = (game.genres ?? [])
          .map((g) => localizeGameGenre(g, lang))
          .filter(Boolean);
        list.push({
          key: `game:${game.igdbId}`,
          kind: 'game',
          status,
          sortRank: STATUS_SORT_RANK[status],
          updatedTs: toTimestamp(game.updatedAt || game.addedAt),
          rating: game.personalRating || (game.igdbRating != null ? game.igdbRating / 10 : 0),
          title: game.title,
          genres,
          game,
        });
      }
    }

    return list;
  }, [allAnime, allReleases, allGames, releasesEnabled, gamesEnabled, isRu, lang]);

  // Счётчики по типам медиа
  const mediaCounts = useMemo(() => {
    const anime = allAnime.length;
    const rel = releasesEnabled ? allReleases.length : 0;
    const games = gamesEnabled ? allGames.length : 0;
    return {
      all: anime + rel + games,
      anime,
      releases: rel,
      games,
    };
  }, [allAnime.length, allReleases.length, allGames.length, releasesEnabled, gamesEnabled]);

  // Отфильтрованный по типу медиа массив (для подсчёта статусов и доступных жанров)
  const mediaScopedItems = useMemo(() => {
    if (isAllMedia) return unifiedAll;
    const allowAnime = effectiveMedia.includes('anime');
    const allowReleases = effectiveMedia.includes('releases');
    const allowGames = effectiveMedia.includes('games');
    return unifiedAll.filter((item) => {
      if (item.kind === 'anime') return allowAnime;
      if (item.kind === 'release') return allowReleases;
      return allowGames;
    });
  }, [unifiedAll, isAllMedia, effectiveMedia]);

  const genreOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of mediaScopedItems) {
      const seen = new Set<string>();
      for (const g of item.genres) {
        if (!g || seen.has(g)) continue;
        seen.add(g);
        counts.set(g, (counts.get(g) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b, locale))
      .map(([value, count]) => ({ value, label: value, count }));
  }, [mediaScopedItems, locale]);

  const statusCounts = useMemo(() => {
    const map = { all: mediaScopedItems.length, watching: 0, planned: 0, completed: 0, on_hold: 0, dropped: 0 };
    for (const item of mediaScopedItems) {
      map[item.status] += 1;
    }
    return map;
  }, [mediaScopedItems]);

  const visibleItems = useMemo(() => {
    const statusSet = new Set(selectedStatuses);
    const genreSet = new Set(selectedGenres);
    const filtered = mediaScopedItems.filter((item) => {
      if (statusSet.size > 0 && !statusSet.has(item.status)) return false;
      if (genreSet.size > 0 && !item.genres.some((g) => genreSet.has(g))) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (a.sortRank !== b.sortRank) return a.sortRank - b.sortRank;
      if (a.updatedTs !== b.updatedTs) return b.updatedTs - a.updatedTs;
      if (a.rating !== b.rating) return b.rating - a.rating;
      return a.title.localeCompare(b.title);
    });
  }, [mediaScopedItems, selectedStatuses, selectedGenres]);

  const anyLoading =
    (showAnime && animeQuery.isLoading) ||
    (showReleases && releases.isLoading) ||
    (showGames && (authLoading || gamesQuery.isLoading));
  const allErrored =
    (!showAnime || Boolean(animeQuery.error)) &&
    (!showReleases || Boolean(releases.error)) &&
    (!showGames || Boolean(gamesQuery.error));

  const plans = allAnime.filter((item) => item.watchStatus === 'planned');
  const currentSeason = useMemo(() => getCurrentAnimeSeason(), []);
  const nextSeason = useMemo(() => getNextAnimeSeason(currentSeason), [currentSeason]);
  const seasonNames = isRu ? SEASON_LABELS_RU : SEASON_LABELS_EN;

  // Умные подписи статусов: объединяем «Смотрю / Играю» -> «В процессе» и «Просмотрено / Пройдено» -> «Завершено» в общем режиме
  const statusLabels = useMemo<Record<CollectionFilter, string>>(() => {
    if (isOnlyGames) {
      return {
        all: t('statusFilter.all'),
        watching: t('statusFilter.playing'),
        planned: t('statusFilter.planned'),
        completed: t('statusFilter.gamesCompleted'),
        on_hold: t('statusFilter.onHold'),
        dropped: t('statusFilter.dropped'),
      };
    }
    if (includesGames) {
      return {
        all: t('statusFilter.all'),
        watching: t('statusFilter.inProgress'),
        planned: t('statusFilter.planned'),
        completed: t('statusFilter.finished'),
        on_hold: t('statusFilter.onHold'),
        dropped: t('statusFilter.dropped'),
      };
    }
    return {
      all: t('statusFilter.all'),
      watching: t('statusFilter.watching'),
      planned: t('statusFilter.planned'),
      completed: t('statusFilter.completed'),
      on_hold: t('statusFilter.onHold'),
      dropped: t('statusFilter.dropped'),
    };
  }, [isOnlyGames, includesGames, t]);

  const statusFilterChips: Array<[UnifiedStatusBucket, string, number]> = [
    ['watching', statusLabels.watching, statusCounts.watching],
    ['planned', statusLabels.planned, statusCounts.planned],
    ['completed', statusLabels.completed, statusCounts.completed],
    ['on_hold', statusLabels.on_hold, statusCounts.on_hold],
    ['dropped', statusLabels.dropped, statusCounts.dropped],
  ];

  const mediaChips: Array<[MediaTypeKey, string, number]> = [
    ['anime', t('mediaFilter.anime'), mediaCounts.anime],
    ...(releasesEnabled
      ? ([['releases', t('mediaFilter.releases'), mediaCounts.releases]] as Array<[MediaTypeKey, string, number]>)
      : []),
    ...(gamesEnabled || (authLoading && selectedMedia.includes('games'))
      ? ([['games', t('mediaFilter.games'), mediaCounts.games]] as Array<[MediaTypeKey, string, number]>)
      : []),
  ];

  const renderKindPill = (item: UnifiedCollectionItem) => {
    if (effectiveMedia.length === 1) return null;
    if (item.kind === 'anime') {
      return (
        <span className="inline-flex items-center gap-1 rounded-[var(--radius-label)] bg-accent/80 px-1.5 py-0.5 text-[10px] font-extrabold text-[var(--iris)]">
          <MonitorPlay className="h-3 w-3" aria-hidden />
          {t('mediaFilter.anime')}
        </span>
      );
    }
    if (item.kind === 'game') {
      return (
        <span className="inline-flex items-center gap-1 rounded-[var(--radius-label)] bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-300">
          <Gamepad2 className="h-3 w-3" aria-hidden />
          {isRu ? 'Игра' : 'Game'}
        </span>
      );
    }
    const isMovie = item.release?.type === 'movie';
    return (
      <span className="inline-flex items-center gap-1 rounded-[var(--radius-label)] bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-[var(--mint)]">
        {isMovie ? <Film className="h-3 w-3" aria-hidden /> : <Tv className="h-3 w-3" aria-hidden />}
        {isMovie ? (isRu ? 'Фильм' : 'Movie') : (isRu ? 'Сериал' : 'Show')}
      </span>
    );
  };

  const renderStatusPill = (status: UnifiedStatusBucket, kind: UnifiedCollectionItem['kind']) => {
    const label =
      kind === 'game'
        ? status === 'watching'
          ? t('statusFilter.playing')
          : status === 'completed'
            ? t('statusFilter.gamesCompleted')
            : statusLabels[status]
        : status === 'watching'
          ? t('statusFilter.watching')
          : status === 'completed'
            ? t('statusFilter.completed')
            : statusLabels[status];
    return (
      <span className="rounded-[var(--radius-label)] bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
        {label}
      </span>
    );
  };

  return (
    <div className="space-y-8">
      {/* Единая секция «Моя коллекция» (аниме + релизы + игры) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-extrabold tracking-tight">
              {isRu ? 'Моя коллекция' : 'My collection'}
            </h2>
            <span className="rounded-[var(--radius-label)] bg-card px-2 py-0.5 text-xs font-bold text-muted-foreground">
              {visibleItems.length}
            </span>
            {isOnlyGames && gamesEnabled ? (
              <Link
                href="/games/library"
                className="inline-flex items-center gap-1 text-xs font-bold text-[var(--iris)] hover:underline"
              >
                <span>{t('allGamesLink')}</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            ) : null}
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

        {/* Фильтр по типу медиа (поддерживается мультивыбор) */}
        {mediaChips.length > 1 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-pressed={isAllMedia}
              onClick={() => setSelectedMedia([])}
              className={cn(
                'min-h-10 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors sm:text-sm',
                isAllMedia
                  ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              {t('mediaFilter.all')} · {mediaCounts.all}
            </button>
            {mediaChips.map(([key, label, count]) => {
              const active = effectiveMedia.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedMedia((prev) => toggleMultiValue(prev, key))}
                  className={cn(
                    'min-h-10 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors sm:text-sm',
                    active
                      ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground',
                  )}
                >
                  {label} · {count}
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Единый фильтр по статусам (мультивыбор) + жанры */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-pressed={selectedStatuses.length === 0}
              onClick={() => setSelectedStatuses([])}
              className={cn(
                'min-h-11 rounded-[var(--radius-control)] px-3.5 text-xs font-bold transition-colors sm:text-sm',
                selectedStatuses.length === 0
                  ? 'bg-accent text-[var(--iris)]'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {statusLabels.all} · {statusCounts.all}
            </button>
            {statusFilterChips.map(([key, label, count]) => {
              const active = selectedStatuses.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedStatuses((prev) => toggleMultiValue(prev, key))}
                  className={cn(
                    'min-h-11 rounded-[var(--radius-control)] px-3.5 text-xs font-bold transition-colors sm:text-sm',
                    active
                      ? 'bg-accent text-[var(--iris)]'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  {label} · {count}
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
                placeholder={isRu ? 'Все жанры' : 'All genres'}
                label={isRu ? 'Жанры' : 'Genres'}
                className="w-full sm:w-52"
              />
            ) : null}
            {selectedMedia.length > 0 || selectedStatuses.length > 0 || selectedGenres.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-10 px-2.5 text-xs font-bold text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setSelectedMedia([]);
                  setSelectedStatuses([]);
                  setSelectedGenres([]);
                }}
              >
                {isRu ? 'Сбросить' : 'Reset'}
              </Button>
            ) : null}
          </div>
        </div>

        {/* Точечные ошибки отдельных источников, если остальное загрузилось */}
        {!allErrored && (showReleases && releases.isError || showGames && gamesQuery.isError) ? (
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-muted-foreground">
            {showReleases && releases.isError ? (
              <button
                type="button"
                className="min-h-9 text-primary hover:underline"
                onClick={() => void releases.refetch()}
              >
                {isRu ? 'Не удалось загрузить релизы · Повторить' : 'Could not load releases · Retry'}
              </button>
            ) : null}
            {showGames && gamesQuery.isError ? (
              <button
                type="button"
                className="min-h-9 text-primary hover:underline"
                onClick={() => void gamesQuery.refetch()}
              >
                {isRu ? 'Не удалось загрузить игры · Повторить' : 'Could not load games · Retry'}
              </button>
            ) : null}
          </div>
        ) : null}

        {anyLoading && visibleItems.length === 0 ? (
          <StateBlock variant={viewMode === 'list' ? 'loading-rows' : 'loading-deck'} skeletonCount={8} />
        ) : allErrored && visibleItems.length === 0 ? (
          <StateBlock
            variant="error"
            title={isRu ? 'Не удалось загрузить коллекцию' : 'Failed to load collection'}
            actionLabel={isRu ? 'Повторить' : 'Retry'}
            onAction={() => {
              if (showAnime) void animeQuery.refetch();
              if (showReleases) void releases.refetch();
              if (showGames) void gamesQuery.refetch();
            }}
          />
        ) : visibleItems.length === 0 ? (
          <StateBlock
            variant="empty"
            title={isRu ? 'В этом разделе пока пусто' : 'Nothing here yet'}
            description={
              isOnlyGames
                ? isRu
                  ? 'Добавьте игры в каталоге или выберите другой статус.'
                  : 'Add games from the catalog or try another status filter.'
                : isRu
                  ? 'Подключите Shikimori, AniList, MyAnimeList или IGDB в настройках интеграций или выберите другой фильтр.'
                  : 'Connect Shikimori, AniList, MyAnimeList, or IGDB in integrations or try another filter.'
            }
          />
        ) : viewMode === 'list' ? (
          <div className="rounded-[var(--radius-panel)] border border-border bg-card px-4 sm:px-5">
            {visibleItems.map((entry) => {
              if (entry.kind === 'anime' && entry.anime) {
                const item = entry.anime;
                return (
                  <MediaRow
                    key={entry.key}
                    title={entry.title}
                    subtitle={
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {renderKindPill(entry)}
                        {showStatusPill ? renderStatusPill(entry.status, 'anime') : null}
                        <span>
                          {[
                            item.releaseYear ? String(item.releaseYear) : null,
                            item.genres?.[0]?.name,
                            item.personalRating ? `★ ${item.personalRating}/10` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    }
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
              }

              if (entry.kind === 'game' && entry.game) {
                const game = entry.game;
                const genre = game.genres?.[0] ? localizeGameGenre(game.genres[0], lang) : null;
                const platform = game.platformName || game.platforms?.[0]?.name || null;
                return (
                  <MediaRow
                    key={entry.key}
                    title={game.title}
                    subtitle={
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {renderKindPill(entry)}
                        {showStatusPill ? renderStatusPill(entry.status, 'game') : null}
                        <span>
                          {[game.releaseYear ? String(game.releaseYear) : null, genre, platform]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    }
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
              }

              if (entry.kind === 'release' && entry.release) {
                const rel = entry.release;
                const genre = (isRu && rel.genreRu ? rel.genreRu : rel.genre) || null;
                const year = rel.releaseDate?.slice(0, 4) || null;
                return (
                  <MediaRow
                    key={entry.key}
                    title={entry.title}
                    subtitle={
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {renderKindPill(entry)}
                        {showStatusPill ? renderStatusPill(entry.status, 'release') : null}
                        <span>{[year, genre].filter(Boolean).join(' · ')}</span>
                      </span>
                    }
                    posterUrl={rel.posterPath ? `${TMDB_POSTER_BASE}${rel.posterPath}` : null}
                    kind={rel.type === 'movie' ? 'movie' : 'show'}
                    onOpen={() => openDetail(watchlistItemToCatalogItem(rel))}
                    stat={
                      <div className="flex items-center justify-end gap-2 text-xs font-bold">
                        {rel.rating ? (
                          <span className="text-amber-400">★ {rel.rating.toFixed(1)}</span>
                        ) : null}
                      </div>
                    }
                  />
                );
              }

              return null;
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
            {visibleItems.map((entry) => {
              if (entry.kind === 'anime' && entry.anime) {
                const item = entry.anime;
                return (
                  <MediaCard
                    key={entry.key}
                    title={entry.title}
                    posterUrl={item.coverImage}
                    backdropQuery={{
                      malId: item.malId ?? null,
                      title: item.titleRomaji || item.titleRussian,
                      altTitle: item.titleRussian,
                      year: item.releaseYear || null,
                      mediaType: item.format?.toLowerCase() === 'movie' ? 'movie' : 'tv',
                      isAnime: true,
                    }}
                    kind="anime"
                    mode={viewMode === 'portraits' ? 'portraits' : 'frames'}
                    onOpen={() => setSelectedAnime(item)}
                    corner={renderKindPill(entry)}
                    footer={
                      ['watching', 'rewatching'].includes(item.watchStatus ?? '') &&
                      item.watchedEpisodes < (item.episodesAired ?? item.totalEpisodes) ? (
                        <Button
                          type="button"
                          className="min-h-11 w-full"
                          disabled={markingId !== null}
                          onClick={() => handleMarkEpisode(item, item.watchedEpisodes + 1, item.watchedEpisodes)}
                        >
                          {isRu ? 'Серия' : 'Episode'} {item.watchedEpisodes + 1} ✓
                        </Button>
                      ) : undefined
                    }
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
              }

              if (entry.kind === 'game' && entry.game) {
                const game = entry.game;
                const genre = game.genres?.[0] ? localizeGameGenre(game.genres[0], lang) : null;
                const platform = game.platformName || game.platforms?.[0]?.name || null;
                return (
                  <MediaCard
                    key={entry.key}
                    title={game.title}
                    posterUrl={game.coverUrl}
                    backdropUrl={game.backdropUrl}
                    kind="game"
                    mode={viewMode === 'portraits' ? 'portraits' : 'frames'}
                    onOpen={() => setSelectedGameId(game.igdbId)}
                    corner={renderKindPill(entry)}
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
                  >
                    {showStatusPill ? (
                      <div className="flex items-center justify-between gap-2">
                        {renderStatusPill(entry.status, 'game')}
                        {platform && game.hoursPlayed != null && game.hoursPlayed > 0 ? (
                          <span className="truncate text-[11px] font-semibold text-muted-foreground">
                            {platform}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </MediaCard>
                );
              }

              if (entry.kind === 'release' && entry.release) {
                const rel = entry.release;
                const genre = (isRu && rel.genreRu ? rel.genreRu : rel.genre) || null;
                const year = rel.releaseDate?.slice(0, 4) || null;
                return (
                  <MediaCard
                    key={entry.key}
                    title={entry.title}
                    posterUrl={rel.posterPath ? `${TMDB_POSTER_BASE}${rel.posterPath}` : null}
                    backdropQuery={{
                      tmdbId: rel.tmdbId,
                      title: rel.title,
                      altTitle: rel.titleRu,
                      mediaType: rel.type === 'movie' ? 'movie' : 'tv',
                      isAnime: false,
                    }}
                    kind={rel.type === 'movie' ? 'movie' : 'show'}
                    mode={viewMode === 'portraits' ? 'portraits' : 'frames'}
                    onOpen={() => openDetail(watchlistItemToCatalogItem(rel))}
                    corner={renderKindPill(entry)}
                    stamp={
                      rel.rating ? (
                        <>
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
                          <span>{rel.rating.toFixed(1)}</span>
                        </>
                      ) : undefined
                    }
                    metaLine={
                      <>
                        <span className="truncate">{genre || year || 'TMDB'}</span>
                        <span>{year || (rel.type === 'movie' ? (isRu ? 'Фильм' : 'Movie') : (isRu ? 'Сериал' : 'Show'))}</span>
                      </>
                    }
                    footer={
                      rel.status === 'watching' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="min-h-10 w-full text-xs font-bold"
                          onClick={() => updateRelease.mutate({ id: rel.id, status: 'watched' })}
                        >
                          {isRu ? 'Отметить просмотренным' : 'Mark completed'}
                        </Button>
                      ) : undefined
                    }
                  >
                    {showStatusPill ? (
                      <div>{renderStatusPill(entry.status, 'release')}</div>
                    ) : null}
                  </MediaCard>
                );
              }

              return null;
            })}
          </div>
        )}
      </section>

      {/* Секция «В планах на сезоны» */}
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

        {plans.length > 0 && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {plans.map((item) => (
              <MediaCard
                key={item.id}
                kind="anime"
                title={(isRu && item.titleRussian) || item.titleRomaji || item.titleRussian}
                posterUrl={item.coverImage}
                onOpen={() => setSelectedAnime(item)}
                mode="frames"
                metaLine={<span>{item.releaseYear ?? '—'}</span>}
              />
            ))}
          </div>
        )}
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
          key={selectedAnime.userRateId}
          onEntryChanged={(entry) => setSnapshot(prev => prev?.userRateId === entry.userRateId ? entry : prev)}
          anime={selectedAnime}
          open={Boolean(selectedAnime)}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedAnime(null);

            }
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
