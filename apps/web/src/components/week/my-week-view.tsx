'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { diffDateKeys, isValidDateKey, parseEnumParam } from '@/lib/ui/url-query';
import { addDaysToDateKey, resolveTimeZone, zonedDateKey } from '@/lib/timezone';
import { getAiredEarlierTodayInstant } from '@/lib/integrations/schedule-day';
import { sanitizeNextEpisodeDate } from '@/lib/integrations/library-schedule-import';
import { useAnimeEntry } from '@/hooks/use-anime-entry';
import { clearModalParams, updateUrl, useGameUrl } from '@/hooks/use-url-query-sync';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, CheckCircle2, Clock3, Ellipsis, Star } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { AnimeDetailModal } from '@/components/anime-detail-modal';
import { GameDetailModal } from '@/components/games/game-detail-modal';
import {
  EpisodeProgressMeter,
  MediaArtwork,
  MediaCard,
  MediaRow,
  PageHeading,
  StateBlock,
  useMediaVisuals,
  ViewModeSwitch,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { useMarkEpisode } from '@/hooks/use-mark-episode';
import { useAuth } from '@/contexts/auth-context';
import { resolveAiredEpisodesCount } from '@/lib/anime-episodes';
import { mapLibraryResponseToAnimeList } from '@/lib/anime-api-mapper';
import { localizeGameGenre } from '@/lib/games/dictionaries';
import type { GameLibraryEntryDto } from '@/lib/games/types';
import {
  getGameWeekDayOffset,
  isGameEligibleForWeekRelease,
} from '@/lib/games/week-profile-helpers';
import { evaluateShowContinueWatching } from '@/lib/releases/show-progress';
import { isClientFeatureEnabled } from '@/lib/feature-flags';
import type { ReleaseWatchlistItem } from '@/lib/releases/types';
import type { Anime } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useReleaseWatchlist } from '@/lib/releases/hooks';
import { watchlistItemToCatalogItem } from '@/lib/releases/utils';
import { ReleaseScope } from '@/components/releases/release-scope';
import { useReleasesModule } from '@/components/releases/releases-module-context';
import { useRouter } from '@/navigation';

const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w342';

const DAY_INDEX_MAP: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

type WeekEvent = {
  key: string;
  kind: 'anime' | 'show' | 'movie' | 'game';
  dayOffset: number; // 0..6 (0 = today)
  title: string;
  originalTitle?: string | null;
  posterUrl: string | null;
  backdropUrl?: string | null;
  tmdbId?: number | null;
  rating: number | null;
  genre: string | null;
  studio: string | null;
  timeLabel: string | null;
  eventLabel: string;
  watchedEpisodes: number;
  totalEpisodes: number;
  airedEpisodes: number | null;
  status?: string | null;
  anime?: Anime;
  release?: ReleaseWatchlistItem;
  game?: GameLibraryEntryDto;
};

function getDayOffsetForIsoDate(isoDate: string | null | undefined, todayKey: string, zone: string): number | null {
  if (!isoDate) return null;
  let key: string;
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    if (!isValidDateKey(isoDate)) return null;
    key = isoDate;
  } else {
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) return null;
    key = zonedDateKey(parsed, zone);
  }
  const diffDays = diffDateKeys(key, todayKey);
  return diffDays !== null && diffDays >= 0 && diffDays <= 6 ? diffDays : null;
}

function getDayOffsetForAnime(
  anime: Anime,
  todayKey: string,
  zone: string,
  now: Date = new Date()
): number | null {
  const effectiveNext = sanitizeNextEpisodeDate(anime.nextEpisodeDate, anime.status);
  if (effectiveNext) {
    const byDate = getDayOffsetForIsoDate(effectiveNext, todayKey, zone);
    if (byDate !== null) return byDate;

    const airedEarlier = getAiredEarlierTodayInstant(
      {
        watchStatus: anime.watchStatus,
        nextEpisodeDate: effectiveNext,
        episodesAired: anime.episodesAired ?? null,
        status: anime.status,
      },
      now,
      { timeZone: zone },
    );
    if (airedEarlier) return 0;
  }
  return null;
}

