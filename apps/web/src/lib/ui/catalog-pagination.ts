export const CATALOG_PAGE_SIZES = [24, 48, 96] as const;

export type CatalogPageSize = (typeof CATALOG_PAGE_SIZES)[number];

export const DEFAULT_CATALOG_PAGE_SIZE: CatalogPageSize = 24;

const LEGACY_PAGE_SIZE_MAP: Record<number, CatalogPageSize> = {
  25: 24,
  50: 48,
  100: 96,
};

export function isCatalogPageSize(value: number): value is CatalogPageSize {
  return (CATALOG_PAGE_SIZES as readonly number[]).includes(value);
}

export function toCatalogPageSize(
  value: number | string,
  fallback: CatalogPageSize = DEFAULT_CATALOG_PAGE_SIZE,
): CatalogPageSize {
  const parsed = typeof value === 'number' ? value : Number.parseInt(value, 10);
  if (isCatalogPageSize(parsed)) {
    return parsed;
  }
  return LEGACY_PAGE_SIZE_MAP[parsed] ?? fallback;
}
