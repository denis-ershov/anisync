import { NextRequest, NextResponse } from 'next/server';
import { authenticateExternalRequest } from '@/lib/api/external-auth';
import { withSloRoute } from '@/lib/api/with-slo';
import {
  parseAnimeStatuses,
  parseExternalDateWindow,
  parseReleaseStatuses,
  parseReleaseType,
} from '@/lib/external-api/schedule-window';
import { queryExternalAnime, queryExternalReleases } from '@/lib/external-api/queries';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('api:external:watchlist');

async function getHandler(request: NextRequest) {
  const authOutcome = await authenticateExternalRequest(request);
  if (!authOutcome.ok) {
    return authOutcome.response;
  }

  const { auth, headers } = authOutcome;
  const hasAnimeScope = auth.scopes.includes('read:anime');
  const hasReleasesScope = auth.scopes.includes('read:releases');

  if (!hasAnimeScope && !hasReleasesScope) {
    return NextResponse.json(
      { error: 'Forbidden', message: 'API key has no readable watchlist scopes.' },
      { status: 403, headers }
    );
  }

  const params = request.nextUrl.searchParams;
  const windowResult = parseExternalDateWindow(params, auth.timezone);
  if (!windowResult.ok) {
    return NextResponse.json({ error: windowResult.error }, { status: 400, headers });
  }

  const animeStatusesResult = hasAnimeScope
    ? parseAnimeStatuses(params.get('animeStatus') ?? params.get('status'))
    : { ok: true as const, value: [] };
  if (!animeStatusesResult.ok) {
    return NextResponse.json({ error: animeStatusesResult.error }, { status: 400, headers });
  }

  const releaseStatusesResult = hasReleasesScope
    ? parseReleaseStatuses(params.get('releaseStatus') ?? params.get('status'))
    : { ok: true as const, value: [] };
  if (!releaseStatusesResult.ok) {
    return NextResponse.json({ error: releaseStatusesResult.error }, { status: 400, headers });
  }

  const typeResult = parseReleaseType(params.get('type'));
  if (!typeResult.ok) {
    return NextResponse.json({ error: typeResult.error }, { status: 400, headers });
  }

  try {
    const [animeItems, releaseItems] = await Promise.all([
      hasAnimeScope
        ? queryExternalAnime({
            userId: auth.userId,
            statuses: animeStatusesResult.value,
            timeZone: windowResult.value.timeZone,
            window: windowResult.value.window,
          })
        : Promise.resolve(null),
      hasReleasesScope
        ? queryExternalReleases({
            userId: auth.userId,
            statuses: releaseStatusesResult.value,
            type: typeResult.value,
            timeZone: windowResult.value.timeZone,
            window: windowResult.value.window,
          })
        : Promise.resolve(null),
    ]);

    const animeCount = animeItems?.length ?? 0;
    const releasesCount = releaseItems?.length ?? 0;

    return NextResponse.json(
      {
        meta: {
          timezone: windowResult.value.timeZone,
          window: windowResult.value.window,
          scopes: auth.scopes,
        },
        counts: {
          total: animeCount + releasesCount,
          anime: animeCount,
          releases: releasesCount,
        },
        anime: animeItems,
        releases: releaseItems,
      },
      { headers }
    );
  } catch (error) {
    log.error({ err: error, userId: auth.userId }, 'Failed to query external combined watchlist');
    return NextResponse.json({ error: 'Internal server error' }, { status: 500, headers });
  }
}

export const GET = withSloRoute('/api/v1/external/watchlist', getHandler);