function HeroFeatureCard({
  event,
  dayLabel,
  onMarkNext,
  onOpen,
  marking,
}: {
  event: WeekEvent;
  dayLabel?: string;
  onMarkNext?: () => void;
  onOpen: () => void;
  marking?: boolean;
}) {
  const t = useTranslations('MyWeek');
  const [logoFailed, setLogoFailed] = useState(false);
  const visuals = useMediaVisuals({
    enabled: event.kind !== 'game',
    existingBackdropUrl: event.backdropUrl,
    tmdbId: event.tmdbId,
    malId: event.anime?.malId ?? null,
    mediaType:
      event.kind === 'movie' || event.anime?.format?.toLowerCase() === 'movie' ? 'movie' : 'tv',
    title: event.originalTitle || event.title,
    altTitle: event.title,
    isAnime: event.kind === 'anime',
    fetchLogo: event.kind !== 'game',
  });
  const cleanBackdrop = visuals.backdropUrl;
  const heroLogo = visuals.isCleanBackdrop ? visuals.logoUrl : null;
  useEffect(() => {
    setLogoFailed(false);
  }, [heroLogo]);
  const showHeroLogo = Boolean(heroLogo && !logoFailed);

  const unwatched =
    event.airedEpisodes != null ? Math.max(0, event.airedEpisodes - event.watchedEpisodes) : 0;
  const canIncrement =
    event.kind === 'anime' &&
    Boolean(onMarkNext) &&
    (event.airedEpisodes == null || event.watchedEpisodes < event.airedEpisodes);

  return (
    <article className="relative isolate flex min-h-[340px] items-end overflow-hidden rounded-[var(--radius-panel)] border border-border bg-[#191c30] text-white sm:items-center">
      <div className="absolute inset-0 -z-10">
        <div className="absolute inset-y-0 right-0 h-[68%] w-full sm:h-full sm:w-[78%]">
          <MediaArtwork
            posterUrl={event.posterUrl}
            backdropUrl={cleanBackdrop}
            preferWide
            kind={event.kind}
            imgClassName="object-[32%_center]"
          />
        </div>
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[linear-gradient(transparent_8%,rgba(24,28,48,0.35)_25%,#181c30_68%)] sm:bg-[linear-gradient(90deg,#181c30_0%,#181c30_22%,rgba(24,28,48,0.94)_32%,rgba(24,28,48,0.52)_52%,transparent_75%),linear-gradient(transparent_46%,rgba(16,19,36,0.75))]"
        />
      </div>

      <div className="w-full max-w-[490px] p-5 pt-28 sm:p-8 md:p-10">
        <div className="inline-flex items-center gap-2 rounded-[var(--radius-label)] bg-[#131423]/75 px-2.5 py-1 text-xs font-bold text-[#d9ceff] sm:bg-transparent sm:p-0 sm:text-sm">
          <Clock3 className="h-4 w-4 shrink-0" aria-hidden />
          <span>
            {dayLabel ? `${dayLabel} · ` : ''}
            {event.timeLabel ? `${event.timeLabel} · ` : ''}
            {event.eventLabel}
          </span>
        </div>

        <h2 className="group/hero-title relative mt-2.5 sm:mt-3.5">
          {showHeroLogo && heroLogo ? (
            <button
              type="button"
              onClick={onOpen}
              title={event.title}
              className="group/logo block text-left focus-visible:outline-offset-4"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={heroLogo}
                alt={event.title}
                onError={() => setLogoFailed(true)}
                className="max-h-[58px] max-w-[min(360px,86vw)] w-auto object-contain object-left drop-shadow-[0_4px_16px_rgba(0,0,0,0.88)] transition-transform duration-200 group-hover/logo:scale-[1.02] sm:max-h-[76px]"
              />
              <span className="mt-2 block line-clamp-1 text-sm font-semibold text-white/85">
                {event.title}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpen}
              title={event.title}
              className={cn(
                'text-left font-extrabold leading-[1.08] tracking-[-0.04em] text-white transition-colors hover:text-[#d6caff]',
                event.title.length > 48
                  ? 'text-xl sm:text-2xl lg:text-[32px]'
                  : 'text-2xl sm:text-4xl lg:text-[44px]',
              )}
            >
              <span className="line-clamp-3">{event.title}</span>
            </button>
          )}
          {!showHeroLogo && event.title.length > 48 ? (
            <span
              role="tooltip"
              className="pointer-events-none absolute left-0 top-full z-20 mt-2 max-w-[460px] translate-y-1 rounded-[var(--radius-label)] border border-white/15 bg-[#0e101d]/95 px-3 py-2 text-xs font-bold leading-snug text-white opacity-0 shadow-xl backdrop-blur-md transition-all duration-150 group-hover/hero-title:translate-y-0 group-hover/hero-title:opacity-100 group-focus-within/hero-title:translate-y-0 group-focus-within/hero-title:opacity-100"
            >
              {event.title}
            </span>
          ) : null}
        </h2>

        <div className="mt-2.5 flex flex-wrap items-center gap-2.5 text-xs font-semibold text-[#e0e0ec] sm:text-sm">
          {event.rating != null && event.rating > 0 ? (
            <span className="inline-flex items-center gap-1 font-extrabold text-[#ffdc88]">
              <Star className="h-3.5 w-3.5 fill-current" aria-hidden />
              {event.kind === 'game' ? `IGDB ${Math.round(event.rating)}` : event.rating.toFixed(1)}
            </span>
          ) : null}
          {event.genre ? (
            <span className="border-l border-white/25 pl-2.5">{event.genre}</span>
          ) : null}
          {event.studio ? (
            <span className="border-l border-white/25 pl-2.5">{event.studio}</span>
          ) : null}
        </div>

        {event.kind === 'anime' ? (
          <div className="mt-5 max-w-[320px] space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold">
              <strong className="text-white">
                {t('progressRatio', {
                  watched: event.watchedEpisodes,
                  total: event.totalEpisodes || '?',
                })}
              </strong>
              <span className="text-[#d9ceff]">
                {unwatched > 0 ? t('availableCount', { count: unwatched }) : t('caughtUp')}
              </span>
            </div>
            <EpisodeProgressMeter
              watchedEpisodes={event.watchedEpisodes}
              totalEpisodes={event.totalEpisodes}
              episodesAired={event.airedEpisodes}
              status={event.status}
              heightClassName="h-[6px]"
            />
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          {event.kind === 'anime' ? (
            <Button
              type="button"
              disabled={marking}
              onClick={canIncrement ? onMarkNext : onOpen}
              className={cn(
                'min-h-11 gap-2 rounded-[var(--radius-control)] px-4 text-sm font-extrabold',
                canIncrement
                  ? 'bg-[#b9a2ff] text-[#1c1334] hover:bg-[#d2c3ff]'
                  : 'border border-white/20 bg-white/10 text-white hover:bg-white/20',
              )}
            >
              {canIncrement ? <Check className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
              <span>
                {canIncrement
                  ? t('markNext', { episode: event.watchedEpisodes + 1 })
                  : t('caughtUp')}
              </span>
            </Button>
          ) : (
            <Button
              type="button"
              onClick={onOpen}
              className="min-h-11 gap-2 rounded-[var(--radius-control)] bg-[#b9a2ff] px-4 text-sm font-extrabold text-[#1c1334] hover:bg-[#d2c3ff]"
            >
              <span>{t('details')}</span>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={onOpen}
            aria-label={t('details')}
            className="h-11 w-11 rounded-[var(--radius-control)] border border-white/20 bg-white/10 p-0 text-white hover:bg-white/20 hover:text-white"
          >
            <Ellipsis className="h-5 w-5" />
          </Button>
        </div>
      </div>
    </article>
  );
}

export function MyWeekView() {
  return <ReleaseScope><WeekContent /></ReleaseScope>;
}

function WeekContent() {
  const t = useTranslations('MyWeek');
  const locale = useLocale();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const params = useSearchParams();
  const mode = parseEnumParam(params.get('view'), ['focus','list','frames','portraits'] as const, 'frames');
  const selectedKey = params.get('event');
  const [detailGameId, setDetailGameId] = useGameUrl();
  const { markingId, handleMarkEpisode } = useMarkEpisode();

  const releasesEnabled = isClientFeatureEnabled('releases');
  const gamesEnabled = isClientFeatureEnabled('games') && Boolean(user?.settings?.igdbEnabled);
  const lang = locale === 'ru' ? 'ru' : 'en';
  const intlLocale = locale === 'ru' ? 'ru-RU' : 'en-US';

  const animeQuery = useQuery<Anime[]>({
    queryKey: ['my-week', 'anime'],
    enabled: Boolean(user?.settings?.primaryService),
    queryFn: async () => {
      const res = await fetch('/api/user/anime', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to load anime schedule');
      const data = await res.json();
      return mapLibraryResponseToAnimeList(data);
    },
    staleTime: 60_000,
  });
  const [detailAnime, setDetailAnime, setSnapshot] = useAnimeEntry(animeQuery.data);

  const gamesQuery = useQuery<GameLibraryEntryDto[]>({
    queryKey: ['my-week', 'games'],
    enabled: gamesEnabled,
    queryFn: async () => {
      const res = await fetch('/api/games/library?scope=week', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to load games schedule');
      const data = (await res.json()) as {
        items?: GameLibraryEntryDto[];
        entries?: GameLibraryEntryDto[];
      };
      if (Array.isArray(data.items)) return data.items;
      return Array.isArray(data.entries) ? data.entries : [];
    },
    staleTime: 60_000,
  });

  const releasesQuery = useReleaseWatchlist(lang, releasesEnabled);
  const { openDetail } = useReleasesModule();

  const timeZone = resolveTimeZone(user?.settings?.timezone);
  const todayKey = zonedDateKey(new Date(), timeZone);
  const today = useMemo(() => new Date(todayKey + 'T00:00:00'), [todayKey]);
  const rawDate = params.get('date');
  const validDate = isValidDateKey(rawDate) ? rawDate : null;
  useEffect(() => {
    if (rawDate && !validDate) {
      updateUrl({ date: null, event: null }, false);
    }
  }, [rawDate, validDate]);
  const offset = validDate ? getDayOffsetForIsoDate(validDate, todayKey, timeZone) : -1;
  const dateOutsideWindow = Boolean(validDate && offset === null);
  const selectedDay = offset ?? -1;
  const weekDays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, dayIdx) => {
        const dayKey = addDaysToDateKey(todayKey, dayIdx);
        const [y, m, d] = dayKey.split('-').map(Number);
        const labelDate = new Date(Date.UTC(y, m - 1, d, 12));
        const weekdayShort = new Intl.DateTimeFormat(intlLocale, {
          weekday: 'short',
          timeZone: 'UTC',
        }).format(labelDate);
        const weekdayLong = new Intl.DateTimeFormat(intlLocale, {
          weekday: 'long',
          timeZone: 'UTC',
        }).format(labelDate);
        const fullLabel = new Intl.DateTimeFormat(intlLocale, {
          day: 'numeric',
          month: 'long',
          timeZone: 'UTC',
        }).format(labelDate);
        return { offset: dayIdx, date: labelDate, weekdayShort, weekdayLong, dayNum: d, fullLabel };
      }),
    [todayKey, intlLocale],
  );

  const weekRangeLabel = useMemo(() => {
    const first = weekDays[0].date;
    const last = weekDays[6].date;
    const fmt = new Intl.DateTimeFormat(intlLocale, {
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });
    return `${first.getUTCDate()} – ${fmt.format(last)}`;
  }, [weekDays, intlLocale]);

  const { eventsByDay, continueWatching } = useMemo(() => {
    const buckets: WeekEvent[][] = Array.from({ length: 7 }, () => []);
    const animeList = animeQuery.data ?? [];
    const releaseList = releasesQuery.data ?? [];
    const gameList = gamesQuery.data ?? [];

    for (const anime of animeList) {
      if (anime.watchStatus !== 'watching' && anime.watchStatus !== 'rewatching') {
        continue;
      }
      const dayOffset = getDayOffsetForAnime(anime, todayKey, timeZone);
      if (dayOffset === null) continue;

      const aired = resolveAiredEpisodesCount({
        episodesAired: anime.episodesAired ?? null,
        totalEpisodes: anime.totalEpisodes ?? 0,
        status: anime.status,
      });

      const airedEarlierToday = getAiredEarlierTodayInstant(
        {
          watchStatus: anime.watchStatus,
          nextEpisodeDate: anime.nextEpisodeDate,
          episodesAired: anime.episodesAired ?? null,
          status: anime.status,
        },
        new Date(),
        { timeZone },
      );

      const nextEp = airedEarlierToday
        ? (aired ?? (anime.watchedEpisodes ?? 0) + 1)
        : aired != null
          ? Math.min(anime.totalEpisodes || aired + 1, aired + 1)
          : (anime.watchedEpisodes ?? 0) + 1;
      const effectiveAirDate = airedEarlierToday ?? (anime.nextEpisodeDate ? new Date(anime.nextEpisodeDate) : null);
      const timeLabel = effectiveAirDate
        ? new Intl.DateTimeFormat(intlLocale, { timeZone, hour: '2-digit', minute: '2-digit' }).format(
            effectiveAirDate,
          )
        : null;
      const displayTitle =
        locale === 'ru' && anime.titleRussian ? anime.titleRussian : anime.titleRomaji || anime.titleRussian;

      buckets[dayOffset].push({
        key: `anime:${anime.id}`,
        kind: 'anime',
        dayOffset,
        title: displayTitle,
        originalTitle: anime.titleRomaji || null,
        posterUrl: anime.coverImage || null,
        rating: anime.rating ?? null,
        genre: anime.genres?.[0]?.name ?? null,
        studio: anime.studio?.name || null,
        timeLabel,
        eventLabel: t('episodeOut', { episode: nextEp }),
        watchedEpisodes: anime.watchedEpisodes ?? 0,
        totalEpisodes: anime.totalEpisodes ?? 0,
        airedEpisodes: aired,
        status: anime.status,
        anime,
      });
    }

    for (const rel of releaseList) {
      if (rel.status === 'watched' || rel.status === 'on_hold' || rel.status === 'dropped') continue;
      const dateIso = rel.type === 'show' ? rel.nextEpisodeDate : rel.releaseDate;
      const dayOffset = getDayOffsetForIsoDate(dateIso, todayKey, timeZone);
      if (dayOffset === null) continue;

      const title = locale === 'ru' && rel.titleRu ? rel.titleRu : rel.title;
      const genre = locale === 'ru' && rel.genreRu ? rel.genreRu : rel.genre;

      buckets[dayOffset].push({
        key: `release:${rel.type}:${rel.tmdbId}`,
        kind: rel.type === 'movie' ? 'movie' : 'show',
        dayOffset,
        title,
        originalTitle: rel.title,
        posterUrl: rel.posterPath ? `${TMDB_POSTER_BASE}${rel.posterPath}` : null,
        tmdbId: rel.tmdbId,
        rating: rel.rating ?? null,
        genre: genre ?? null,
        studio: null,
        timeLabel: null,
        eventLabel:
          rel.type === 'show' && rel.nextEpisodeSeason && rel.nextEpisodeNumber
            ? t('seasonEpisode', {
                season: rel.nextEpisodeSeason,
                episode: rel.nextEpisodeNumber,
              })
            : t('digitalRelease'),
        watchedEpisodes: rel.watchedEpisodes ?? 0,
        totalEpisodes: 0,
        airedEpisodes: rel.nextEpisodeNumber && (!rel.watchedSeason || rel.watchedSeason === rel.nextEpisodeSeason)
          ? rel.nextEpisodeNumber - 1 : null,
        release: rel,
      });
    }

    for (const game of gameList) {
      if (!isGameEligibleForWeekRelease(game.status)) continue;
      const dayOffset = getGameWeekDayOffset(game.firstReleaseDate, today);
      if (dayOffset === null) continue;

      const genre = game.genres?.[0] ? localizeGameGenre(game.genres[0], lang) : null;
      const platform =
        game.platformName ||
        game.platforms?.[0]?.name ||
        null;

      buckets[dayOffset].push({
        key: `game:${game.igdbId}`,
        kind: 'game',
        dayOffset,
        title: game.title,
        originalTitle: game.title,
        posterUrl: game.coverUrl ?? null,
        backdropUrl: game.backdropUrl ?? null,
        rating: game.igdbRating ?? null,
        genre,
        studio: platform,
        timeLabel: null,
        eventLabel: platform ? `${t('gameRelease')} · ${platform}` : t('gameRelease'),
        watchedEpisodes: 0,
        totalEpisodes: 0,
        airedEpisodes: null,
        status: game.status,
        game,
      });
    }

    // Множество ключей тайтлов, уже попавших в текущую неделю
    const weekKeys = new Set<string>();
    for (const dayBucket of buckets) {
      for (const ev of dayBucket) {
        weekKeys.add(ev.key);
      }
    }

    // Секция «Продолжить просмотр»:
    // — аниме в статусе watching/rewatching с непросмотренными вышедшими сериями, НЕ входящие в неделю;
    // — фильмы в статусе watching, НЕ входящие в неделю;
    // — сериалы (со 2-го сезона и выше — 1-й сезон не выводим) в статусе watching, НЕ входящие в неделю.
    const queue: WeekEvent[] = [];
    for (const anime of animeList) {
      if (anime.watchStatus !== 'watching' && anime.watchStatus !== 'rewatching') continue;
      if (weekKeys.has(`anime:${anime.id}`)) continue;
      const aired = resolveAiredEpisodesCount({
        episodesAired: anime.episodesAired ?? null,
        totalEpisodes: anime.totalEpisodes ?? 0,
        status: anime.status,
      });
      const watched = anime.watchedEpisodes ?? 0;
      const displayTitle =
        locale === 'ru' && anime.titleRussian ? anime.titleRussian : anime.titleRomaji || anime.titleRussian;
      if (aired != null && aired > watched) {
        queue.push({
          key: `queue:${anime.id}`,
          kind: 'anime',
          dayOffset: 0,
          title: displayTitle,
          originalTitle: anime.titleRomaji || null,
          posterUrl: anime.coverImage || null,
          rating: anime.rating ?? null,
          genre: anime.genres?.[0]?.name ?? null,
          studio: anime.studio?.name || null,
          timeLabel: null,
          eventLabel: t('airedCount', { aired }),
          watchedEpisodes: watched,
          totalEpisodes: anime.totalEpisodes ?? 0,
          airedEpisodes: aired,
          status: anime.status,
          anime,
        });
      }
    }

    for (const rel of releaseList) {
      if (rel.status !== 'watching') continue;
      if (weekKeys.has(`release:${rel.type}:${rel.tmdbId}`)) continue;

      if (rel.type === 'show') {
        const evalResult = evaluateShowContinueWatching({
          status: rel.status,
          watchedProgress: rel.watchedProgress,
          watchedSeason: rel.watchedSeason,
          watchedEpisodes: rel.watchedEpisodes,
          airedEpisodesTotal: rel.airedEpisodesTotal,
          nextEpisodeSeason: rel.nextEpisodeSeason,
          nextEpisodeNumber: rel.nextEpisodeNumber,
        });
        if (!evalResult.include) continue;

        queue.push({
          key: `continue:show:${rel.id}`,
          kind: 'show',
          dayOffset: 0,
          title: locale === 'ru' && rel.titleRu ? rel.titleRu : rel.title,
          originalTitle: rel.title,
          posterUrl: rel.posterPath ? `${TMDB_POSTER_BASE}${rel.posterPath}` : null,
          tmdbId: rel.tmdbId,
          rating: rel.rating,
          genre: (locale === 'ru' && rel.genreRu ? rel.genreRu : rel.genre) ?? null,
          studio: null,
          timeLabel: null,
          eventLabel: evalResult.seasonLabel,
          watchedEpisodes: evalResult.watched,
          totalEpisodes: evalResult.aired ?? 0,
          airedEpisodes: evalResult.aired,
          release: rel,
        });
      } else if (rel.type === 'movie') {
        queue.push({
          key: `continue:movie:${rel.id}`,
          kind: 'movie',
          dayOffset: 0,
          title: locale === 'ru' && rel.titleRu ? rel.titleRu : rel.title,
          originalTitle: rel.title,
          posterUrl: rel.posterPath ? `${TMDB_POSTER_BASE}${rel.posterPath}` : null,
          tmdbId: rel.tmdbId,
          rating: rel.rating,
          genre: (locale === 'ru' && rel.genreRu ? rel.genreRu : rel.genre) ?? null,
          studio: null,
          timeLabel: null,
          eventLabel: locale === 'ru' ? 'Фильм' : 'Movie',
          watchedEpisodes: 0,
          totalEpisodes: 0,
          airedEpisodes: null,
          release: rel,
        });
      }
    }

    for (const game of gameList) {
      if (game.status !== 'playing') continue;
      if (weekKeys.has(`game:${game.igdbId}`)) continue;

      const genre = game.genres?.[0] ? localizeGameGenre(game.genres[0], lang) : null;
      const platform =
        game.platformName ||
        game.platforms?.[0]?.name ||
        null;
      const hoursLabel =
        game.hoursPlayed != null && game.hoursPlayed > 0
          ? `${game.hoursPlayed} ${t('hoursShort')}`
          : t('playingStatus');

      queue.push({
        key: `continue:game:${game.igdbId}`,
        kind: 'game',
        dayOffset: 0,
        title: game.title,
        originalTitle: game.title,
        posterUrl: game.coverUrl ?? null,
        backdropUrl: game.backdropUrl ?? null,
        rating: game.igdbRating ?? null,
        genre,
        studio: platform,
        timeLabel: null,
        eventLabel: hoursLabel,
        watchedEpisodes: 0,
        totalEpisodes: 0,
        airedEpisodes: null,
        status: game.status,
        game,
      });
    }

    return { eventsByDay: buckets, continueWatching: queue };
  }, [animeQuery.data, releasesQuery.data, gamesQuery.data, today, todayKey, timeZone, intlLocale, locale, lang, t]);

  const allWeekEvents = useMemo(() => eventsByDay.flat(), [eventsByDay]);
  const dayEvents = selectedDay === -1 ? allWeekEvents : (eventsByDay[selectedDay] ?? []);
  const totalWeekEvents = allWeekEvents.length;

  const formatEventDayShort = (dayOffset: number) => {
    const info = weekDays[dayOffset];
    if (!info) return '';
    if (dayOffset === 0) return t('today');
    return `${info.weekdayShort} ${info.dayNum}`;
  };

  const activeFeature =
    dayEvents.find((item) => item.key === selectedKey) ?? dayEvents[0] ?? null;

  const handleOpenEvent = (event: WeekEvent) => {
    if (event.anime) {
      setDetailAnime(event.anime);
    } else if (event.game) {
      setDetailGameId(event.game.igdbId);
    } else if (event.release) {
      openDetail(watchlistItemToCatalogItem(event.release));
    }
  };

  const isLoading =
    animeQuery.isLoading &&
    (!releasesEnabled || releasesQuery.isLoading) &&
    (!gamesEnabled || gamesQuery.isLoading);
  const isAllError =
    animeQuery.isError &&
    (!releasesEnabled || releasesQuery.isError) &&
    (!gamesEnabled || gamesQuery.isError);
  const isDegraded =
    !isAllError &&
    (animeQuery.isError ||
      (releasesEnabled && releasesQuery.isError) ||
      (gamesEnabled && gamesQuery.isError));

  return (
    <div className="mx-auto w-[min(1280px,93%)]">
      <PageHeading
        title={t('title')}
        subtitle={weekRangeLabel}
        actions={
          <ViewModeSwitch
            value={mode}
            onChange={(view) => updateUrl({ view: view === 'frames' ? null : view })}
            modes={['focus', 'list', 'frames', 'portraits']}
            labels={{
              focus: t('modes.focus'),
              list: t('modes.list'),
              frames: t('modes.frames'),
              portraits: t('modes.portraits'),
            }}
          />
        }
      />

      {isDegraded ? (
        <StateBlock
          variant="degraded"
          title={t('degraded')}
          actionLabel={t('retry')}
          onAction={() => {
            void animeQuery.refetch();
            if (releasesEnabled) void releasesQuery.refetch();
            if (gamesEnabled) void gamesQuery.refetch();
          }}
        />
      ) : null}

      {dateOutsideWindow ? (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-[var(--iris)]/30 bg-accent/40 px-4 py-3 text-sm"
        >
          <span className="inline-flex items-center gap-2 font-semibold text-foreground">
            <CalendarDays className="h-4 w-4 shrink-0 text-[var(--iris)]" aria-hidden />
            {locale === 'ru'
              ? `Дата ${validDate} вне текущей 7-дневной недели. Показана актуальная неделя.`
              : `Date ${validDate} is outside the current 7-day week. Showing this week.`}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-9 font-bold"
            onClick={() => updateUrl({ ...clearModalParams(), date: null, event: null }, false)}
          >
            {locale === 'ru' ? 'К текущей неделе' : 'Go to this week'}
          </Button>
        </div>
      ) : null}

      {/* 8-кнопочная полоса календаря: Неделя + 7 дней (как в Аниме) */}
      <div className="mb-5 grid grid-cols-4 gap-1.5 lg:grid-cols-8 lg:gap-2" role="group" aria-label={t('title')}>
        <button
          type="button"
          aria-pressed={selectedDay === -1}
          aria-label={`${locale === 'ru' ? 'Неделя' : 'Week'} · ${weekRangeLabel}`}
          onClick={() => {
            updateUrl({ ...clearModalParams(), date: null, event: null }, true);
          }}
          className={cn(
            'flex min-h-[68px] min-w-0 flex-col items-center justify-center gap-1 rounded-[var(--radius-control)] border px-1.5 py-2 text-xs font-bold transition-colors xl:flex-row xl:justify-between xl:px-3.5 sm:text-sm',
            selectedDay === -1
              ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
              : 'border-border bg-card text-muted-foreground hover:border-[var(--iris)]/50 hover:text-foreground',
          )}
        >
          <span className="truncate">{locale === 'ru' ? 'Неделя' : 'Week'}</span>
          <b className="text-lg font-extrabold text-foreground sm:text-xl">{totalWeekEvents}</b>
        </button>

        {weekDays.map((d) => {
          const items = eventsByDay[d.offset] ?? [];
          const active = selectedDay === d.offset;
          return (
            <button
              key={d.offset}
              type="button"
              aria-pressed={active}
              aria-label={`${d.weekdayLong}, ${d.fullLabel}`}
              onClick={() => {
                updateUrl(
                  { ...clearModalParams(), date: addDaysToDateKey(todayKey, d.offset), event: null },
                  true,
                );
              }}
              className={cn(
                'flex min-h-[68px] min-w-0 flex-col items-center justify-center gap-1 rounded-[var(--radius-control)] border px-1 py-2 text-xs font-bold transition-colors xl:flex-row xl:justify-between xl:px-3.5 sm:text-sm',
                active
                  ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
                  : 'border-border bg-card text-muted-foreground hover:border-[var(--iris)]/50 hover:text-foreground',
              )}
            >
              <span className="truncate capitalize">
                {d.offset === 0 ? <><span className="lg:hidden">{d.weekdayShort}</span><span className="hidden lg:inline">{t('today')}</span></> : d.weekdayShort}
              </span>
              <b className="text-lg font-extrabold text-foreground sm:text-xl">{d.dayNum}</b>
              <span className="flex items-center gap-1" aria-hidden="true">
                {items.slice(0, 4).map((ev) => (
                  <i
                    key={ev.key}
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor:
                        ev.kind === 'anime'
                          ? 'var(--iris)'
                          : ev.kind === 'game'
                            ? '#f5b942'
                            : 'var(--mint)',
                    }}
                  />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      {/* Основной контент дня */}
      {isLoading ? (
        <StateBlock variant={mode === 'focus' ? 'loading-hero' : mode === 'list' ? 'loading-rows' : 'loading-deck'} />
      ) : isAllError ? (
        <StateBlock
          variant="error"
          title={t('degraded')}
          actionLabel={t('retry')}
          onAction={() => {
            void animeQuery.refetch();
            if (releasesEnabled) void releasesQuery.refetch();
            if (gamesEnabled) void gamesQuery.refetch();
          }}
        />
      ) : totalWeekEvents === 0 && continueWatching.length === 0 ? (
        <StateBlock
          variant="empty"
          title={t('emptyAll')}
          description={t('emptyAllHint')}
          actionLabel={t('openAnime')}
          onAction={() => router.push('/anime')}
        />
      ) : dayEvents.length === 0 ? (
        <StateBlock
          variant="empty"
          title={t('emptyDay')}
          description={t('emptyDayHint')}
          actionLabel={
            selectedDay !== -1 && totalWeekEvents > 0
              ? locale === 'ru'
                ? 'Вся неделя'
                : 'Full week'
              : t('openAnime')
          }
          onAction={() => {
            if (selectedDay !== -1 && totalWeekEvents > 0) {
              updateUrl({ ...clearModalParams(), date: null, event: null }, true);
            } else {
              router.push('/anime');
            }
          }}
        />
      ) : mode === 'focus' && activeFeature ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.95fr)_minmax(320px,1fr)]">
          <HeroFeatureCard
            event={activeFeature}
            dayLabel={selectedDay === -1 ? formatEventDayShort(activeFeature.dayOffset) : undefined}
            marking={markingId === String(activeFeature.anime?.id)}
            onMarkNext={
              activeFeature.anime
                ? () =>
                    void handleMarkEpisode(
                      activeFeature.anime!,
                      activeFeature.watchedEpisodes + 1,
                      activeFeature.watchedEpisodes,
                    )
                : undefined
            }
            onOpen={() => handleOpenEvent(activeFeature)}
          />

          {/* Правая лента расписания дня / недели .agenda */}
          <section className="flex flex-col justify-start gap-1 rounded-[var(--radius-panel)] border border-border bg-card p-4">
            <div className="mb-2 flex items-center justify-between px-2">
              <h2 className="text-lg font-extrabold capitalize tracking-tight">
                {selectedDay === -1
                  ? locale === 'ru'
                    ? 'Неделя'
                    : 'Week'
                  : selectedDay === 0
                    ? t('today')
                    : weekDays[selectedDay].weekdayLong}
              </h2>
              <span className="text-xs font-semibold text-muted-foreground">
                {selectedDay === -1 ? weekRangeLabel : weekDays[selectedDay].fullLabel}
              </span>
            </div>

            <div className="space-y-1">
              {dayEvents.map((ev, idx) => {
                const isSelected = activeFeature.key === ev.key;
                return (
                  <button
                    key={ev.key}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => updateUrl({ ...clearModalParams(), event: ev.key })}
                    className={cn(
                      'grid min-h-[68px] w-full items-center gap-3 rounded-[var(--radius-control)] px-2.5 py-2 text-left transition-colors',
                      selectedDay === -1
                        ? 'grid-cols-[56px_12px_40px_1fr]'
                        : 'grid-cols-[44px_12px_40px_1fr]',
                      isSelected ? 'bg-accent' : 'hover:bg-muted/70',
                    )}
                  >
                    <time
                      className={cn(
                        'text-xs font-bold capitalize leading-tight',
                        isSelected ? 'text-[var(--iris)]' : 'text-muted-foreground',
                      )}
                    >
                      {selectedDay === -1
                        ? formatEventDayShort(ev.dayOffset)
                        : ev.timeLabel ||
                          (ev.kind === 'anime' ? 'TV' : ev.kind === 'game' ? 'IGDB' : 'TMDB')}
                    </time>
                    <span className="relative flex items-center justify-center">
                      <i
                        className="block h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: isSelected
                            ? 'var(--iris)'
                            : ev.kind === 'anime'
                              ? 'var(--iris)'
                              : ev.kind === 'game'
                                ? '#f5b942'
                                : 'var(--mint)',
                          boxShadow: isSelected ? '0 0 0 4px rgba(170,143,255,0.2)' : undefined,
                        }}
                      />
                      {idx < dayEvents.length - 1 ? (
                        <span
                          aria-hidden="true"
                          className="absolute top-3.5 h-12 w-px bg-border"
                        />
                      ) : null}
                    </span>
                    <div className="h-[52px] w-[40px] overflow-hidden rounded-[var(--radius-label)] bg-muted">
                      <MediaArtwork posterUrl={ev.posterUrl} alt="" kind={ev.kind} />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-extrabold leading-tight text-foreground">
                        {ev.title}
                      </div>
                      <div className="mt-1 truncate text-xs font-medium text-muted-foreground">
                        {ev.eventLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      ) : mode === 'list' ? (
        <div className="rounded-[var(--radius-panel)] border border-border bg-card px-4 sm:px-5">
          {dayEvents.map((ev) => (
            <MediaRow
              key={ev.key}
              title={ev.title}
              subtitle={[
                selectedDay === -1 ? formatEventDayShort(ev.dayOffset) : null,
                ev.timeLabel,
                ev.eventLabel,
              ]
                .filter(Boolean)
                .join(' · ')}
              posterUrl={ev.posterUrl}
              kind={ev.kind}
              onOpen={() => handleOpenEvent(ev)}
              stat={
                ev.kind === 'anime' ? (
                  <div className="space-y-1.5">
                    <div>
                      {t('progressRatio', {
                        watched: ev.watchedEpisodes,
                        total: ev.totalEpisodes || '?',
                      })}
                      {ev.airedEpisodes != null ? ` · ${t('airedCount', { aired: ev.airedEpisodes })}` : ''}
                    </div>
                    <EpisodeProgressMeter
                      watchedEpisodes={ev.watchedEpisodes}
                      totalEpisodes={ev.totalEpisodes}
                      episodesAired={ev.airedEpisodes}
                      status={ev.status}
                    />
                  </div>
                ) : (
                  <span>{ev.genre || ev.eventLabel}</span>
                )
              }
              actions={
                ev.anime ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={markingId === String(ev.anime.id)}
                    onClick={() =>
                      void handleMarkEpisode(
                        ev.anime!,
                        ev.watchedEpisodes + 1,
                        ev.watchedEpisodes,
                      )
                    }
                    className="min-h-11 font-bold"
                  >
                    {t('markNextShort')}
                  </Button>
                ) : (
                  <Button onClick={() => handleOpenEvent(ev)} size="sm" variant="secondary" className="min-h-11 font-bold">
                    {t('details')}
                  </Button>
                )
              }
            />
          ))}
        </div>
      ) : (
        <div
          className={cn(
            'grid gap-2 sm:gap-4',
            mode === 'portraits'
              ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
              : 'grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4',
          )}
        >
          {dayEvents.map((ev) => (
            <MediaCard
              key={ev.key}
              title={ev.title}
              posterUrl={ev.posterUrl}
              backdropUrl={ev.backdropUrl}
              backdropQuery={
                ev.kind === 'game'
                  ? undefined
                  : {
                      tmdbId: ev.tmdbId,
                      malId: ev.anime?.malId ?? null,
                      title: ev.originalTitle || ev.title,
                      altTitle: ev.title,
                      mediaType:
                        ev.kind === 'movie' || ev.anime?.format?.toLowerCase() === 'movie'
                          ? 'movie'
                          : 'tv',
                      isAnime: ev.kind === 'anime',
                    }
              }
              kind={ev.kind}
              mode={mode === 'portraits' ? 'portraits' : 'frames'}
              onOpen={() => handleOpenEvent(ev)}
              stamp={
                <>
                  <Clock3 className="h-3.5 w-3.5" aria-hidden />
                  <span>
                    {selectedDay === -1
                      ? [formatEventDayShort(ev.dayOffset), ev.timeLabel || ev.eventLabel]
                          .filter(Boolean)
                          .join(' · ')
                      : ev.timeLabel || ev.eventLabel}
                  </span>
                </>
              }
              metaLine={
                <>
                  <span>
                    {ev.genre ||
                      (ev.kind === 'anime'
                        ? t('animeLabel')
                        : ev.kind === 'game'
                          ? t('gameLabel')
                          : t('showLabel'))}
                  </span>
                  {ev.rating ? (
                    <span className="inline-flex items-center gap-1 font-extrabold text-amber-400">
                      <Star className="h-3 w-3 fill-current" />
                      {ev.kind === 'game' ? `IGDB ${Math.round(ev.rating)}` : ev.rating.toFixed(1)}
                    </span>
                  ) : null}
                </>
              }
              footer={
                ev.anime ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={markingId === String(ev.anime.id)}
                    onClick={() =>
                      void handleMarkEpisode(
                        ev.anime!,
                        ev.watchedEpisodes + 1,
                        ev.watchedEpisodes,
                      )
                    }
                    className="min-h-11 w-full font-bold"
                  >
                    {t('markNext', { episode: ev.watchedEpisodes + 1 })}
                  </Button>
                ) : (
                  <Button onClick={() => handleOpenEvent(ev)} size="sm" variant="secondary" className="min-h-11 w-full font-bold">
                    {t('details')}
                  </Button>
                )
              }
            >
              {ev.kind === 'anime' ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span>
                      {ev.watchedEpisodes} / {ev.totalEpisodes || '?'}
                    </span>
                    <span className="text-[var(--iris)]">
                      {ev.airedEpisodes != null && ev.airedEpisodes > ev.watchedEpisodes
                        ? t('availableCount', { count: ev.airedEpisodes - ev.watchedEpisodes })
                        : t('caughtUp')}
                    </span>
                  </div>
                  <EpisodeProgressMeter
                    watchedEpisodes={ev.watchedEpisodes}
                    totalEpisodes={ev.totalEpisodes}
                    episodesAired={ev.airedEpisodes}
                    status={ev.status}
                  />
                </div>
              ) : (
                <p className="text-xs font-semibold text-muted-foreground">{ev.eventLabel}</p>
              )}
            </MediaCard>
          ))}
        </div>
      )}

      {/* Секция «Продолжить просмотр» */}
      {continueWatching.length > 0 ? (
        <section className="mt-8">
          <div className="mb-4 flex items-center gap-2.5">
            <h2 className="text-xl font-extrabold tracking-tight">{t('continueWatching')}</h2>
            <span className="rounded-[var(--radius-label)] bg-card px-2 py-0.5 text-xs font-bold text-muted-foreground">
              {continueWatching.length}
            </span>
          </div>

          <div
            className={cn(
              'grid gap-2 sm:gap-4',
              mode === 'portraits'
                ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
                : 'grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4',
            )}
          >
            {continueWatching.map((ev) => {
              const unwatched =
                ev.airedEpisodes != null ? Math.max(0, ev.airedEpisodes - ev.watchedEpisodes) : 0;
              return (
                <MediaCard
                  key={ev.key}
                  title={ev.title}
                  posterUrl={ev.posterUrl}
                  backdropUrl={ev.backdropUrl}
                  backdropQuery={
                    ev.kind === 'game'
                      ? undefined
                      : {
                          tmdbId: ev.tmdbId,
                          malId: ev.anime?.malId ?? null,
                          title: ev.originalTitle || ev.title,
                          altTitle: ev.title,
                          mediaType:
                            ev.kind === 'movie' || ev.anime?.format?.toLowerCase() === 'movie'
                              ? 'movie'
                              : 'tv',
                          isAnime: Boolean(ev.anime),
                        }
                  }
                  kind={ev.kind}
                  mode={mode === 'portraits' ? 'portraits' : 'frames'}
                  onOpen={() => handleOpenEvent(ev)}
                  stamp={
                    ev.rating ? (
                      <>
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                        <span>
                          {ev.kind === 'game' ? `IGDB ${Math.round(ev.rating)}` : ev.rating.toFixed(1)}
                        </span>
                      </>
                    ) : (
                      <span>
                        {ev.kind === 'anime'
                          ? t('animeLabel')
                          : ev.kind === 'game'
                            ? t('gameLabel')
                            : ev.kind === 'movie'
                              ? locale === 'ru'
                                ? 'Фильм'
                                : 'Movie'
                              : t('showLabel')}
                      </span>
                    )
                  }
                  metaLine={
                    <>
                      <span className="truncate">
                        {ev.studio ||
                          ev.genre ||
                          (ev.kind === 'movie'
                            ? locale === 'ru'
                              ? 'Фильм'
                              : 'Movie'
                            : ev.kind === 'game'
                              ? t('gameLabel')
                              : ev.kind === 'show'
                                ? ev.eventLabel
                                : t('animeLabel'))}
                      </span>
                      {ev.kind === 'anime' ? (
                        <span>{t('airedCount', { aired: ev.airedEpisodes ?? 0 })}</span>
                      ) : ev.kind === 'show' || ev.kind === 'game' ? (
                        <span>{ev.eventLabel}</span>
                      ) : (
                        <span>{locale === 'ru' ? 'Смотрю' : 'Watching'}</span>
                      )}
                    </>
                  }
                  footer={
                    ev.anime ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={markingId === String(ev.anime.id)}
                        onClick={() =>
                          void handleMarkEpisode(
                            ev.anime!,
                            ev.watchedEpisodes + 1,
                            ev.watchedEpisodes,
                          )
                        }
                        className="min-h-11 w-full font-bold"
                      >
                        {t('markNext', { episode: ev.watchedEpisodes + 1 })}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11 w-full font-bold"
                        onClick={() => handleOpenEvent(ev)}
                      >
                        {t('details')}
                      </Button>
                    )
                  }
                >
                  {ev.kind === 'anime' || (ev.airedEpisodes != null && ev.airedEpisodes > 0) ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span>
                          {ev.watchedEpisodes} / {ev.totalEpisodes || '?'}
                        </span>
                        <span className="text-[var(--iris)]">
                          {ev.airedEpisodes == null ? '—' : t('availableCount', { count: unwatched })}
                        </span>
                      </div>
                      <EpisodeProgressMeter
                        watchedEpisodes={ev.watchedEpisodes}
                        totalEpisodes={ev.totalEpisodes}
                        episodesAired={ev.airedEpisodes}
                        status={ev.status}
                      />
                    </div>
                  ) : null}
                </MediaCard>
              );
            })}
          </div>
        </section>
      ) : null}

      {detailAnime ? (
        <AnimeDetailModal
          key={detailAnime.userRateId}
          anime={detailAnime}
          open={Boolean(detailAnime)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setDetailAnime(null);
          }}
          onEntryChanged={(entry) => setSnapshot(prev => prev?.userRateId === entry.userRateId ? entry : prev)}
        />
      ) : null}

      {detailGameId != null ? (
        <GameDetailModal
          igdbId={detailGameId}
          open={detailGameId != null}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setDetailGameId(null);
          }}
          onSelectGame={(nextId) => setDetailGameId(nextId)}
          onLibraryChanged={() => {
            void queryClient.invalidateQueries({ queryKey: ['my-week', 'games'] });
          }}
        />
      ) : null}
    </div>
  );
}
