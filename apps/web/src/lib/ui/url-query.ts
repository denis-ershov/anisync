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
