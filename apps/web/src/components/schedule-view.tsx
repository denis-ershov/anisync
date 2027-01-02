'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CalendarDays, Check, CheckCircle2, Clock3, RefreshCw, Search, Star } from 'lucide-react';
import { AnimeDetailModal } from '@/components/anime-detail-modal';
import {
  EpisodeProgressMeter,
  MediaCard,
  MediaRow,
  PageHeading,
  StateBlock,
  SubNav,
  ViewModeSwitch,
  type CatalogViewMode,
} from '@/components/shared';
import { ScheduleFilters } from './schedule-filters';
import { AddAnimeDialog } from '@/components/add-anime-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ToastAction } from '@/components/ui/toast';
import { useToast } from '@/hooks/use-toast';
import { useAnimeEntry, usePublishAnime } from '@/hooks/use-anime-entry';
import { mapLibraryEntryToAnime } from '@/lib/anime-api-mapper';
import { isValidDateKey, parseEnumParam, parseMultiParam } from '@/lib/ui/url-query';
import { clearModalParams, updateUrl, loginUrl } from '@/hooks/use-url-query-sync';
import { resolveAiredEpisodesCount } from '@/lib/anime-episodes';
import type { Anime } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/contexts/auth-context';
import type { IntegrationServiceName, LibraryStatus } from '@/lib/integrations/provider-types';
import {
  belongsToCatchingUp,
  belongsToScheduleDay,
  getAiredEarlierTodayInstant,
  sortScheduleAnimeByAirTime,
} from '@/lib/integrations/schedule-day';
import { sanitizeNextEpisodeDate } from '@/lib/integrations/library-schedule-import';
import { addDaysToDateKey, resolveTimeZone, zonedDateKey } from '@/lib/timezone';

interface AnimeData {
  id: string;
  malId?: number;
  title: string;
  title_en?: string;
  title_jp?: string;
  license_name_ru?: string;
  synonyms?: string[];
  kind?: string;
  rating?: string;
  score: number;
  status: string;
  episodes: number;
  episodes_aired: number;
  duration?: number;
  aired_on?: string;
  released_on?: string;
  season?: string;
  url?: string;
  cover_image: string;
  next_episode_date: string | null;
  is_censored?: boolean;
  genres?: Array<{
    id: string;
    name: string;
    kind?: string;
  }>;
  studios?: Array<{
    id: string;
    name: string;
    image?: string;
  }>;
  description?: string;
  description_html?: string;
  // User specific data
  watched_episodes: number;
  watch_status: string;
  personal_rating: number | null;
  user_rate_id?: string;
  is_favorite?: boolean;
  user_notes?: string;
  source: string;
  sourceService?: IntegrationServiceName;
  serviceLinks?: Array<{
    service: IntegrationServiceName;
    externalAnimeId: string;
    url: string;
  }>;
  out_of_sync?: boolean;
  sync_state?: 'pending' | 'processing' | 'synced' | 'failed' | 'local_only';
}

interface ApiResponse {
  service: string;
  anime: AnimeData[];
  count: number;
  sync?: {
    status: 'idle' | 'queued' | 'running';
    stale: boolean;
  };
}

