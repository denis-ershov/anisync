import { NextRequest, NextResponse } from 'next/server';
import { authenticateExternalRequest } from '@/lib/api/external-auth';
import { withSloRoute } from '@/lib/api/with-slo';
import {
  parseAnimeStatuses,
  parseExternalDateWindow,
} from '@/lib/external-api/schedule-window';
import { queryExternalAnime } from '@/lib/external-api/queries';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('api:external:anime');

async function getHandler(request: NextRequest) {
  const authOutcome = await authenticateExternalRequest(request, 'read:anime');
  if (!authOutcome.ok) {
    return authOutcome.response;
  }

  const { auth, headers } = authOutcome;
  const params = request.nextUrl.searchParams;

  const windowResult = parseExternalDateWindow(params, auth.timezone);
  if (!windowResult.ok) {
    return NextResponse.json({ error: windowResult.error }, { status: 400, headers });
  }

  const statusesResult = parseAnimeStatuses(params.get('status'));
  if (!statusesResult.ok) {
    return NextResponse.json({ error: statusesResult.error }, { status: 400, headers });
  }

  try {
    const items = await queryExternalAnime({
      userId: auth.userId,
      statuses: statusesResult.value,
      timeZone: windowResult.value.timeZone,
      window: windowResult.value.window,
    });

    return NextResponse.json(
      {
        meta: {
          timezone: windowResult.value.timeZone,
          window: windowResult.value.window,
          statuses: statusesResult.value,
        },
        count: items.length,
        items,
      },
      { headers }
    );
  } catch (error) {
    log.error({ err: error, userId: auth.userId }, 'Failed to query external anime list');
    return NextResponse.json({ error: 'Internal server error' }, { status: 500, headers });
  }
}

export const GET = withSloRoute('/api/v1/external/anime', getHandler);
