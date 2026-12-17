import { NextRequest, NextResponse } from 'next/server';

import { requireCurrentUserId } from '@/lib/api/auth';
import { gameLibraryStatuses, type GameLibraryStatus } from '@/lib/db/schema';
import { isFeatureEnabled } from '@/lib/feature-flags.server';
import { IgdbApiError } from '@/lib/integrations/igdb/client';
import { createLogger } from '@/lib/observability/logger';
import { GameService } from '@/lib/services/game-service';
import { parseMultiParam } from '@/lib/ui/url-query';

const log = createLogger('api:games:library');
const ALLOWED_STATUSES = new Set<string>(gameLibraryStatuses);
const ALLOWED_SORTS = new Set(['updated', 'rating', 'personal', 'year']);

export async function GET(request: NextRequest) {
  if (!isFeatureEnabled('games')) {
    return NextResponse.json({ error: 'Games module is disabled' }, { status: 404 });
  }

  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const summaryOnly = searchParams.get('summary') === '1';
  const scope = searchParams.get('scope');

  try {
    if (summaryOnly) {
      const counts = await GameService.getLibraryCounts(userId);
      return NextResponse.json({ counts });
    }

    if (scope === 'week') {
      const items = await GameService.listWeekEntries(userId);
      return NextResponse.json({ items });
    }

    const rawStatuses = parseMultiParam(searchParams.get('status'));
    const favoritesFromStatus = rawStatuses.includes('favorites');
    const favorites = favoritesFromStatus || searchParams.get('favorites') === '1';
    const statuses = rawStatuses.filter((s): s is GameLibraryStatus => ALLOWED_STATUSES.has(s));

    const q = searchParams.get('q')?.trim() || undefined;
    const platforms = parseMultiParam(
      searchParams.get('platforms') ?? searchParams.get('platform')
    );
    const genres = parseMultiParam(searchParams.get('genres') ?? searchParams.get('genre'));
    const sortParam = searchParams.get('sort') || 'updated';
    const sort = (ALLOWED_SORTS.has(sortParam) ? sortParam : 'updated') as
      | 'updated'
      | 'rating'
      | 'personal'
      | 'year';
    const pageRaw = Number(searchParams.get('page') || 1);
    const pageSizeRaw = Number(searchParams.get('pageSize') || 24);
    const page = Number.isFinite(pageRaw) ? Math.max(1, Math.min(1000000, Math.floor(pageRaw))) : 1;
    const pageSize = Number.isFinite(pageSizeRaw)
      ? Math.max(6, Math.min(200, Math.floor(pageSizeRaw)))
      : 24;

    const result = await GameService.listLibrary(userId, {
      statuses,
      favorites,
      q,
      platforms,
      genres,
      sort,
      page,
      pageSize,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof IgdbApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    log.error({ err: error, userId }, 'Failed to load games library');
    return NextResponse.json({ error: 'Failed to load games library' }, { status: 500 });
  }
}
