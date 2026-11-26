import { NextRequest, NextResponse } from 'next/server';
import { authenticateExternalRequest } from '@/lib/api/external-auth';
import { withSloRoute } from '@/lib/api/with-slo';
import {
  parseExternalDateWindow,
  parseReleaseStatuses,
  parseReleaseType,
} from '@/lib/external-api/schedule-window';
import { queryExternalReleases } from '@/lib/external-api/queries';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('api:external:releases');

async function getHandler(request: NextRequest) {
  const authOutcome = await authenticateExternalRequest(request, 'read:releases');
  if (!authOutcome.ok) {
    return authOutcome.response;
  }

  const { auth, headers } = authOutcome;
  const params = request.nextUrl.searchParams;

  const windowResult = parseExternalDateWindow(params, auth.timezone);
  if (!windowResult.ok) {
    return NextResponse.json({ error: windowResult.error }, { status: 400, headers });
  }

  const statusesResult = parseReleaseStatuses(params.get('status'));
  if (!statusesResult.ok) {
    return NextResponse.json({ error: statusesResult.error }, { status: 400, headers });
  }

  const typeResult = parseReleaseType(params.get('type'));
  if (!typeResult.ok) {
    return NextResponse.json({ error: typeResult.error }, { status: 400, headers });
  }

  try {
    const items = await queryExternalReleases({
      userId: auth.userId,
      statuses: statusesResult.value,
      type: typeResult.value,
      timeZone: windowResult.value.timeZone,
      window: windowResult.value.window,
    });

    return NextResponse.json(
      {
        meta: {
          timezone: windowResult.value.timeZone,
          window: windowResult.value.window,
          statuses: statusesResult.value,
          type: typeResult.value,
        },
        count: items.length,
        items,
      },
      { headers }
    );
  } catch (error) {
    log.error({ err: error, userId: auth.userId }, 'Failed to query external releases list');
    return NextResponse.json({ error: 'Internal server error' }, { status: 500, headers });
  }
}

export const GET = withSloRoute('/api/v1/external/releases', getHandler);
