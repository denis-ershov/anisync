import { NextRequest, NextResponse } from 'next/server';

import { isReleasesModuleEnabled, releasesModuleDisabledResponse } from '@/lib/api/releases-module';
import { getLang } from '@/lib/api/releases-request';
import { withSloRoute, type SloRouteContext } from '@/lib/api/with-slo';
import { getShowSeasonEpisodes } from '@/lib/integrations/tmdb';

async function getHandler(request: NextRequest, context: SloRouteContext) {
  if (!isReleasesModuleEnabled()) {
    return releasesModuleDisabledResponse();
  }

  const { tmdbId: tmdbIdRaw, seasonNumber: seasonNumberRaw } = await context.params;
  const tmdbId = Number(tmdbIdRaw);
  const seasonNumber = Number(seasonNumberRaw);

  if (
    !Number.isInteger(tmdbId) ||
    tmdbId < 1 ||
    !Number.isInteger(seasonNumber) ||
    seasonNumber < 1 ||
    seasonNumber > 999
  ) {
    return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 });
  }

  try {
    const data = await getShowSeasonEpisodes(tmdbId, seasonNumber, getLang(request));
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      {
        error: 'Failed to fetch season episodes',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 502 },
    );
  }
}

export const GET = withSloRoute(
  '/api/releases/content/[tmdbId]/season/[seasonNumber]',
  getHandler,
);
