import { NextRequest, NextResponse } from 'next/server';

import {
  resolveCleanBackdropByTitle,
  resolveCleanBackdropByTmdbId,
} from '@/lib/integrations/tmdb/backdrops';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const typeParam = sp.get('type') === 'movie' ? 'movie' : 'tv';
  const tmdbIdRaw = sp.get('tmdbId');
  const title = sp.get('title')?.trim() ?? '';
  const altTitle = sp.get('altTitle')?.trim() ?? '';
  const isAnime = sp.get('anime') === '1' || sp.get('anime') === 'true';
  const yearRaw = sp.get('year');
  const year = yearRaw ? Number.parseInt(yearRaw, 10) : null;

  let backdropUrl: string | null = null;

  if (tmdbIdRaw) {
    const tmdbId = Number.parseInt(tmdbIdRaw, 10);
    if (Number.isFinite(tmdbId) && tmdbId > 0) {
      backdropUrl = await resolveCleanBackdropByTmdbId(typeParam, tmdbId);
    }
  } else if (title || altTitle) {
    backdropUrl = await resolveCleanBackdropByTitle(title || altTitle, {
      altTitles: altTitle && altTitle !== title ? [altTitle] : [],
      mediaType: typeParam,
      year: Number.isFinite(year) ? year : null,
      isAnime,
    });
  }

  return NextResponse.json(
    { backdropUrl },
    {
      headers: {
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      },
    },
  );
}
