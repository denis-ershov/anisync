import { NextRequest, NextResponse } from 'next/server';

import { UserService } from '@/lib/services/user-service';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  const { userId: rawId } = await context.params;
  if (!/^\d+$/.test(rawId)) {
    return new NextResponse('Not found', { status: 404 });
  }

  const avatar = await UserService.getUserAvatar(Number(rawId));
  if (!avatar) {
    return new NextResponse('Not found', { status: 404 });
  }

  return new NextResponse(new Uint8Array(avatar.data), {
    status: 200,
    headers: {
      'Content-Type': avatar.mime,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=86400, immutable',
    },
  });
}
