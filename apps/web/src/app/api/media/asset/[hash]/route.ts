import { NextRequest, NextResponse } from 'next/server';

import { getOrFetchMediaAssetBuffer } from '@/lib/media/asset-cache';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ hash: string }> },
) {
  const { hash } = await context.params;
  if (!hash || !/^[a-f0-9]{32}$/i.test(hash)) {
    return NextResponse.json({ error: 'Invalid asset hash' }, { status: 400 });
  }

  const result = await getOrFetchMediaAssetBuffer(hash);
  if (!result) {
    return NextResponse.json({ error: 'Asset not found' }, { status: 404 });
  }

  if ('redirectUrl' in result) {
    return NextResponse.redirect(result.redirectUrl, 302);
  }

  return new NextResponse(new Uint8Array(result.buffer), {
    status: 200,
    headers: {
      'Content-Type': result.contentType,
      'Cache-Control': 'public, max-age=2592000, immutable',
    },
  });
}
