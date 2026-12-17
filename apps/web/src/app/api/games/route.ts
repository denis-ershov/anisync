import { NextRequest, NextResponse } from 'next/server';

import { requireCurrentUserId } from '@/lib/api/auth';
import { isFeatureEnabled } from '@/lib/feature-flags.server';
import type { GameCatalogSort } from '@/lib/games/types';
import { IgdbApiError } from '@/lib/integrations/igdb/client';
import { createLogger } from '@/lib/observability/logger';
import { GameService } from '@/lib/services/game-service';
import { parseMultiIntParam } from '@/lib/ui/url-query';

const log = createLogger('api:games');

const ALLOWED_SORTS = new Set<GameCatalogSort>(['trending', 'popular', 'rating', 'newest', 'upcoming']);

export async function GET(request: NextRequest) {
  if (!isFeatureEnabled('games')) {
    return NextResponse.json({ error: 'Games module is disabled' }, { status: 404 });
  }

  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const q = searchParams.get('q')?.trim() || undefined;
  const platforms = parseMultiIntParam(
    searchParams.get('platforms') ?? searchParams.get('platform')
  );
  const genres = parseMultiIntParam(
    searchParams.get('genres') ?? searchParams.get('genre')
  );
  const sortRaw = searchParams.get('sort') as GameCatalogSort | null;
  const pageRaw = Number(searchParams.get('page') || 1);
  const pageSizeRaw = Number(searchParams.get('pageSize') || 24);

  const sort: GameCatalogSort = sortRaw && ALLOWED_SORTS.has(sortRaw) ? sortRaw : 'trending';
  const page = Number.isFinite(pageRaw) ? Math.max(1, Math.min(20, Math.floor(pageRaw))) : 1;
  const pageSize = Number.isFinite(pageSizeRaw)
    ? Math.max(6, Math.min(36, Math.floor(pageSizeRaw)))
    : 24;

  try {
    const includeSpotlight =
      !q && platforms.length === 0 && genres.length === 0 && sort === 'trending' && page === 1;
    const [items, spotlight] = await Promise.all([
      GameService.listCatalog(userId, {
        q,
        platforms,
        genres,
        sort,
        page,
        pageSize,
      }),
      includeSpotlight ? GameService.listSpotlight(userId).catch(() => []) : Promise.resolve(undefined),
    ]);
    return NextResponse.json({
      items,
      ...(spotlight !== undefined ? { spotlight } : {}),
      page,
      pageSize,
      hasMore: page < 20 && items.length >= pageSize,
    });
  } catch (error) {
    if (error instanceof IgdbApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    log.error({ err: error, userId }, 'Failed to fetch games catalog');
    return NextResponse.json({ error: 'Failed to load games catalog' }, { status: 500 });
  }
}
