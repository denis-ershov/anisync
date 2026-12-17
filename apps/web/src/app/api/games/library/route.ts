import { NextRequest, NextResponse } from 'next/server';

import { requireCurrentUserId } from '@/lib/api/auth';
import { gameLibraryStatuses, type GameLibraryStatus } from '@/lib/db/schema';
import { isFeatureEnabled } from '@/lib/feature-flags.server';
import { createLogger } from '@/lib/observability/logger';
import { GameService } from '@/lib/services/game-service';

const log = createLogger('api:games:library');
const ALLOWED_STATUSES = new Set<string>(gameLibraryStatuses);

export async function GET(request: NextRequest) {
  if (!isFeatureEnabled('games')) {
    return NextResponse.json({ error: 'Games module is disabled' }, { status: 404 });
  }

  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const statusParam = new URL(request.url).searchParams.get('status') || 'all';
  const status: GameLibraryStatus | 'all' = ALLOWED_STATUSES.has(statusParam)
    ? (statusParam as GameLibraryStatus)
    : 'all';

  try {
    const result = await GameService.listLibrary(userId, { status });
    return NextResponse.json(result);
  } catch (error) {
    log.error({ err: error, userId }, 'Failed to load games library');
    return NextResponse.json({ error: 'Failed to load games library' }, { status: 500 });
  }
}
