import { NextRequest, NextResponse } from 'next/server';

import { isIndexerDownload, verifyDownloadToken } from '@/lib/integrations/telegram/download-token';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const targetUrl = verifyDownloadToken(token);

  if (!targetUrl) {
    return NextResponse.json({ error: 'Invalid or expired download link' }, { status: 403 });
  }

  if (targetUrl.startsWith('magnet:')) {
    return NextResponse.redirect(targetUrl, 302);
  }

  try {
    if (!isIndexerDownload(targetUrl)) {
      return NextResponse.json({ error: 'Invalid download destination' }, { status: 403 });
    }
    const upstream = await fetch(targetUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });

    const location = upstream.headers.get('location');
    if (location?.startsWith('magnet:?xt=urn:btih:')) return NextResponse.redirect(location, 302);
    if (!upstream.ok || upstream.headers.get('content-type')?.includes('text/html')) {
      return NextResponse.json({ error: 'Download unavailable' }, { status: 502 });
    }

    if (Number(upstream.headers.get('content-length')) > 10 * 1024 * 1024) return new NextResponse(null, { status: 413 });
    const buffer = await upstream.arrayBuffer();
    if (buffer.byteLength > 10 * 1024 * 1024 || new Uint8Array(buffer)[0] !== 0x64) {
      return new NextResponse(null, { status: 502 });
    }

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/x-bittorrent',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'attachment; filename="release.torrent"',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Failed to proxy torrent file' }, { status: 502 });
  }
}
