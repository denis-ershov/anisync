'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { clearModalParams, updateUrl } from '@/hooks/use-url-query-sync';
import { isValidDateKey, parseEnumParam } from '@/lib/ui/url-query';
import { CalendarDays, RefreshCw, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { ReleaseContentCard } from '@/components/releases/release-content-card';
import { useReleasesModule } from '@/components/releases/releases-module-context';
import {
  PageHeading,
  StateBlock,
  ViewModeSwitch,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/auth-context';
import {
  useReleaseWatchlist,
  useUpdateReleaseWatchlistItem,
} from '@/lib/releases/hooks';
import {
  buildWeekSchedule,
  formatShortDate,
  watchlistItemToCatalogItem,
} from '@/lib/releases/utils';
import type { ReleaseCatalogItem, ReleaseWatchlistStatus } from '@/lib/releases/types';
import { cn } from '@/lib/utils';

const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export function ReleasesDashboardView() {
  const locale = useLocale();
  const isRu = locale === 'ru';
  const t = useTranslations('Releases');
  const lang = isRu ? 'ru' : 'en';
  const { user } = useAuth();
  const timeZone = user?.settings?.timezone;
  const { openDetail } = useReleasesModule();

  const params = useSearchParams();
  const viewMode = parseEnumParam(params.get('view'), ['frames','portraits','list'] as const, 'frames');
  const urlQuery = params.get('q') ?? '';
  const [query, setQuery] = useState(urlQuery);
  const searchMountedRef = useRef(false);
  useEffect(() => setQuery(urlQuery), [urlQuery]);
  useEffect(() => {
    if (!searchMountedRef.current) {
      searchMountedRef.current = true;
      return;
    }
    if (query === urlQuery) return;
    const timer = window.setTimeout(() => {
      updateUrl({ q: query.trim() ? query : null }, false);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query, urlQuery]);

  const rawDate = params.get('date');
  const validDate = isValidDateKey(rawDate) ? rawDate : null;
  useEffect(() => {
    if (rawDate && !validDate) {
      updateUrl({ date: null }, false);
    }
  }, [rawDate, validDate]);
  const setSelectedDay = (day: string) =>
    updateUrl({ ...clearModalParams(), date: day === 'all' ? null : day }, true);

  const { data: items = [], isLoading, error, refetch, isFetching } = useReleaseWatchlist(lang);
  const updateMutation = useUpdateReleaseWatchlistItem();

  const schedule = useMemo(
    () => buildWeekSchedule(items, new Date(), timeZone),
    [items, timeZone],
  );
  const matchedDay = validDate ? schedule.days.find((day) => day.dateKey === validDate)?.dateKey : undefined;
  const dateOutsideWindow = Boolean(validDate && !matchedDay);
  const selectedDay = matchedDay ?? 'all';
  const errorMessage =
    error instanceof Error ? error.message : error ? t('errors.loadFailed') : null;

  const statusByKey = useMemo(() => {
    const map = new Map<string, ReleaseWatchlistStatus>();
    for (const item of items) {
      map.set(`${item.type}:${item.tmdbId}`, item.status);
    }
    return map;
  }, [items]);

  const handleStatusChange = async (
    catalogItem: ReleaseCatalogItem,
    nextStatus: ReleaseWatchlistStatus,
  ) => {
    const found = items.find(
      (i) => i.tmdbId === catalogItem.tmdbId && i.type === catalogItem.type,
    );
    if (!found) return;
    updateMutation.mutate({ id: found.id, status: nextStatus });
  };

  const filteredDays = useMemo(() => {
    const q = query.trim().toLowerCase();
    return schedule.days
      .filter((day) => selectedDay === 'all' || day.dateKey === selectedDay)
      .map((day) => ({
        ...day,
        items: q
          ? day.items.filter((item) =>
              [item.title, item.titleRu, item.genre, item.genreRu]
                .filter(Boolean)
                .join(' ')
                .toLowerCase()
                .includes(q),
            )
          : day.items,
      }))
      .filter((day) => selectedDay !== 'all' || day.items.length > 0);
  }, [schedule.days, selectedDay, query]);

  const totalWeekItems = useMemo(
    () => schedule.days.reduce((acc, day) => acc + day.items.length, 0),
    [schedule.days],
  );

  return (
    <div className="mx-auto w-[min(1280px,93%)] space-y-3 pb-10 sm:space-y-5">
      <PageHeading
        title={isRu ? 'Расписание релизов' : 'Release schedule'}
        actions={
          <ViewModeSwitch
            value={viewMode}
            modes={['frames', 'portraits', 'list']}
            onChange={(view) => updateUrl({ view: view === 'frames' ? null : view })}
            labels={{
              focus: isRu ? 'В фокусе' : 'Focus',
              list: isRu ? 'Список' : 'List',
              frames: isRu ? 'Кадры' : 'Frames',
              portraits: isRu ? 'Постеры' : 'Posters',
            }}
          />
        }
      />

      {dateOutsideWindow ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-[var(--iris)]/30 bg-accent/40 px-4 py-3 text-sm"
        >
          <span className="inline-flex items-center gap-2 font-semibold text-foreground">
            <CalendarDays className="h-4 w-4 shrink-0 text-[var(--iris)]" aria-hidden />
            {isRu
              ? `Дата ${validDate} вне текущей 7-дневной недели. Показаны все дни недели.`
              : `Date ${validDate} is outside the current 7-day window. Showing all days.`}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-9 font-bold"
            onClick={() => updateUrl({ ...clearModalParams(), date: null }, false)}
          >
            {isRu ? 'К текущей неделе' : 'Go to this week'}
          </Button>
        </div>
      ) : null}

      {/* Тулбар: поиск + обновить */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[200px] flex-1 sm:max-w-[360px]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isRu ? 'Название, жанр…' : 'Title, genre…'
            }
            className="min-h-11 bg-card pl-9"
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          className="min-h-11 gap-1.5 font-bold"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} aria-hidden />
          <span>{isRu ? 'Обновить' : 'Refresh'}</span>
        </Button>
      </div>

      {/* DateRail: 8 кнопок (Все дни + 7 дней недели) */}
      <div className="grid grid-cols-4 gap-1.5 pb-1 lg:grid-cols-8">
        <button
          type="button"
          aria-pressed={selectedDay === 'all'}
          onClick={() => setSelectedDay('all')}
          className={cn(
            'flex min-h-[58px] min-w-0 flex-col items-center justify-center rounded-[var(--radius-panel)] border px-0.5 py-2 text-xs font-bold transition-colors',
            selectedDay === 'all'
              ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
              : 'border-border bg-card text-muted-foreground hover:border-[var(--iris)]/50 hover:text-foreground',
          )}
        >
          <span>{isRu ? 'Все дни' : 'All days'}</span>
          <span className="mt-0.5 text-[11px] opacity-80">{totalWeekItems}</span>
        </button>

        {schedule.days.map((day) => {
          const active = selectedDay === day.dateKey;
          return (
            <button
              key={day.dateKey}
              type="button"
              aria-pressed={active}
              onClick={() => setSelectedDay(day.dateKey)}
              className={cn(
                'flex min-h-[58px] min-w-0 flex-col items-center justify-center rounded-[var(--radius-panel)] border px-0.5 py-2 text-xs font-bold transition-colors',
                active
                  ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
                  : 'border-border bg-card text-muted-foreground hover:border-[var(--iris)]/50 hover:text-foreground',
              )}
            >
              <span className="flex items-center gap-1">
                {day.isToday
                  ? t('dashboard.today')
                  : t(`dashboard.weekdays.${weekdayKeys[day.weekday]}`)}
                {day.items.length > 0 ? (
                  <span className="hidden h-1.5 w-1.5 rounded-full bg-[var(--mint)] sm:block" aria-hidden />
                ) : null}
              </span>
              <span className="mt-0.5 text-[11px] font-medium opacity-80">
                {formatShortDate(day.dateKey, locale)}
              </span>
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <StateBlock variant={viewMode === 'list' ? 'loading-rows' : 'loading-deck'} skeletonCount={8} />
      ) : errorMessage ? (
        <StateBlock variant="error" title={errorMessage} actionLabel={isRu ? 'Повторить' : 'Retry'} onAction={() => void refetch()} />
      ) : filteredDays.every((d) => d.items.length === 0) ? (
        <StateBlock
          variant="empty"
          title={isRu ? 'Нет релизов на выбранные дни' : 'No releases scheduled'}
          description={t('dashboard.emptyToday')}
        />
      ) : (
        <div className="space-y-7">
          {filteredDays.map((day) => (
            <section key={day.dateKey} className="space-y-3.5">
              <div className="flex items-center gap-2.5">
                <h2 className="text-lg font-extrabold tracking-tight">
                  {day.isToday
                    ? t('dashboard.today')
                    : t(`dashboard.weekdays.${weekdayKeys[day.weekday]}`)}{' '}
                  · {formatShortDate(day.dateKey, locale)}
                </h2>
                <span className="rounded-[var(--radius-label)] bg-card px-2 py-0.5 text-xs font-bold text-muted-foreground">
                  {day.items.length}
                </span>
              </div>

              {day.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('dashboard.emptyDay')}</p>
              ) : viewMode === 'list' ? (
                <div className="space-y-2.5">
                  {day.items.map((item) => {
                    const catalogItem = watchlistItemToCatalogItem(item);
                    return (
                      <ReleaseContentCard
                        key={item.id}
                        item={catalogItem}
                        layout="list"
                        watchlistStatus={statusByKey.get(`${item.type}:${item.tmdbId}`) ?? null}
                        onStatusChange={handleStatusChange}
                        onOpen={openDetail}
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
                  {day.items.map((item) => {
                    const catalogItem = watchlistItemToCatalogItem(item);
                    return (
                      <ReleaseContentCard
                        key={item.id}
                        item={catalogItem}
                        layout={viewMode === 'portraits' ? 'portraits' : 'frames'}
                        watchlistStatus={statusByKey.get(`${item.type}:${item.tmdbId}`) ?? null}
                        onStatusChange={handleStatusChange}
                        onOpen={openDetail}
                      />
                    );
                  })}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
