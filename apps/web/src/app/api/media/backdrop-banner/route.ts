import { NextRequest, NextResponse } from 'next/server';

import { renderBackdropWithLogo } from '@/lib/integrations/telegram/backdrop-banner';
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

  if (visuals.isCleanBackdrop && visuals.backdropUrl && visuals.logoUrl) {
    const composed = await renderBackdropWithLogo(visuals.backdropUrl, visuals.logoUrl);
    if (composed) {
      return new NextResponse(new Uint8Array(composed), {
        status: 200,
        headers: {
          'Content-Type': 'image/jpeg',
          'Cache-Control': 'public, max-age=604800, s-maxage=604800, stale-while-revalidate=2592000',
        },
      });
    }
  }

  if (visuals.backdropUrl) {
    return NextResponse.redirect(visuals.backdropUrl, 302);
  }

  return NextResponse.json({ error: 'Backdrop not found' }, { status: 404 });
}
