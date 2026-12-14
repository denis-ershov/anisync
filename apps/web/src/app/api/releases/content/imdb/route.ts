import { NextRequest, NextResponse } from 'next/server';
import { requireCurrentUserId } from '@/lib/api/auth';
import { isReleasesModuleEnabled, releasesModuleDisabledResponse } from '@/lib/api/releases-module';
import { resolveImdbId } from '@/lib/integrations/tmdb/client';

export async function GET(request: NextRequest) {
  if (!isReleasesModuleEnabled()) return releasesModuleDisabledResponse();
  if (!await requireCurrentUserId(request)) return new NextResponse(null, { status: 401 });
  const params = request.nextUrl.searchParams;
  const type = params.get('type');
  const id = Number(params.get('id'));
  if (!Number.isSafeInteger(id) || id < 1 || (type !== 'movie' && type !== 'show')) {
    return new NextResponse(null, { status: 400 });
  }
  const imdb = await resolveImdbId(id, type).catch(() => null);
  const target = new URL('https://www.imdb.com/find/');
  if (imdb && /^tt[0-9]+$/.test(imdb)) target.pathname = '/title/' + imdb + '/';
  else target.searchParams.set('q', (params.get('title') ?? '').slice(0, 180));
  return NextResponse.redirect(target);
}
