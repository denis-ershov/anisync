import { NextRequest, NextResponse } from 'next/server';

import { requireCurrentUserId } from '@/lib/api/auth';
import { isFeatureEnabled } from '@/lib/feature-flags.server';
import { IgdbApiError } from '@/lib/integrations/igdb/client';
import { createLogger } from '@/lib/observability/logger';
import { GameService } from '@/lib/services/game-service';

const log = createLogger('api:games:detail');

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ igdbId: string }> }
) {
  if (!isFeatureEnabled('games')) {
    return NextResponse.json({ error: 'Games module is disabled' }, { status: 404 });
  }

  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { igdbId: rawId } = await context.params;
  if (!/^\d+$/.test(rawId)) {
    return NextResponse.json({ error: 'Invalid IGDB game id' }, { status: 400 });
  }

  const igdbId = Number(rawId);
  const localeParam = new URL(request.url).searchParams.get('locale');
  const locale: 'ru' | 'en' = localeParam === 'en' ? 'en' : 'ru';

  try {
    const game = await GameService.getGameDetail(userId, igdbId, locale);
    if (!game) {
      return NextResponse.json({ error: 'Game not found' }, { status: 404 });
    }
    return NextResponse.json({ game });
  } catch (error) {
    if (error instanceof IgdbApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    log.error({ err: error, userId, igdbId }, 'Failed to load game details');
    return NextResponse.json({ error: 'Failed to load game details' }, { status: 500 });
  }
}
