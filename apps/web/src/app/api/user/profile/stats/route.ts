import { NextRequest, NextResponse } from 'next/server';
import { requireCurrentUserId } from '@/lib/api/auth';
import { LibraryService } from '@/lib/services/library-service';
import { GameService } from '@/lib/services/game-service';
import { SyncService } from '@/lib/services/sync-service';

export async function GET(request: NextRequest) {
  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
  }

  await SyncService.ensurePrimaryLibraryLoaded(userId);
  const [stats, gameStats] = await Promise.all([
    LibraryService.getProfileStats(userId),
    GameService.getProfileGameStats(userId),
  ]);
  return NextResponse.json({ stats, gameStats });
}
