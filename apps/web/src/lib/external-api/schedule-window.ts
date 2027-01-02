import { getScheduleReleaseDateKey } from '@/lib/integrations/schedule-day';
import type { LibraryStatus } from '@/lib/integrations/provider-types';
import type { ReleaseContentType, ReleaseWatchlistStatus } from '@/lib/db/schema';
import { addDaysToDateKey, diffDateKeys, isValidTimeZone, resolveTimeZone, zonedDateKey } from '@/lib/timezone';

export type ExternalPeriod = 'day' | 'week' | 'month';

export interface ResolvedDateWindow {
  period: ExternalPeriod | 'custom';
  from: string;
  to: string;
}

export interface ParsedWindowResult {
  timeZone: string;
  window: ResolvedDateWindow | null;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 366;

const ALLOWED_ANIME_STATUSES = new Set<LibraryStatus>([
  'watching',
  'planned',
  'rewatching',
  'completed',
  'on_hold',
  'dropped',
]);

const DEFAULT_ANIME_STATUSES: LibraryStatus[] = ['watching', 'planned'];

const ALLOWED_RELEASE_STATUSES = new Set<ReleaseWatchlistStatus>(['watching', 'plan', 'watched', 'on_hold', 'dropped']);
const DEFAULT_RELEASE_STATUSES: ReleaseWatchlistStatus[] = ['watching', 'plan'];

/** Проверяет, что строка является валидной календарной датой YYYY-MM-DD. */
export function isValidDateKey(value: string): boolean {
  if (!DATE_KEY_REGEX.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Вычисляет границы календарного периода (day, ISO-неделя Пн–Вс, календарный месяц) для опорной даты. */
export function resolvePeriodBounds(period: ExternalPeriod, anchorDateKey: string): ResolvedDateWindow {
  if (period === 'day') {
    return { period, from: anchorDateKey, to: anchorDateKey };
  }

  const [y, m, d] = anchorDateKey.split('-').map(Number);

  if (period === 'week') {
    const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Вс, 1 = Пн .. 6 = Сб
    const mondayOffset = utcDay === 0 ? -6 : 1 - utcDay;
    const from = addDaysToDateKey(anchorDateKey, mondayOffset);
    const to = addDaysToDateKey(from, 6);
    return { period, from, to };
  }

  // period === 'month'
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const ym = `${y}-${String(m).padStart(2, '0')}`;
  return {
    period,
    from: `${ym}-01`,
    to: `${ym}-${String(lastDay).padStart(2, '0')}`,
  };
}

/**
 * Разбирает параметры окна дат и часового пояса из URLSearchParams.
 * Поддерживает:
 * - period=day|week|month (+ опциональная опорная date=YYYY-MM-DD)
 * - from=YYYY-MM-DD&to=YYYY-MM-DD (произвольный диапазон до 366 дней)
 * - date=YYYY-MM-DD без period → трактуется как конкретный день (period=day)
 * - без параметров → window: null (весь список без фильтрации по дате)
 */
export function parseExternalDateWindow(
  params: URLSearchParams,
  defaultTimeZone: string | null | undefined,
  now: Date = new Date()
): ParseResult<ParsedWindowResult> {
  const tzParam = params.get('tz')?.trim();
  if (tzParam && !isValidTimeZone(tzParam)) {
    return { ok: false, error: `Invalid timezone: ${tzParam}` };
  }
  const timeZone = resolveTimeZone(tzParam || defaultTimeZone);

  const periodParam = params.get('period')?.trim().toLowerCase() || null;
  const dateParam = params.get('date')?.trim() || null;
  const fromParam = params.get('from')?.trim() || null;
  const toParam = params.get('to')?.trim() || null;

  if (fromParam || toParam) {
    if (periodParam) {
      return { ok: false, error: 'Cannot combine "period" with "from"/"to" parameters' };
    }
    if (!fromParam || !toParam) {
      return { ok: false, error: 'Both "from" and "to" parameters are required for a custom range' };
    }
    if (!isValidDateKey(fromParam) || !isValidDateKey(toParam)) {
      return { ok: false, error: 'Parameters "from" and "to" must be valid YYYY-MM-DD dates' };
    }
    const span = diffDateKeys(fromParam, toParam);
    if (span < 0) {
      return { ok: false, error: 'Parameter "from" must be on or before "to"' };
    }
    if (span > MAX_RANGE_DAYS) {
      return { ok: false, error: `Date range cannot exceed ${MAX_RANGE_DAYS} days` };
    }
    return {
      ok: true,
      value: {
        timeZone,
        window: { period: 'custom', from: fromParam, to: toParam },
      },
    };
  }

  if (dateParam && !isValidDateKey(dateParam)) {
    return { ok: false, error: 'Parameter "date" must be a valid YYYY-MM-DD date' };
  }

  if (periodParam) {
    if (periodParam !== 'day' && periodParam !== 'week' && periodParam !== 'month') {
      return { ok: false, error: 'Parameter "period" must be one of: day, week, month' };
    }
    const anchor = dateParam ?? zonedDateKey(now, timeZone);
    return {
      ok: true,
      value: {
        timeZone,
        window: resolvePeriodBounds(periodParam, anchor),
      },
    };
  }

  if (dateParam) {
    return {
      ok: true,
      value: {
        timeZone,
        window: resolvePeriodBounds('day', dateParam),
      },
    };
  }

  return { ok: true, value: { timeZone, window: null } };
}

/** Разбирает параметр status для аниме. По умолчанию: watching, planned. */
export function parseAnimeStatuses(raw: string | null): ParseResult<LibraryStatus[]> {
  if (!raw || !raw.trim()) {
    return { ok: true, value: [...DEFAULT_ANIME_STATUSES] };
  }

  const parsed: LibraryStatus[] = [];
  for (const part of raw.split(',')) {
    const token = part.trim().toLowerCase();
    if (!token) continue;
    // Принимаем alias "plan" для единообразия с модулем releases
    const normalized = (token === 'plan' ? 'planned' : token) as LibraryStatus;
    if (!ALLOWED_ANIME_STATUSES.has(normalized)) {
      return {
        ok: false,
        error: `Invalid anime status: ${token}. Allowed: ${Array.from(ALLOWED_ANIME_STATUSES).join(', ')}`,
      };
    }
    if (!parsed.includes(normalized)) {
      parsed.push(normalized);
    }
  }

  return { ok: true, value: parsed.length ? parsed : [...DEFAULT_ANIME_STATUSES] };
}

/** Разбирает параметр status для фильмов/сериалов. По умолчанию: watching, plan. */
export function parseReleaseStatuses(raw: string | null): ParseResult<ReleaseWatchlistStatus[]> {
  if (!raw || !raw.trim()) {
    return { ok: true, value: [...DEFAULT_RELEASE_STATUSES] };
  }

  const parsed: ReleaseWatchlistStatus[] = [];
  for (const part of raw.split(',')) {
    const token = part.trim().toLowerCase();
    if (!token) continue;
    // Принимаем aliases "planned" и "completed" для единообразия с аниме
    const alias =
      token === 'planned' ? 'plan' : token === 'completed' ? 'watched' : token;
    const normalized = alias as ReleaseWatchlistStatus;
    if (!ALLOWED_RELEASE_STATUSES.has(normalized)) {
      return {
        ok: false,
        error: `Invalid release status: ${token}. Allowed: watching, plan, watched, on_hold`,
      };
    }
    if (!parsed.includes(normalized)) {
      parsed.push(normalized);
    }
  }

  return { ok: true, value: parsed.length ? parsed : [...DEFAULT_RELEASE_STATUSES] };
}

/** Разбирает параметр type для фильмов/сериалов (movie | show | all). */
export function parseReleaseType(raw: string | null): ParseResult<ReleaseContentType | 'all'> {
  if (!raw || !raw.trim()) {
    return { ok: true, value: 'all' };
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'all' || normalized === 'movie' || normalized === 'show') {
    return { ok: true, value: normalized };
  }
  return { ok: false, error: 'Parameter "type" must be one of: all, movie, show' };
}

/** Нормализует строковую дату релиза (YYYY-MM-DD или ISO-timestamp) в календарный день YYYY-MM-DD в TZ пользователя. */
export function normalizeReleaseDateKey(
  rawDate: string | null | undefined,
  timeZone: string
): string | null {
  if (!rawDate) {
    return null;
  }
  const trimmed = rawDate.trim();
  if (!trimmed) {
    return null;
  }
  // Date-only строка (например TMDB releaseDate = "2026-11-26") трактуется как локальный календарный день без сдвига TZ
  if (DATE_KEY_REGEX.test(trimmed)) {
    return isValidDateKey(trimmed) ? trimmed : null;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return zonedDateKey(parsed, timeZone);
}

/** Определяет дату выхода (YYYY-MM-DD в TZ) для записи аниме. */
export function getAnimeExternalScheduleDate(
  item: {
    watchStatus: LibraryStatus;
    nextEpisodeDate?: string | null;
    airedOn?: string | null;
    status?: string | null;
  },
  timeZone: string
): string | null {
  return getScheduleReleaseDateKey(
    {
      watchStatus: item.watchStatus,
      nextEpisodeDate: item.nextEpisodeDate,
      airedOn: item.airedOn,
      status: item.status,
    },
    { timeZone }
  );
}

/** Определяет дату выхода (YYYY-MM-DD в TZ) для записи фильма/сериала. */
export function getReleaseExternalScheduleDate(
  item: {
    type: ReleaseContentType;
    nextEpisodeDate?: string | null;
    releaseDate?: string | null;
  },
  timeZone: string
): string | null {
  if (item.type === 'show' && item.nextEpisodeDate) {
    const nextEpKey = normalizeReleaseDateKey(item.nextEpisodeDate, timeZone);
    if (nextEpKey) {
      return nextEpKey;
    }
  }
  return normalizeReleaseDateKey(item.releaseDate, timeZone);
}

/** Проверяет попадание календарной даты YYYY-MM-DD в окно [from, to] включительно. */
export function isDateInWindow(dateKey: string | null, window: ResolvedDateWindow | null): boolean {
  if (!window) {
    return true;
  }
  if (!dateKey) {
    return false;
  }
  return dateKey >= window.from && dateKey <= window.to;
}

/** Сортирует элементы по дате выхода (ближайшие первыми, элементы без даты в конце), затем по названию. */
export function sortByScheduleDate<T extends { scheduleDate: string | null; title: string }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    if (a.scheduleDate && b.scheduleDate) {
      const cmp = a.scheduleDate.localeCompare(b.scheduleDate);
      if (cmp !== 0) return cmp;
    } else if (a.scheduleDate && !b.scheduleDate) {
      return -1;
    } else if (!a.scheduleDate && b.scheduleDate) {
      return 1;
    }
    return a.title.localeCompare(b.title);
  });
}
