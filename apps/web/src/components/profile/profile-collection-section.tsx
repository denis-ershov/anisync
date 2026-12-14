'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Snowflake, Star } from 'lucide-react';
import { useLocale } from 'next-intl';

import { AnimeDetailModal } from '@/components/anime-detail-modal';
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
import type { Anime } from '@/lib/types';
import { cn } from '@/lib/utils';

type CollectionFilter = 'all' | 'watching' | 'planned' | 'completed' | 'on_hold';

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
  const locale = useLocale();
  const isRu = locale === 'ru';
  const [filter, setFilter] = useState<CollectionFilter>('all');
  const [viewMode, setViewMode] = useState<CatalogViewMode>('frames');
  const [selectedAnime, setSelectedAnime] = useState<Anime | null>(null);

  const animeQuery = useQuery<Anime[]>({
    queryKey: ['profile', 'collection'],
    queryFn: async () => {
      const res = await fetch('/api/user/anime', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to load collection');
      const data = await res.json();
      return mapLibraryResponseToAnimeList(data);
    },
    staleTime: 60_000,
  });

  const allItems = useMemo(() => animeQuery.data ?? [], [animeQuery.data]);

  const counts = useMemo(() => {
    const map = { all: allItems.length, watching: 0, planned: 0, completed: 0, on_hold: 0 };
    for (const item of allItems) {
      if (item.watchStatus === 'watching' || item.watchStatus === 'rewatching') map.watching += 1;
      else if (item.watchStatus === 'planned') map.planned += 1;
      else if (item.watchStatus === 'completed') map.completed += 1;
      else if (item.watchStatus === 'on_hold') map.on_hold += 1;
    }
    return map;
  }, [allItems]);

  const visibleItems = useMemo(() => {
    return allItems.filter((item) => {
      if (filter === 'all') return true;
      if (filter === 'watching') {
        return item.watchStatus === 'watching' || item.watchStatus === 'rewatching';
      }
      return item.watchStatus === filter;
    });
  }, [allItems, filter]);

  const currentSeason = useMemo(() => getCurrentAnimeSeason(), []);
  const nextSeason = useMemo(() => getNextAnimeSeason(currentSeason), [currentSeason]);
  const seasonNames = isRu ? SEASON_LABELS_RU : SEASON_LABELS_EN;

  const filterChips: Array<[CollectionFilter, string, number]> = [
    ['all', isRu ? 'Все' : 'All', counts.all],
    ['watching', isRu ? 'Смотрю' : 'Watching', counts.watching],
    ['planned', isRu ? 'В планах' : 'Planned', counts.planned],
    ['completed', isRu ? 'Просмотрено' : 'Completed', counts.completed],
    ['on_hold', isRu ? 'Отложено' : 'On hold', counts.on_hold],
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
              {visibleItems.length}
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

        <div className="flex flex-wrap items-center gap-1.5">
          {filterChips.map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={cn(
                'min-h-10 rounded-[var(--radius-control)] px-3.5 text-xs font-bold transition-colors sm:text-sm',
                filter === key
                  ? 'bg-accent text-[var(--iris)]'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {label} · {count}
            </button>
          ))}
        </div>

        {animeQuery.isLoading ? (
          <StateBlock variant="loading-deck" skeletonCount={8} />
        ) : animeQuery.error ? (
          <StateBlock
            variant="error"
            title={isRu ? 'Не удалось загрузить коллекцию' : 'Failed to load collection'}
          />
        ) : visibleItems.length === 0 ? (
          <StateBlock
            variant="empty"
            title={isRu ? 'В этом разделе пока пусто' : 'Nothing here yet'}
            description={
              isRu
                ? 'Подключите Shikimori, AniList или MyAnimeList в настройках интеграций или выберите другой фильтр.'
                : 'Connect Shikimori, AniList, or MyAnimeList in integrations or try another filter.'
            }
          />
        ) : viewMode === 'list' ? (
          <div className="rounded-[var(--radius-panel)] border border-border bg-card px-4 sm:px-5">
            {visibleItems.slice(0, 24).map((item) => {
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
              'grid gap-4',
              viewMode === 'portraits'
                ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
            )}
          >
            {visibleItems.slice(0, 16).map((item) => {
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
            if (!open) setSelectedAnime(null);
          }}
        />
      ) : null}
    </div>
  );
}
