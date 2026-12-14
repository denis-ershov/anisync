import { NextRequest, NextResponse } from 'next/server';

import { requireCurrentUserId } from '@/lib/api/auth';
import { isReleasesModuleEnabled, releasesModuleDisabledResponse } from '@/lib/api/releases-module';
import { withSloRoute, type SloRouteContext } from '@/lib/api/with-slo';
import { ReleaseWatchlistService } from '@/lib/services/release-watchlist-service';

async function patchHandler(request: NextRequest, context: SloRouteContext) {
  if (!isReleasesModuleEnabled()) {
    return releasesModuleDisabledResponse();
  }

  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
  }

  const { id: idRaw } = await context.params;
  const id = Number(idRaw);
  if (!Number.isSafeInteger(id) || id < 1) {
    return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 });
  }

  try {
    const body = await request.json();
    if (body && typeof body === 'object' && 'watchedProgress' in body) {
      if (body.watchedProgress == null || typeof body.watchedProgress !== 'object' || Array.isArray(body.watchedProgress)) {
        return NextResponse.json({ error: 'Invalid watchedProgress' }, { status: 400 });
      }
      const updated = await ReleaseWatchlistService.updateWatchedProgress(userId, id, {
        watchedProgress: body.watchedProgress as Record<string, number[]>,
        airedEpisodesTotal:
          typeof body.airedEpisodesTotal === 'number' ? body.airedEpisodesTotal : undefined,
        totalSeasons: typeof body.totalSeasons === 'number' ? body.totalSeasons : undefined,
      });
      return updated ? NextResponse.json(updated) : NextResponse.json({ error: 'Item not found' }, { status: 404 });
    }
    if (body && ('watchedEpisodes' in Object(body) || 'watchedSeason' in Object(body))) {
      const { watchedSeason, watchedEpisodes } = body;
      if (body.status !== undefined || !Number.isInteger(watchedSeason) || watchedSeason < 1 || watchedSeason > 999 ||
          !Number.isInteger(watchedEpisodes) || watchedEpisodes < 0 || watchedEpisodes > 99999) {
        return NextResponse.json({ error: 'Invalid progress' }, { status: 400 });
      }
      const updated = await ReleaseWatchlistService.updateProgress(userId, id, watchedSeason, watchedEpisodes);
      return updated ? NextResponse.json(updated) : NextResponse.json({ error: 'Item not found' }, { status: 404 });
    }
    if (!body || (body.status !== 'watching' && body.status !== 'plan' && body.status !== 'watched' && body.status !== 'on_hold' && body.status !== 'dropped')) {
      return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 });
    }

    const updated = await ReleaseWatchlistService.updateStatus(userId, id, body.status);
    if (!updated) {
      return NextResponse.json({ error: 'Item not found' }, { status: 404 });
    }

    return NextResponse.json(updated);
  } catch (error) {
    return NextResponse.json(
      { error: 'Internal server error', message: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

async function deleteHandler(request: NextRequest, context: SloRouteContext) {
  if (!isReleasesModuleEnabled()) {
    return releasesModuleDisabledResponse();
  }

  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
  }

  const { id: idRaw } = await context.params;
  const id = Number(idRaw);
  if (!Number.isSafeInteger(id) || id < 1) {
    return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  }

  try {
    const deleted = await ReleaseWatchlistService.remove(userId, id);
    if (!deleted) {
      return NextResponse.json({ error: 'Item not found' }, { status: 404 });
    }

    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return NextResponse.json(
      { error: 'Internal server error', message: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

export const PATCH = withSloRoute('/api/releases/watchlist/[id]', patchHandler);
export const DELETE = withSloRoute('/api/releases/watchlist/[id]', deleteHandler);
