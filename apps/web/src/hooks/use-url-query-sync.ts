'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { buildSyncedQueryString, type QueryParamValue } from '@/lib/ui/url-query';

/**
 * Синхронизирует состояние фильтров/поиска/пагинации с query-параметрами URL
 * через `router.replace(..., { scroll: false })`, сохраняя чистые URL без дефолтных значений.
 */
export function useSyncUrlQuery(
  values: Record<string, QueryParamValue>,
  defaults: Record<string, QueryParamValue>,
) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastWrittenRef = useRef<string | null>(null);

  const valuesKey = JSON.stringify(values);
  const defaultsKey = JSON.stringify(defaults);
  const currentSearch = searchParams.toString();

  useEffect(() => {
    const nextSearch = buildSyncedQueryString(currentSearch, values, defaults);
    if (nextSearch === currentSearch || nextSearch === lastWrittenRef.current) {
      return;
    }
    lastWrittenRef.current = nextSearch;
    const target = nextSearch ? `${pathname}?${nextSearch}` : pathname;
    router.replace(target, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valuesKey, defaultsKey, pathname, router]);
}
