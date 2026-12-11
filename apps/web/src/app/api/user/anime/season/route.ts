import { NextRequest, NextResponse } from 'next/server';

import { requireCurrentUser } from '@/lib/api/auth';
import { withSloRoute } from '@/lib/api/with-slo';
import { getNextAnimeSeason, parseAnimeSeasonParams } from '@/lib/anime-seasons';
import { AnimeSeasonService } from '@/lib/services/anime-season-service';

export const dynamic = 'force-dynamic';

async function getHandler(request: NextRequest) {
  const user = await requireCurrentUser(request);
  if (!user) {
    return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401 });
  }

  const { season, year } = parseAnimeSeasonParams(
    request.nextUrl.searchParams.get('season'),
    request.nextUrl.searchParams.get('year'),
    getNextAnimeSeason(),
  );
  const force = request.nextUrl.searchParams.get('force') === '1';

  try {
    const data = await AnimeSeasonService.getSeasonCatalog(user.id, {
      season,
      year,
      primaryService: user.settings.primaryService ?? null,
      force,
    });
    return NextResponse.json(data, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: 'Failed to load seasonal anime catalog',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 502 },
    );
  }
}

export const GET = withSloRoute('/api/user/anime/season', getHandler);
