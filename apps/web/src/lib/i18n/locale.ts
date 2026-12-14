export const SUPPORTED_LOCALES = ['en', 'ru'] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: AppLocale = 'en';
export const LOCALE_COOKIE_NAME = 'anisync_locale';
export const LEGACY_LOCALE_COOKIE_NAME = 'NEXT_LOCALE';
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 1 year

export function normalizeLocale(raw: string | null | undefined): AppLocale | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (lower === 'ru' || lower.startsWith('ru-') || lower.startsWith('ru_')) {
    return 'ru';
  }
  if (lower === 'en' || lower.startsWith('en-') || lower.startsWith('en_')) {
    return 'en';
  }
  return null;
}

/**
 * Разбирает заголовок Accept-Language (с учётом q-весов) и возвращает
 * первую поддерживаемую локаль, либо null.
 */
export function resolveLocaleFromAcceptLanguage(header: string | null | undefined): AppLocale | null {
  if (!header) return null;

  const candidates = header
    .split(',')
    .map((part, index) => {
      const [langPart, ...params] = part.trim().split(';');
      let q = 1;
      for (const param of params) {
        const match = param.trim().match(/^q=([0-9.]+)$/i);
        if (match) {
          const parsed = Number.parseFloat(match[1]);
          if (Number.isFinite(parsed)) {
            q = parsed;
          }
        }
      }
      return { lang: langPart?.trim() ?? '', q, index };
    })
    .filter((entry) => entry.lang.length > 0 && entry.q > 0)
    .sort((a, b) => (b.q !== a.q ? b.q - a.q : a.index - b.index));

  for (const candidate of candidates) {
    const matched = normalizeLocale(candidate.lang);
    if (matched) {
      return matched;
    }
  }

  return null;
}
