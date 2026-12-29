import { NextRequest, NextResponse } from 'next/server';

import {
  resolveAnimeMediaVisuals,
  resolveMediaVisualsByTitle,
  resolveMediaVisualsByTmdbId,
  type MediaVisualAssets,
} from '@/lib/integrations/tmdb/backdrops';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const typeParam = sp.get('type') === 'movie' ? 'movie' : 'tv';
  const tmdbIdRaw = sp.get('tmdbId');
  const malIdRaw = sp.get('malId');
  const title = sp.get('title')?.trim() ?? '';
  const altTitle = sp.get('altTitle')?.trim() ?? '';
  const isAnime = sp.get('anime') === '1' || sp.get('anime') === 'true';
  const yearRaw = sp.get('year');
  const year = yearRaw ? Number.parseInt(yearRaw, 10) : null;
  const malId = malIdRaw ? Number.parseInt(malIdRaw, 10) : null;

  let visuals: MediaVisualAssets = {
    backdropUrl: null,
    isCleanBackdrop: true,
    logoUrl: null,
    logoLang: null,
  };

  if (tmdbIdRaw) {
    const tmdbId = Number.parseInt(tmdbIdRaw, 10);
    if (Number.isFinite(tmdbId) && tmdbId > 0) {
      visuals = await resolveMediaVisualsByTmdbId(typeParam, tmdbId, { isAnime });
    }
  } else if (isAnime && ((malId && Number.isFinite(malId) && malId > 0) || title || altTitle)) {
    visuals = await resolveAnimeMediaVisuals({
      malId: malId && Number.isFinite(malId) && malId > 0 ? malId : null,
      title: title || altTitle,
      altTitles: altTitle && altTitle !== title ? [altTitle] : [],
      mediaType: typeParam,
      year: Number.isFinite(year) ? year : null,
    });
  } else if (title || altTitle) {
    visuals = await resolveMediaVisualsByTitle(title || altTitle, {
      altTitles: altTitle && altTitle !== title ? [altTitle] : [],
      mediaType: typeParam,
      year: Number.isFinite(year) ? year : null,
      isAnime,
    });
  }

  return NextResponse.json(
    {
      backdropUrl: visuals.backdropUrl,
      logoUrl: visuals.logoUrl,
      isCleanBackdrop: visuals.isCleanBackdrop,
      logoLang: visuals.logoLang,
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      },
    },
  );
}
