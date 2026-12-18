import {
  DEFAULT_CATALOG_PAGE_SIZE,
  toCatalogPageSize,
  type CatalogPageSize,
} from '@/lib/ui/catalog-pagination';

export function parseEnumParam<T extends string>(
  raw: string | null | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  if (!raw) return fallback;
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

export function parsePositiveIntParam(
  raw: string | null | undefined,
  fallback: number,
  max = 10_000,
): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

export function parsePageSizeParam(
  raw: string | null | undefined,
  fallback: CatalogPageSize = DEFAULT_CATALOG_PAGE_SIZE,
): CatalogPageSize {
  if (!raw) return fallback;
  return toCatalogPageSize(raw, fallback);
}

export function parseBoolParam(raw: string | null | undefined, fallback = false): boolean {
  if (raw == null) return fallback;
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return fallback;
}

/**
 * Разбирает CSV-параметр вида `a,b,c` в массив уникальных значений.
 * Игнорирует пустые строки и значение `all`.
 */
export function parseMultiParam<T extends string = string>(
  raw: string | null | undefined,
  allowed?: readonly T[],
): T[] {
  if (!raw) return [];
  const allowedSet = allowed ? new Set<string>(allowed) : null;
  const seen = new Set<string>();
  const out: T[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed || trimmed === 'all') continue;
    if (allowedSet && !allowedSet.has(trimmed)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed as T);
  }
  return out;
}

/**
 * Разбирает CSV-параметр целых положительных ID вида `6,167,169`.
 */
export function parseMultiIntParam(raw: string | null | undefined): number[] {
  if (!raw) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!/^\d+$/.test(trimmed)) continue;
    const num = Number.parseInt(trimmed, 10);
    if (!Number.isSafeInteger(num) || num <= 0 || seen.has(num)) continue;
    seen.add(num);
    out.push(num);
  }
  return out;
}

/**
 * Сериализует массив выбранных значений в стабильный CSV для URL (или '' если пусто).
 */
export function serializeMultiParam(values: readonly (string | number)[]): string {
  if (!values.length) return '';
  return Array.from(new Set(values.map((v) => String(v).trim()).filter(Boolean))).join(',');
}

/**
 * Переключает элемент в мульти-фильтре: добавляет, если его нет, или удаляет, если он уже выбран.
 */
export function toggleMultiValue<T>(current: readonly T[], value: T): T[] {
  return current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
}

export type QueryParamValue = string | number | boolean | null | undefined;

/**
 * Формирует URL с обновлёнными query-параметрами, удаляя параметры,
 * значения которых пусты или совпадают с defaults, и сохраняя остальные ключи.
 */
export function buildSyncedQueryString(
  currentSearch: string,
  values: Record<string, QueryParamValue>,
  defaults: Record<string, QueryParamValue> = {},
): string {
  const next = new URLSearchParams(currentSearch);

  for (const [key, rawValue] of Object.entries(values)) {
    const def = defaults[key];
    const normalized =
      typeof rawValue === 'boolean'
        ? rawValue
          ? '1'
          : ''
        : rawValue == null
          ? ''
          : String(rawValue).trim();
    const normalizedDef =
      typeof def === 'boolean'
        ? def
          ? '1'
          : ''
        : def == null
          ? ''
          : String(def).trim();

    if (!normalized || normalized === normalizedDef) {
      next.delete(key);
    } else {
      next.set(key, normalized);
    }
  }

  return next.toString();
}

export function readEntryId(value: string | null) {
  return value && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Проверяет, что строка является реальной календарной датой в формате `YYYY-MM-DD`.
 * Отклоняет несуществующие даты (например, 2026-02-29 или 2026-13-01).
 */
export function isValidDateKey(value: string | null | undefined): value is string {
  if (!value) return false;
  const match = DATE_KEY_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Возвращает разницу в календарных днях `targetDateKey - baseDateKey` (без влияния локального часового пояса и DST).
 */
export function diffDateKeys(targetDateKey: string | null | undefined, baseDateKey: string): number | null {
  if (!isValidDateKey(targetDateKey) || !isValidDateKey(baseDateKey)) return null;
  const [ty, tm, td] = targetDateKey.split('-').map(Number);
  const [by, bm, bd] = baseDateKey.split('-').map(Number);
  const targetMs = Date.UTC(ty, tm - 1, td);
  const baseMs = Date.UTC(by, bm - 1, bd);
  return Math.round((targetMs - baseMs) / 86_400_000);
}

/**
 * Возвращает номер дня (1..31), если `dateKey` — валидная дата внутри `monthKey` (`YYYY-MM`).
 */
export function parseDateDayInMonth(
  dateKey: string | null | undefined,
  monthKey: string,
): number | null {
  if (!isValidDateKey(dateKey) || !dateKey.startsWith(`${monthKey}-`)) return null;
  return Number(dateKey.slice(8, 10));
}

export function internalReturnPath(raw: string | null) {
  if (!raw || !/^\/(?![\\/])/.test(raw)) return '/';
  try {
    const url = new URL(raw, 'https://local.invalid');
    if (url.origin !== 'https://local.invalid' || /^\/+(?:login|register)(?:\/|$)/.test(url.pathname)) return '/';
    const path = url.pathname.replace(/^\/(ru|en)(?=\/|$)/, '') || '/';
    if (path.startsWith('//') || /^\/(login|register)(?:\/|$)/.test(path)) return '/';
    return url.pathname + url.search + url.hash;
  } catch {
    return '/';
  }
}

export function withQuery(path: string, values: Record<string, string | string[] | undefined>) {
  const params = new URLSearchParams();
  for (const [k,v] of Object.entries(values)) {
    if (typeof v === 'string') params.set(k,v);
    else v?.forEach(value => params.append(k,value));
  }
  return params.size ? path + '?' + params : path;
}
