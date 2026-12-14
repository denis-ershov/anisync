import { NextRequest, NextResponse } from 'next/server';

import {
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
} from '@/lib/i18n/locale';

const LEGACY_LOCALE_PREFIX_RE = /^\/(ru|en)(\/.*)?$/i;

export default function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const match = pathname.match(LEGACY_LOCALE_PREFIX_RE);

  if (match) {
    const matchedLocale = normalizeLocale(match[1]);
    const restPath = match[2] && match[2].length > 0 ? match[2] : '/';
    const targetUrl = request.nextUrl.clone();
    targetUrl.pathname = restPath;

    const response = NextResponse.redirect(targetUrl, 308);
    if (matchedLocale) {
      response.cookies.set(LOCALE_COOKIE_NAME, matchedLocale, {
        path: '/',
        maxAge: LOCALE_COOKIE_MAX_AGE,
        sameSite: 'lax',
        httpOnly: false,
      });
    }
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!api/|_next/|_static/|_vercel/|offline\\.html|sw\\.js|[\\w-]+\\.\\w+).*)',
  ],
};
