import { NextRequest, NextResponse } from 'next/server';

import { verifyDownloadToken } from '@/lib/integrations/telegram/download-token';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const targetUrl = verifyDownloadToken(decodeURIComponent(token));

  if (!targetUrl) {
    return NextResponse.json({ error: 'Invalid or expired download link' }, { status: 403 });
  }

  if (targetUrl.startsWith('magnet:')) {
    return NextResponse.redirect(targetUrl, 302);
  }

  try {
    const upstream = await fetch(targetUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    });

    if (!upstream.ok) {
      return NextResponse.json(
        { error: `Upstream returned ${upstream.status}` },
        { status: 502 },
      );
    }

    const contentType =
      upstream.headers.get('content-type') || 'application/x-bittorrent';
    const disposition =
      upstream.headers.get('content-disposition') || 'attachment; filename="release.torrent"';
    const buffer = await upstream.arrayBuffer();

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': disposition,
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Failed to proxy torrent file' }, { status: 502 });
  }
}
