import { and, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { requireCurrentUserId } from '@/lib/api/auth';
import { assertTorrentServiceReady } from '@/lib/api/torrents-module';
import { db, torrentReleases, torrentWatchlist } from '@/lib/db';
import { ProwlarrClient } from '@/lib/integrations/prowlarr/client';
import { TorrentWatcherService } from '@/lib/services/torrent-watcher-service';
import { normalizeReleaseIdentity } from '@/lib/torrents/watcher/identity';

export async function GET(request: NextRequest, context: { params: Promise<{ imdbId: string }> }) {
  const guard = assertTorrentServiceReady();
  if (guard) return guard;
  const userId = await requireCurrentUserId(request);
  if (!userId) return new NextResponse(null, { status: 401 });
  const { imdbId } = await context.params;
  const id = Number(request.nextUrl.searchParams.get('id'));
  if (!/^tt[0-9]+$/.test(imdbId) || !Number.isSafeInteger(id) || id < 1) return new NextResponse(null, { status: 400 });

  const [record] = await db.select({ itemId: torrentWatchlist.id, hash: torrentReleases.infoHash })
    .from(torrentReleases).innerJoin(torrentWatchlist, eq(torrentWatchlist.imdbId, torrentReleases.imdbId))
    .where(and(eq(torrentReleases.id, id), eq(torrentWatchlist.userId, userId), eq(torrentReleases.imdbId, imdbId))).limit(1);
  if (!record) return new NextResponse(null, { status: 404 });

  // В браузер не передаются адрес индексатора, ключ и внутренние идентификаторы раздачи.
  const client = ProwlarrClient.fromEnv();
  if (!client) return new NextResponse(null, { status: 503 });
  try {
    const candidates = await TorrentWatcherService.listReleaseCandidates(userId, record.itemId);
    const key = normalizeReleaseIdentity(record.hash);
    const match = candidates.find(c => key && c.aliases.includes(key));
    if (match?.indexerId && match.guid) {
      const file = await client.getDownloadArtifact(match.indexerId, match.guid);
      if (file.torrentBytes) {
        return new NextResponse(new Uint8Array(file.torrentBytes), { headers: {
          'Content-Type': 'application/x-bittorrent',
          'Content-Disposition': 'attachment; filename="release-' + id + '.torrent"',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        } });
      }
    }
    return new NextResponse(null, { status: 404 });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}
