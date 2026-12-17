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
