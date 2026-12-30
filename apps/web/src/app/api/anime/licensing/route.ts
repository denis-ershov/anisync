import { NextRequest, NextResponse } from 'next/server';

import { resolveAnimeLicensing } from '@/lib/integrations/anime-licensing';

export const dynamic = 'force-dynamic';

function parseOptionalId(raw: string | null): number | null {
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const malId = parseOptionalId(sp.get('malId'));
  const anilistId = parseOptionalId(sp.get('anilistId'));

  if (!malId && !anilistId) {
    return NextResponse.json(
      { licenseNameRu: null, licensors: [], streamingLinks: [], kinopoiskUrl: null },
      { status: 200 },
    );
  }

  const info = await resolveAnimeLicensing({ malId, anilistId });

  return NextResponse.json(info, {
    headers: {
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
}
