import type { NextRequest } from 'next/server';

import type { CatalogOptions, CatalogSort } from '@/lib/integrations/tmdb';
import { parseMultiIntParam } from '@/lib/ui/url-query';

export function getLang(request: NextRequest) {
  const lang = request.nextUrl.searchParams.get('lang');
  return lang === 'ru' ? 'ru' : 'en';
}

export function parseCatalogOptions(request: NextRequest): CatalogOptions {
  const searchParams = request.nextUrl.searchParams;
  const page = Number(searchParams.get('page'));
  const pageSize = Number(searchParams.get('pageSize'));
  const genreIds = parseMultiIntParam(
    searchParams.get('genreIds') ?? searchParams.get('genreId')
  );
  const type = searchParams.get('type');
  const sort = searchParams.get('sort');

  return {
    page: Number.isSafeInteger(page) && page > 0 ? page : undefined,
    pageSize: Number.isSafeInteger(pageSize) && pageSize > 0 ? pageSize : undefined,
    genreId: genreIds[0],
    genreIds: genreIds.length > 0 ? genreIds : undefined,
    type: type === 'movie' || type === 'show' || type === 'all' ? type : undefined,
    sort: sort === 'popularity' || sort === 'releaseDate' || sort === 'rating' || sort === 'title' ? (sort as CatalogSort) : undefined,
  };
}
