import { NextRequest, NextResponse } from 'next/server';

import { requireCurrentUserId } from '@/lib/api/auth';
import { isFeatureEnabled } from '@/lib/feature-flags.server';
import { parseMonthParam } from '@/lib/games/releases-helpers';
import { IgdbApiError } from '@/lib/integrations/igdb/client';
import { createLogger } from '@/lib/observability/logger';
import { GameService } from '@/lib/services/game-service';

const log = createLogger('api:games:releases');

export async function GET(request: NextRequest) {
  if (!isFeatureEnabled('games')) {
    return NextResponse.json({ error: 'Games module is disabled' }, { status: 404 });
  }

  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const { year, month } = parseMonthParam(searchParams.get('month'));

  try {
    const payload = await GameService.listMonthlyReleases(userId, { year, month });
    return NextResponse.json(payload);
  } catch (error) {
    if (error instanceof IgdbApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    log.error({ err: error, userId, year, month }, 'Failed to load monthly game releases');
    return NextResponse.json({ error: 'Failed to load game releases' }, { status: 500 });
  }
}