async function reloadSchedule(
  searchParams: URLSearchParams,
  setters: {
    setAnimeList: (anime: AnimeData[]) => void;
    setSyncStatus: (status: 'idle' | 'queued' | 'running') => void;
    setPrimaryService?: (service: IntegrationServiceName | null) => void;
  }
) {
  const query = new URLSearchParams(searchParams.toString());
  query.delete('search');
  query.delete('entry');
  const response = await fetch(`/api/user/anime?${query.toString()}`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!response.ok) {
    return;
  }
  const data: ApiResponse = await response.json();
  setters.setAnimeList(data.anime || []);
  setters.setSyncStatus(data.sync?.status || 'idle');
  if (setters.setPrimaryService && data.service) {
    setters.setPrimaryService(data.service as IntegrationServiceName);
  }
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function ScheduleView() {
  const locale = useLocale();
  const t = useTranslations('Home');
  const watchStatusLabel = useTranslations('AnimeCard.watchStatus');
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: authLoading } = useAuth();
  const [animeList, setAnimeList] = useState<AnimeData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsIntegration, setNeedsIntegration] = useState(false);
  const [integrationExpired, setIntegrationExpired] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'queued' | 'running'>('idle');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [primaryService, setPrimaryService] = useState<IntegrationServiceName | null>(null);
  const viewMode = parseEnumParam(searchParams.get('view'), ['frames', 'list', 'portraits'] as const, 'frames');
  const todayKey = zonedDateKey(new Date(), resolveTimeZone(user?.settings?.timezone));
  const dates = Array.from({ length: 7 }, (_, i) => addDaysToDateKey(todayKey, i));
  const rawDate = searchParams.get('date');
  const validDate = isValidDateKey(rawDate) ? rawDate : null;
  useEffect(() => {
    if (rawDate && !validDate) {
      updateUrl({ date: null }, false);
    }
  }, [rawDate, validDate]);
  const selectedDate = validDate ? dates.indexOf(validDate) : searchParams.get('section') === 'catchup' ? -2 : -1;
  const dateOutsideWindow = Boolean(validDate && selectedDate === -1);
  const setSelectedDate = (i: number) =>
    updateUrl(
      { ...clearModalParams(), date: dates[i] ?? null, section: i === -2 ? 'catchup' : null },
      true,
    );
  const urlSearch = searchParams.get('search') || '';
  const [localQuery, setLocalQuery] = useState(urlSearch);
  const searchMountedRef = useRef(false);
  useEffect(() => setLocalQuery(urlSearch), [urlSearch]);
  useEffect(() => {
    if (!searchMountedRef.current) {
      searchMountedRef.current = true;
      return;
    }
    if (localQuery === urlSearch) return;
    const timer = window.setTimeout(() => {
      updateUrl({ search: localQuery.trim() ? localQuery : null }, false);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [localQuery, urlSearch]);
  const liveAnimeModels = useMemo(
    () => animeList.map((item) => mapLibraryEntryToAnime(item as unknown as Record<string, unknown>)),
    [animeList],
  );
  const [detailAnime, setDetailAnime, setSnapshot] = useAnimeEntry(liveAnimeModels);
  const publish = usePublishAnime();
  const filters = new URLSearchParams(searchParams.toString());
  for (const key of ['date', 'section', 'entry', 'view', 'search']) filters.delete(key);
  const filterKey = filters.toString();
  const revision = React.useRef(0);

  const [markingId, setMarkingId] = useState<string | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    // Wait for auth to load
    if (authLoading) {
      return;
    }

    // Check auth before redirecting
    if (!user) {
      // Give a small delay to allow auth context to update after redirect
      const timeoutId = setTimeout(async () => {
        // Double-check auth via API before redirecting
        try {
          const authCheck = await fetch('/api/auth/me', { 
            credentials: 'include',
            cache: 'no-store'
          });
          
          if (!authCheck.ok) {
            router.replace(loginUrl('please_login'));
          }
        } catch (error) {
          console.error('[ScheduleView] Auth check error:', error);
          router.replace(loginUrl('please_login'));
        }
      }, 500);
      
      return () => clearTimeout(timeoutId);
    }

    const controller = new AbortController();
    const fetchAnime = async (options?: { force?: boolean; silent?: boolean }) => {
      try {
        if (!options?.silent) {
          setLoading(true);
        }
        setError(null);

        const requestVersion = revision.current;
        const query = new URLSearchParams(filterKey);
        query.delete('search');
        query.delete('entry');
        if (options?.force) {
          query.set('force', '1');
        }
        const response = await fetch(`/api/user/anime?${query.toString()}`, {
          signal: controller.signal,
          credentials: 'include',
          cache: 'no-store'
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));

          // If unauthorized (401), redirect to login
          if (response.status === 401) {
            router.replace(loginUrl('session_expired'));
            return;
          }
          
          // If forbidden (403) - integration token expired, show message but don't redirect
          if (response.status === 403) {
            const errorCode = errorData.code;
            if (errorCode === 'INTEGRATION_TOKEN_EXPIRED') {
              setIntegrationExpired(true);
              setLoading(false);
              return;
            }
            // Other 403 errors
            throw new Error(errorData.message || errorData.error || 'Forbidden');
          }
          
          // 400 - No primary service configured (show integration prompt)
          if (response.status === 400) {
            if (errorData.message?.includes('primary service')) {
              setNeedsIntegration(true);
              setLoading(false);
              return;
            }
            // Other 400 errors - show error message
            throw new Error(errorData.message || errorData.error || 'Bad request');
          }
          
          // 404 might mean user/integration not found
          if (response.status === 404) {
            if (errorData.error === 'User not found') {
              router.replace(loginUrl('session_expired'));
              return;
            }
            if (errorData.error === 'Integration not found') {
              setNeedsIntegration(true);
              setLoading(false);
              return;
            }
            // Other 404 errors
            throw new Error(errorData.message || errorData.error || 'Not found');
          }

          // For any other error status, throw generic error
          throw new Error(errorData.message || errorData.error || `HTTP ${response.status}: Failed to fetch anime list`);
        }

        const data: ApiResponse = await response.json();
        const anime = data.anime || [];
        if (controller.signal.aborted || requestVersion !== revision.current) return;
        setAnimeList(anime);
        setSyncStatus(data.sync?.status || 'idle');
        if (data.service) {
          setPrimaryService(data.service as IntegrationServiceName);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (!controller.signal.aborted) { setLoading(false); setIsRefreshing(false); }
      }
    };

    void fetchAnime();
    return () => controller.abort();
  }, [user, authLoading, router, locale, filterKey]);

  useEffect(() => {
    if (syncStatus !== 'queued' && syncStatus !== 'running') {
      return;
    }

    const controller = new AbortController();
    const intervalId = window.setInterval(async () => {
      try {
        const requestVersion = revision.current;
        const query = new URLSearchParams(filterKey);
        query.delete('search');
        query.delete('entry');
        const response = await fetch(`/api/user/anime?${query.toString()}`, {
          signal: controller.signal,
          credentials: 'include',
          cache: 'no-store',
        });
        if (!response.ok) {
          return;
        }
        const data: ApiResponse = await response.json();
        if (requestVersion !== revision.current) return;
        setAnimeList(data.anime || []);
        setSyncStatus(data.sync?.status || 'idle');
        if (data.service) {
          setPrimaryService(data.service as IntegrationServiceName);
        }
      } catch {
        // best-effort poll
      }
    }, 5000);

    return () => { controller.abort(); window.clearInterval(intervalId); };
  }, [syncStatus, filterKey]);

  const handleForceRefresh = async () => {
    setIsRefreshing(true);
    setSyncStatus('queued');
    try {
      const requestVersion = revision.current;
      const query = new URLSearchParams(filterKey);
      query.delete('search');
      query.delete('entry');
      query.set('force', '1');
      const response = await fetch(`/api/user/anime?${query.toString()}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (response.ok) {
        const data: ApiResponse = await response.json();
        if (requestVersion !== revision.current) return;
        setAnimeList(data.anime || []);
        setSyncStatus(data.sync?.status || 'idle');
        if (data.service) {
          setPrimaryService(data.service as IntegrationServiceName);
        }
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  const getCatchingUpAnime = () => {
    const now = new Date();
    const timeZone = user?.settings?.timezone;
    return sortScheduleAnimeByAirTime(
      animeList.filter((anime) =>
        belongsToCatchingUp(
          {
            watchStatus: anime.watch_status as LibraryStatus,
            nextEpisodeDate: anime.next_episode_date,
            airedOn: anime.aired_on,
            episodesAired: anime.episodes_aired,
            status: anime.status,
          },
          now,
          { timeZone }
        )
      )
    );
  };

  const getWeekSchedule = () => {
    const now = new Date();
    const timeZone = resolveTimeZone(user?.settings?.timezone);
    const todayKey = zonedDateKey(now, timeZone);

    return Array.from({ length: 7 }, (_, index) => {
      const dayKey = addDaysToDateKey(todayKey, index);
      const [y, m, d] = dayKey.split('-').map(Number);
      // Noon UTC avoids DST edge when formatting calendar labels
      const labelDate = new Date(Date.UTC(y, m - 1, d, 12));

      const animesForDay = sortScheduleAnimeByAirTime(
        animeList.filter((anime) =>
          belongsToScheduleDay(
            {
              watchStatus: anime.watch_status as LibraryStatus,
              nextEpisodeDate: anime.next_episode_date,
              airedOn: anime.aired_on,
              episodesAired: anime.episodes_aired,
              status: anime.status,
            },
            index,
            now,
            { timeZone }
          )
        )
      );

      const dayName = new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
        weekday: 'long',
        timeZone: 'UTC',
      }).format(labelDate);

      let displayDay: string;
      if (index === 0) {
        displayDay = t('today');
      } else if (index === 1) {
        displayDay = t('tomorrow');
      } else {
        displayDay = capitalize(dayName);
      }

      const dateLabel = new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      }).format(labelDate);

      return {
        day: displayDay,
        shortDay: new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(labelDate),
        date: dateLabel,
        animes: animesForDay,
      };
    });
  };

  // Show loading state while checking auth or fetching data
  if (authLoading || loading) {
    return (
      <div className="mx-auto w-[min(1280px,93%)] py-6">
        <StateBlock variant={viewMode === 'list' ? 'loading-rows' : 'loading-deck'} />
      </div>
    );
  }

  // Show message if integration token expired
  if (integrationExpired) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="max-w-2xl mx-auto">
          <div className="rounded-lg border-2 border-yellow-500/20 bg-gradient-to-br from-yellow-500/5 to-yellow-500/10 p-8 space-y-6">
            <div className="text-center space-y-4">
              <div className="flex justify-center">
                <div className="rounded-full bg-yellow-500/10 p-4">
                  <svg className="w-16 h-16 text-yellow-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
              </div>
              <h2 className="text-2xl font-bold">{locale === 'ru' ? 'Интеграция истекла' : 'Integration Expired'}</h2>
              <p className="text-lg text-muted-foreground">
                {locale === 'ru' 
                  ? 'Токен доступа к вашему аккаунту истек. Пожалуйста, переподключите интеграцию в настройках.'
                  : 'Your account access token has expired. Please reconnect the integration in settings.'}
              </p>
            </div>

            <div className="flex justify-center pt-4">
              <button
                onClick={() => router.push('/settings/integrations')}
                className="px-6 py-3 bg-yellow-500 text-white rounded-lg hover:bg-yellow-600 font-semibold transition-colors flex items-center gap-2"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                {locale === 'ru' ? 'Переподключить' : 'Reconnect'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Show integration prompt if no service is configured
  if (needsIntegration) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="max-w-2xl mx-auto">
          <div className="rounded-lg border-2 border-primary/20 bg-gradient-to-br from-primary/5 to-primary/10 p-8 space-y-6">
            <div className="text-center space-y-4">
              <div className="flex justify-center">
                <div className="rounded-full bg-primary/10 p-4">
                  <svg className="w-16 h-16 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                </div>
              </div>
              <h2 className="text-2xl font-bold">{t('welcomeTitle')}</h2>
              <p className="text-lg text-muted-foreground">
                {t('welcomeMessage')}
              </p>
            </div>

            <div className="space-y-4">
              <p className="text-center text-sm text-muted-foreground">
                {t('supportedServices')}
              </p>
              <div className="flex justify-center gap-6">
                <div className="flex flex-col items-center gap-2">
                  <div className="w-16 h-16 rounded-lg bg-background border-2 flex items-center justify-center">
                    <span className="font-bold text-lg">Shiki</span>
                  </div>
                  <span className="text-xs text-muted-foreground">Shikimori</span>
                </div>
                <div className="flex flex-col items-center gap-2">
                  <div className="w-16 h-16 rounded-lg bg-background border-2 flex items-center justify-center">
                    <span className="font-bold text-lg">MAL</span>
                  </div>
                  <span className="text-xs text-muted-foreground">MyAnimeList</span>
                </div>
                <div className="flex flex-col items-center gap-2">
                  <div className="w-16 h-16 rounded-lg bg-background border-2 flex items-center justify-center">
                    <span className="font-bold text-lg">AL</span>
                  </div>
                  <span className="text-xs text-muted-foreground">AniList</span>
                </div>
              </div>
            </div>

            <div className="flex justify-center pt-4">
              <button
                onClick={() => router.push('/settings/integrations')}
                className="px-6 py-3 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 font-semibold transition-colors flex items-center gap-2"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                </svg>
                {t('connectService')}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="flex flex-col items-center justify-center h-64 space-y-4">
          <div className="text-destructive text-lg font-semibold">Error loading anime</div>
          <div className="text-muted-foreground">{error}</div>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const weeklySchedule = getWeekSchedule();
  const catchingUpAnime = getCatchingUpAnime();

  const matchesLocalQuery = (anime: AnimeData) => {
    const statuses = searchParams.get('status')?.split(',').filter(Boolean);
    if (statuses?.length && !statuses.includes(anime.watch_status)) return false;
    const q = localQuery.trim().toLowerCase();
    if (!q) return true;
    const haystack = [
      anime.title,
      anime.title_en,
      anime.studios?.map((s) => s.name).join(' '),
      anime.genres?.map((g) => g.name).join(' '),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  };

  const toAnimeModel = (anime: AnimeData): Anime => ({
    id: parseInt(anime.id, 10),
    titleRussian: anime.title,
    titleRomaji: anime.title_en || anime.title,
    coverImage: anime.cover_image,
    genres: anime.genres?.map((g) => ({ id: parseInt(g.id, 10), name: g.name })) || [],
    watchedEpisodes: anime.watched_episodes,
    totalEpisodes: anime.episodes,
    episodesAired: anime.episodes_aired,
    shortDescription: anime.description?.substring(0, 150) || '',
    fullSynopsis: anime.description || '',
    nextEpisodeDate: anime.next_episode_date,
    releaseYear: anime.aired_on ? new Date(anime.aired_on).getFullYear() : new Date().getFullYear(),
    studio: anime.studios?.[0]
      ? { id: parseInt(anime.studios[0].id, 10), name: anime.studios[0].name }
      : { id: 0, name: '' },
    rating: anime.score,
    status: anime.status as Anime['status'],
    watchStatus: anime.watch_status as Anime['watchStatus'],
    personalRating: anime.personal_rating,
    isFavorite: anime.is_favorite,
    userNotes: anime.user_notes ?? '',
    userRateId: anime.user_rate_id,
    sourceService: (anime.sourceService || anime.source) as IntegrationServiceName,
    serviceLinks: anime.serviceLinks,
    outOfSync: anime.out_of_sync,
    syncState: anime.sync_state,
  });

  const applyServerEntryToList = (entry: Anime) => {
    revision.current++;
    const activeStatuses = parseMultiParam(searchParams.get('status'));
    setAnimeList((prev) =>
      prev.flatMap((item) => {
        if (String(item.user_rate_id ?? item.id) !== entry.userRateId) return [item];
        if (activeStatuses.length > 0 && !activeStatuses.includes(entry.watchStatus)) {
          return [];
        }
        return [
          {
            ...item,
            watched_episodes: entry.watchedEpisodes,
            watch_status: entry.watchStatus,
            personal_rating: entry.personalRating ?? null,
            user_notes: entry.userNotes ?? '',
            is_favorite: entry.isFavorite,
            out_of_sync: entry.outOfSync,
            sync_state: entry.syncState,
          },
        ];
      }),
    );
  };

  const handleQuickMarkEpisode = async (anime: AnimeData, nextEp: number) => {
    const prevEp = anime.watched_episodes;
    revision.current++;
    setMarkingId(anime.id);
    setAnimeList((prev) =>
      prev.map((item) => (item.id === anime.id ? { ...item, watched_episodes: nextEp } : item)),
    );
    try {
      const endpoint = anime.user_rate_id
        ? `/api/user/library/${anime.user_rate_id}`
        : `/api/user/anime/${anime.id}/episodes`;
      const res = await fetch(endpoint, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(
          anime.user_rate_id ? { watchedEpisodes: nextEp } : { episodes: nextEp },
        ),
      });
      if (!res.ok) throw new Error('Failed to update episode');

      if (anime.user_rate_id) {
        const { entry } = await res.json();
        if (entry) {
          const mapped = mapLibraryEntryToAnime(entry);
          applyServerEntryToList(mapped);
          publish(anime.user_rate_id, mapped);
        }
      }
      toast({
        title: `${anime.title} · ${nextEp} / ${anime.episodes || '?'}`,
        action: (
          <ToastAction
            altText={locale === 'ru' ? 'Отменить' : 'Undo'}
            onClick={() => {
              revision.current++;
              setAnimeList((prev) =>
                prev.map((item) =>
                  item.id === anime.id ? { ...item, watched_episodes: prevEp } : item,
                ),
              );
              void fetch(endpoint, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify(
                  anime.user_rate_id ? { watchedEpisodes: prevEp } : { episodes: prevEp },
                ),
              })
                .then(async (response) => {
                  if (!response.ok) throw new Error();
                  if (anime.user_rate_id) {
                    const { entry } = await response.json();
                    if (entry) {
                      const mapped = mapLibraryEntryToAnime(entry);
                      applyServerEntryToList(mapped);
                      publish(anime.user_rate_id, mapped);
                    }
                  }
                })
                .catch(() => {
                  setAnimeList((prev) =>
                    prev.map((item) =>
                      item.id === anime.id ? { ...item, watched_episodes: nextEp } : item,
                    ),
                  );
                  toast({
                    variant: 'destructive',
                    title: locale === 'ru' ? 'Не удалось отменить' : 'Undo failed',
                  });
                });
            }}
          >
            {locale === 'ru' ? 'Отменить' : 'Undo'}
          </ToastAction>
        ),
      });
    } catch {
      setAnimeList((prev) =>
        prev.map((item) => (item.id === anime.id ? { ...item, watched_episodes: prevEp } : item)),
      );
      toast({
        variant: 'destructive',
        title: locale === 'ru' ? 'Не удалось сохранить прогресс' : 'Could not save progress',
        action: (
          <ToastAction
            altText={locale === 'ru' ? 'Повторить' : 'Retry'}
            onClick={() => void handleQuickMarkEpisode(anime, nextEp)}
          >
            {locale === 'ru' ? 'Повторить' : 'Retry'}
          </ToastAction>
        ),
      });
    } finally {
      setMarkingId(null);
    }
  };

  const filteredByDay = weeklySchedule.map((entry) => ({
    ...entry,
    animes: entry.animes.filter(matchesLocalQuery),
  }));
  const filteredCatchingUp = catchingUpAnime.filter(matchesLocalQuery);

  const allWeekItems = filteredByDay.flatMap((d) => d.animes);
  const selectedStatuses = parseMultiParam(searchParams.get('status'));
  const outsideSchedule =
    selectedStatuses.length > 0 &&
    selectedStatuses.every((st) => ['completed', 'on_hold', 'dropped'].includes(st));
  const activeItems = outsideSchedule ? animeList.filter(matchesLocalQuery) :
    selectedDate === -2
      ? filteredCatchingUp
      : selectedDate === -1
        ? allWeekItems
        : filteredByDay[selectedDate]?.animes ?? [];

  const activeSectionTitle = outsideSchedule
    ? selectedStatuses.map((st) => watchStatusLabel(st)).join(' · ')
    : selectedDate === -2
      ? t('catchingUp')
      : selectedDate === -1
        ? `${filteredByDay[0]?.date ?? ''} – ${filteredByDay[6]?.date ?? ''}`
        : `${filteredByDay[selectedDate]?.day ?? ''}, ${filteredByDay[selectedDate]?.date ?? ''}`;

  const renderCards = (items: AnimeData[]) => {
    if (items.length === 0) {
      return (
        <StateBlock
          variant="empty"
          title={localQuery.trim() ? (locale === 'ru' ? 'По этому запросу ничего нет' : 'No matching anime') : t('noReleases')}
          actionLabel={selectedDate !== -1 ? (locale === 'ru' ? 'Вся неделя' : 'Full week') : undefined}
          onAction={selectedDate !== -1 ? () => setSelectedDate(-1) : undefined}
        />
      );
    }

    if (viewMode === 'list') {
      return (
        <div className="rounded-[var(--radius-panel)] border border-border bg-card px-4 sm:px-5">
          {items.map((anime) => {
            const aired = resolveAiredEpisodesCount({
              episodesAired: anime.episodes_aired ?? null,
              totalEpisodes: anime.episodes ?? 0,
              status: anime.status,
            });
            const diff = aired != null ? Math.max(0, aired - anime.watched_episodes) : 0;
            const canMark = anime.episodes === 0 || anime.watched_episodes < anime.episodes;
            return (
              <MediaRow
                key={anime.id}
                title={anime.title}
                subtitle={[watchStatusLabel(anime.watch_status), anime.personal_rating ? `★ ${anime.personal_rating}` : '', anime.studios?.[0]?.name, anime.genres?.[0]?.name].filter(Boolean).join(' · ')}
                posterUrl={anime.cover_image}
                kind="anime"
                onOpen={() => setDetailAnime(toAnimeModel(anime))}
                stat={
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {anime.watched_episodes} / {anime.episodes || '?'}
                      </span>
                      {aired != null ? (
                        <span>
                          {locale === 'ru' ? `Вышло ${aired}` : `${aired} aired`}
                        </span>
                      ) : null}
                    </div>
                    <EpisodeProgressMeter
                      watchedEpisodes={anime.watched_episodes}
                      totalEpisodes={anime.episodes}
                      episodesAired={aired}
                      status={anime.status}
                    />
                  </div>
                }
                actions={
                  <Button
                    type="button"
                    size="sm"
                    variant={diff > 0 ? 'default' : 'secondary'}
                    disabled={markingId === anime.id || !canMark}
                    onClick={() =>
                      diff > 0
                        ? void handleQuickMarkEpisode(anime, anime.watched_episodes + 1)
                        : setDetailAnime(toAnimeModel(anime))
                    }
                    className="min-h-11 gap-1.5 font-bold"
                  >
                    {diff > 0 ? <Check className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                    <span>
                      {diff > 0
                        ? locale === 'ru'
                          ? `Отметить ${anime.watched_episodes + 1}-ю`
                          : `Mark ep ${anime.watched_episodes + 1}`
                        : locale === 'ru'
                          ? 'Догнано'
                          : 'Caught up'}
                    </span>
                  </Button>
                }
              />
            );
          })}
        </div>
      );
    }

    return (
      <div
        className={cn(
          'grid gap-2 sm:gap-4',
          viewMode === 'portraits'
            ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
            : 'grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4',
        )}
      >
        {items.map((anime) => {
          const aired = resolveAiredEpisodesCount({
            episodesAired: anime.episodes_aired ?? null,
            totalEpisodes: anime.episodes ?? 0,
            status: anime.status,
          });
          const diff = aired != null ? Math.max(0, aired - anime.watched_episodes) : 0;
          const effectiveNext = sanitizeNextEpisodeDate(anime.next_episode_date, anime.status);
          const tz = resolveTimeZone(user?.settings?.timezone);
          const airedEarlier = effectiveNext
            ? getAiredEarlierTodayInstant(
                {
                  watchStatus: anime.watch_status as LibraryStatus,
                  nextEpisodeDate: effectiveNext,
                  airedOn: anime.aired_on,
                  episodesAired: anime.episodes_aired,
                  status: anime.status,
                },
                new Date(),
                { timeZone: tz }
              )
            : null;
          const stampDate = airedEarlier ?? (effectiveNext ? new Date(effectiveNext) : null);
          const timeLabel = stampDate
            ? new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
                timeZone: tz,
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              }).format(stampDate)
            : null;

          return (
            <MediaCard
              key={anime.id}
              title={anime.title}
              posterUrl={anime.cover_image}
              backdropQuery={{
                malId: anime.malId ?? null,
                title: anime.title_en || anime.title,
                altTitle: anime.title,
                mediaType: anime.kind?.toLowerCase() === 'movie' ? 'movie' : 'tv',
                isAnime: true,
              }}
              kind="anime"
              mode={viewMode === 'portraits' ? 'portraits' : 'frames'}
              onOpen={() => setDetailAnime(toAnimeModel(anime))}
              stamp={
                timeLabel ? (
                  <>
                    <Clock3 className="h-3.5 w-3.5" aria-hidden />
                    <span>{timeLabel}</span>
                  </>
                ) : anime.score > 0 ? (
                  <>
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
                    <span>{anime.score.toFixed(1)}</span>
                  </>
                ) : undefined
              }
              metaLine={
                <>
                  <span className="truncate">
                    {watchStatusLabel(anime.watch_status)}{anime.personal_rating ? ` · ★ ${anime.personal_rating}` : ''} · {anime.studios?.[0]?.name || anime.genres?.[0]?.name || 'TV'}
                  </span>
                  {aired != null ? (
                    <span className="shrink-0">
                      {locale === 'ru' ? `Вышло ${aired}` : `${aired} aired`}
                    </span>
                  ) : null}
                </>
              }
              footer={
                <Button
                  type="button"
                  size="sm"
                  variant={diff > 0 ? 'default' : 'secondary'}
                  disabled={markingId === anime.id}
                  onClick={() =>
                    diff > 0
                      ? void handleQuickMarkEpisode(anime, anime.watched_episodes + 1)
                      : setDetailAnime(toAnimeModel(anime))
                  }
                  className="min-h-11 w-full gap-1.5 font-bold"
                >
                  {diff > 0 ? <Check className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                  <span>
                    {diff > 0
                      ? locale === 'ru'
                        ? `Отметить ${anime.watched_episodes + 1}-ю`
                        : `Mark ep ${anime.watched_episodes + 1}`
                      : locale === 'ru'
                        ? 'Догнано'
                        : 'Caught up'}
                  </span>
                </Button>
              }
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>
                    {anime.watched_episodes} / {anime.episodes || '?'}
                  </span>
                  <span className="text-[var(--iris)]">
                    {diff > 0
                      ? locale === 'ru'
                        ? `Доступно ${diff}`
                        : `${diff} available`
                      : locale === 'ru'
                        ? 'Догнано'
                        : 'Caught up'}
                  </span>
                </div>
                <EpisodeProgressMeter
                  watchedEpisodes={anime.watched_episodes}
                  totalEpisodes={anime.episodes}
                  episodesAired={aired}
                  status={anime.status}
                />
              </div>
            </MediaCard>
          );
        })}
      </div>
    );
  };

  return (
    <div className="mx-auto w-[min(1280px,93%)] pb-8">
      <SubNav
        items={[
          { href: '/anime', label: locale === 'ru' ? 'Расписание' : 'Schedule', active: true },
          { href: '/seasons', label: locale === 'ru' ? 'Сезоны' : 'Seasons', active: false },
        ]}
      />

      <PageHeading
        title={locale === 'ru' ? 'Расписание аниме' : 'Anime Schedule'}
        actions={
          <ViewModeSwitch
            value={viewMode}
            onChange={(view) => updateUrl({ view: view === 'frames' ? null : view })}
            modes={['frames', 'portraits', 'list']}
            labels={{
              focus: locale === 'ru' ? 'В фокусе' : 'Focus',
              frames: locale === 'ru' ? 'Кадры' : 'Frames',
              portraits: locale === 'ru' ? 'Постеры' : 'Posters',
              list: locale === 'ru' ? 'Список' : 'List',
            }}
          />
        }
      />

      {dateOutsideWindow ? (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-[var(--iris)]/30 bg-accent/40 px-4 py-3 text-sm"
        >
          <span className="inline-flex items-center gap-2 font-semibold text-foreground">
            <CalendarDays className="h-4 w-4 shrink-0 text-[var(--iris)]" aria-hidden />
            {locale === 'ru'
              ? `Дата ${validDate} вне текущей 7-дневной недели. Показана актуальная неделя.`
              : `Date ${validDate} is outside the current 7-day window. Showing this week.`}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-9 font-bold"
            onClick={() => updateUrl({ ...clearModalParams(), date: null }, false)}
          >
            {locale === 'ru' ? 'К текущей неделе' : 'Go to this week'}
          </Button>
        </div>
      ) : null}
      {/* Панель инструментов .tools */}
      <div className="compact-tools mb-4 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[200px] flex-1 sm:max-w-[360px]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={localQuery}
            onChange={(e) => setLocalQuery(e.target.value)}
            placeholder={
              locale === 'ru' ? 'Название, студия или жанр…' : 'Title, studio, or genre…'
            }
            className="min-h-11 bg-card pl-9"
          />
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <ScheduleFilters />
          <AddAnimeDialog
            primaryService={primaryService}
            onAdded={() => {
              void reloadSchedule(new URLSearchParams(searchParams.toString()), {
                setAnimeList,
                setSyncStatus,
                setPrimaryService,
              });
            }}
          />
          <Button
            type="button"
            variant="secondary"
            aria-label={t('refreshList')} onClick={handleForceRefresh}
            disabled={isRefreshing || syncStatus === 'running' || syncStatus === 'queued'}
            className="min-h-11 gap-1.5 font-bold"
          >
            <RefreshCw
              className={cn(
                'h-4 w-4',
                (isRefreshing || syncStatus === 'running' || syncStatus === 'queued') && 'animate-spin',
              )}
              aria-hidden
            />
            <span>
              {isRefreshing || syncStatus === 'running' || syncStatus === 'queued'
                ? t('syncRefreshing')
                : t('refreshList')}
            </span>
          </Button>
        </div>
      </div>

      {/* 8-кнопочная полоса DateRail (Неделя + 7 дней) */}
      {!outsideSchedule && <div className="mb-5 grid grid-cols-4 gap-1.5 lg:grid-cols-8 lg:gap-2">
        <button
          type="button"
          aria-pressed={selectedDate === -1}
          onClick={() => setSelectedDate(-1)}
          className={cn(
            'flex min-h-[56px] min-w-0 items-center justify-center gap-2 rounded-[var(--radius-control)] border px-2 text-xs font-bold transition-colors sm:text-sm',
            selectedDate === -1
              ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
              : 'border-border bg-card text-muted-foreground hover:border-[var(--iris)]/50 hover:text-foreground',
          )}
        >
          <span className="truncate">{locale === 'ru' ? 'Неделя' : 'Week'}</span>
          <b className="text-base font-extrabold text-foreground">{allWeekItems.length}</b>
        </button>

        {filteredByDay.map((entry, idx) => {
          const active = selectedDate === idx;
          const shortDay = entry.shortDay;
          const dayNum = entry.date.match(/\d+/)?.[0] ?? '';
          return (
            <button
              key={entry.day}
              type="button"
              aria-pressed={active}
              onClick={() => setSelectedDate(idx)}
              className={cn(
                'flex min-h-[56px] min-w-0 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border px-1.5 text-xs font-bold transition-colors sm:text-sm',
                active
                  ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
                  : 'border-border bg-card text-muted-foreground hover:border-[var(--iris)]/50 hover:text-foreground',
              )}
            >
              <span>{shortDay}</span>
              <b className="text-base font-extrabold text-foreground">{dayNum}</b>
              <i className="min-w-5 rounded-[var(--radius-label)] bg-muted px-1 py-0.5 text-center text-[11px] not-italic">
                {entry.animes.length}
              </i>
            </button>
          );
        })}
      </div>}

      {/* Заголовок выбранного дня + кнопка «Догнать · N» */}
      <div className="compact-tools mb-4 flex flex-wrap items-center gap-2.5">
        <h2 className="text-xl font-extrabold tracking-tight">{activeSectionTitle}</h2>
        <span className="rounded-[var(--radius-label)] bg-card px-2 py-0.5 text-xs font-bold text-muted-foreground">
          {activeItems.length}
        </span>

        {!outsideSchedule && <button
          type="button"
          aria-pressed={selectedDate === -2}
          onClick={() => setSelectedDate(selectedDate === -2 ? -1 : -2)}
          className={cn(
            'ml-auto inline-flex min-h-10 items-center rounded-[var(--radius-control)] px-3 text-xs font-extrabold transition-colors sm:text-sm',
            selectedDate === -2
              ? 'bg-accent text-[var(--iris)]'
              : 'text-[var(--iris)] hover:bg-accent/60',
          )}
        >
          {selectedDate === -2
            ? locale === 'ru'
              ? 'Все выходы'
              : 'All releases'
            : `${locale === 'ru' ? 'Догнать' : 'Catch up'} · ${filteredCatchingUp.length}`}
        </button>}
      </div>

      {renderCards(activeItems)}
      {selectedDate === -1 && animeList.some(a => a.watch_status === 'planned' && matchesLocalQuery(a)) && (
        <section className="mt-7 space-y-3">
          <h2 className="text-xl font-extrabold">{locale === 'ru' ? 'В планах' : 'Planned'}</h2>
          {renderCards(animeList.filter(a => a.watch_status === 'planned' && matchesLocalQuery(a)))}
        </section>
      )}

      {detailAnime ? (
        <AnimeDetailModal
          key={detailAnime.userRateId}
          anime={detailAnime}
          open={Boolean(detailAnime)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setDetailAnime(null);
          }}
          onEntryChanged={(entry) => {
            setSnapshot((prev) => (prev?.userRateId === entry.userRateId ? entry : prev));
            applyServerEntryToList(entry);
          }}
          onRemoved={() => {
            setAnimeList((prev) => prev.filter((item) => Number(item.id) !== detailAnime.id));
            revision.current++;
          }}
        />
      ) : null}
    </div>
  );
}
