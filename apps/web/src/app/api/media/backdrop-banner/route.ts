import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';

import { db, torrentWatchlist } from '@/lib/db';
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
  const watchlistIdRaw = sp.get('watchlistId');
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
  let allowCustomPublicUrl = false;

  if (watchlistIdRaw) {
    const watchlistId = Number.parseInt(watchlistIdRaw, 10);
    if (Number.isFinite(watchlistId) && watchlistId > 0) {
      const [row] = await db
        .select({
          id: torrentWatchlist.id,
          type: torrentWatchlist.type,
          tmdbId: torrentWatchlist.tmdbId,
          title: torrentWatchlist.title,
          originalTitle: torrentWatchlist.originalTitle,
          year: torrentWatchlist.year,
          backdropUrl: torrentWatchlist.backdropUrl,
          logoUrl: torrentWatchlist.logoUrl,
        })
        .from(torrentWatchlist)
        .where(eq(torrentWatchlist.id, watchlistId))
        .limit(1);

      if (row) {
        const customBackdrop = row.backdropUrl?.trim() || null;
        const customLogo = row.logoUrl?.trim() || null;
        allowCustomPublicUrl = Boolean(customBackdrop || customLogo);

        if (customBackdrop && customLogo) {
          visuals = {
            backdropUrl: customBackdrop,
            isCleanBackdrop: true,
            logoUrl: customLogo,
            logoLang: 'custom',
          };
        } else {
          const rowType: 'movie' | 'tv' = row.type === 'movie' ? 'movie' : 'tv';
          const rowYear = row.year ? Number.parseInt(String(row.year), 10) : null;
          const autoVisuals =
            row.tmdbId && row.tmdbId > 0
              ? await resolveMediaVisualsByTmdbId(rowType, row.tmdbId)
              : await resolveMediaVisualsByTitle(row.originalTitle || row.title || '', {
                  altTitles: row.title ? [row.title] : [],
                  mediaType: rowType,
                  year: Number.isFinite(rowYear) ? rowYear : null,
                });

          visuals = {
            ...autoVisuals,
            backdropUrl: customBackdrop ?? autoVisuals.backdropUrl,
            isCleanBackdrop: customBackdrop ? true : autoVisuals.isCleanBackdrop,
            logoUrl: customLogo ?? autoVisuals.logoUrl,
            logoLang: customLogo ? 'custom' : autoVisuals.logoLang,
          };
        }
      }
    }
  } else if (tmdbIdRaw) {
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
    const composed = await renderBackdropWithLogo(visuals.backdropUrl, visuals.logoUrl, {
      allowCustomPublicUrl,
    });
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
