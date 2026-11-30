import { NextRequest, NextResponse } from 'next/server';

import { requireCurrentUserId } from '@/lib/api/auth';
import {
  assertTorrentServiceReady,
  torrentServiceErrorResponse,
} from '@/lib/api/torrents-module';
import { refreshAllTorrentMetadata } from '@/lib/services/torrent-facade';
import {
  NoMetadataFieldsSelectedError,
  normalizeRefreshFields,
} from '@/lib/services/torrent-metadata-refresh-service';
import { withSloRoute } from '@/lib/api/with-slo';

async function postHandler(request: NextRequest) {
  const guard = assertTorrentServiceReady();
  if (guard) {
    return guard;
  }

  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
  }

  let fields: import('@/lib/db').TorrentMetadataRefreshField[] | undefined;
  try {
    const text = await request.text();
    if (text) {
      const body = JSON.parse(text);
      if (body && Array.isArray(body.fields)) {
        fields = normalizeRefreshFields(body.fields);
      }
    }
  } catch {
    // Тело запроса опционально
  }

  try {
    const result = await refreshAllTorrentMetadata(userId, fields, { force: true });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof NoMetadataFieldsSelectedError) {
      return NextResponse.json(
        { error: error.message, reason: error.code },
        { status: 400 }
      );
    }
    return torrentServiceErrorResponse(error);
  }
}

export const POST = withSloRoute('/api/torrents/watchlist/refresh', postHandler);
