import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { requireCurrentUserId } from '@/lib/api/auth';
import { checkRateLimit } from '@/lib/api/rate-limit';
import { isFeatureEnabled } from '@/lib/feature-flags.server';
import { IgdbApiError } from '@/lib/integrations/igdb/client';
import { createLogger } from '@/lib/observability/logger';
import { GameService } from '@/lib/services/game-service';

const log = createLogger('api:user:igdb');

const connectSchema = z.object({
  useServerCredentials: z.boolean().optional(),
  clientId: z.string().trim().max(256).optional(),
  clientSecret: z.string().trim().max(256).optional(),
});

export async function GET(request: NextRequest) {
  if (!isFeatureEnabled('games')) {
    return NextResponse.json({ error: 'Games module is disabled' }, { status: 404 });
  }

  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const status = await GameService.getConnectionStatus(userId);
    return NextResponse.json({ igdb: status });
  } catch (error) {
    log.error({ err: error, userId }, 'Failed to fetch IGDB status');
    return NextResponse.json({ error: 'Failed to load IGDB status' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  if (!isFeatureEnabled('games')) {
    return NextResponse.json({ error: 'Games module is disabled' }, { status: 404 });
  }

  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rate = await checkRateLimit(`igdb-connect:${userId}`, 10, 300);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many connection attempts. Please wait a few minutes.' },
      { status: 429 }
    );
  }

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = connectSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid IGDB connection payload' }, { status: 400 });
    }

    const status = await GameService.connect(userId, parsed.data);
    return NextResponse.json({ igdb: status });
  } catch (error) {
    if (error instanceof IgdbApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status >= 400 && error.status < 600 ? error.status : 400 }
      );
    }
    log.error({ err: error, userId }, 'Failed to connect IGDB');
    return NextResponse.json({ error: 'Failed to verify IGDB credentials' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  if (!isFeatureEnabled('games')) {
    return NextResponse.json({ error: 'Games module is disabled' }, { status: 404 });
  }

  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const status = await GameService.disconnect(userId);
    return NextResponse.json({ igdb: status });
  } catch (error) {
    log.error({ err: error, userId }, 'Failed to disconnect IGDB');
    return NextResponse.json({ error: 'Failed to disconnect IGDB' }, { status: 500 });
  }
}
