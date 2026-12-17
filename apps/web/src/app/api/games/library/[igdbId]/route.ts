import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { requireCurrentUserId } from '@/lib/api/auth';
import { gameLibraryStatuses } from '@/lib/db/schema';
import { isFeatureEnabled } from '@/lib/feature-flags.server';
import { IgdbApiError } from '@/lib/integrations/igdb/client';
import { createLogger } from '@/lib/observability/logger';
import { GameService } from '@/lib/services/game-service';

const log = createLogger('api:games:library:item');

const upsertSchema = z.object({
  status: z.enum(gameLibraryStatuses),
  favorite: z.boolean().optional(),
  platformId: z.number().int().positive().nullable().optional(),
  platformName: z.string().trim().max(100).nullable().optional(),
  personalRating: z.number().int().min(1).max(10).nullable().optional(),
  hoursPlayed: z.number().min(0).max(99999).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  meta: z
    .object({
      slug: z.string().max(200).nullable().optional(),
      title: z.string().trim().min(1).max(300).optional(),
      coverUrl: z.string().url().max(500).nullable().optional(),
      backdropUrl: z.string().url().max(500).nullable().optional(),
      releaseYear: z.number().int().min(1950).max(2100).nullable().optional(),
      firstReleaseDate: z.string().max(32).nullable().optional(),
      genres: z.array(z.string().max(80)).max(20).optional(),
      platforms: z
        .array(z.object({ id: z.number().int(), name: z.string().max(100) }))
        .max(30)
        .optional(),
      igdbRating: z.number().min(0).max(100).nullable().optional(),
    })
    .optional(),
});

export async function PUT(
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

  try {
    const body = await request.json().catch(() => null);
    const parsed = upsertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid game library payload' }, { status: 400 });
    }

    const entry = await GameService.upsertLibraryEntry(userId, Number(rawId), parsed.data);
    return NextResponse.json({ entry });
  } catch (error) {
    if (error instanceof IgdbApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    log.error({ err: error, userId, igdbId: rawId }, 'Failed to save game library entry');
    return NextResponse.json({ error: 'Failed to save game entry' }, { status: 500 });
  }
}

export async function DELETE(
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

  try {
    const deleted = await GameService.deleteLibraryEntry(userId, Number(rawId));
    return NextResponse.json({ deleted, community: (await GameService.communityRatings([Number(rawId)])).get(Number(rawId)) ?? null });
  } catch (error) {
    if (error instanceof IgdbApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    log.error({ err: error, userId, igdbId: rawId }, 'Failed to delete game library entry');
    return NextResponse.json({ error: 'Failed to delete game entry' }, { status: 500 });
  }
}
