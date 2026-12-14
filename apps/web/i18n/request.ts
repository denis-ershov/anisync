import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';

import {
  DEFAULT_LOCALE,
  LEGACY_LOCALE_COOKIE_NAME,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
  resolveLocaleFromAcceptLanguage,
} from '../src/lib/i18n/locale';

export default getRequestConfig(async () => {
  const cookieStore = await cookies();
  const headerStore = await headers();

  const locale =
    normalizeLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value) ??
    normalizeLocale(cookieStore.get(LEGACY_LOCALE_COOKIE_NAME)?.value) ??
    resolveLocaleFromAcceptLanguage(headerStore.get('accept-language')) ??
    DEFAULT_LOCALE;

  return {
    locale,
    messages: (await import(`../messages/${locale}.json`)).default,
  };
});
