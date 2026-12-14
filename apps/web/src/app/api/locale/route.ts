import { NextRequest, NextResponse } from 'next/server';

import {
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
} from '@/lib/i18n/locale';

export async function POST(request: NextRequest) {
  let body: { locale?: string } = {};
  try {
    body = (await request.json()) as { locale?: string };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const locale = normalizeLocale(body.locale);
  if (!locale) {
    return NextResponse.json({ error: 'Unsupported locale' }, { status: 400 });
  }

  const response = NextResponse.json({ locale });
  response.cookies.set(LOCALE_COOKIE_NAME, locale, {
    path: '/',
    maxAge: LOCALE_COOKIE_MAX_AGE,
    sameSite: 'lax',
    httpOnly: false,
  });

  return response;
}
