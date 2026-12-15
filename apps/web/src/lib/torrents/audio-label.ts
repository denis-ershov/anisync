const AUDIO_LABELS_RU: Record<string, string> = {
  russian: 'Русская',
  rus: 'Русская',
  ru: 'Русская',
  original: 'Оригинал',
  orig: 'Оригинал',
  english: 'Оригинал (EN)',
  eng: 'Оригинал (EN)',
  en: 'Оригинал (EN)',
  original_sub: 'Оригинал + субтитры',
  'original-with-sub': 'Оригинал + субтитры',
  orig_sub: 'Оригинал + субтитры',
  any: 'Любая',
  '*': 'Любая',
  dub: 'Дубляж',
  mvo: 'Многоголосый (MVO)',
  dvo: 'Двухголосый (DVO)',
  avo: 'Авторский (AVO)',
  vo: 'Одноголосый (VO)',
  sub: 'Субтитры',
  subs: 'Субтитры',
  subtitles: 'Субтитры',
};

const AUDIO_LABELS_EN: Record<string, string> = {
  russian: 'Russian',
  rus: 'Russian',
  ru: 'Russian',
  original: 'Original',
  orig: 'Original',
  english: 'Original (EN)',
  eng: 'Original (EN)',
  en: 'Original (EN)',
  original_sub: 'Original + Subtitles',
  'original-with-sub': 'Original + Subtitles',
  orig_sub: 'Original + Subtitles',
  any: 'Any',
  '*': 'Any',
  dub: 'Dub',
  mvo: 'Multi-voice (MVO)',
  dvo: 'Two-voice (DVO)',
  avo: 'Author (AVO)',
  vo: 'Single-voice (VO)',
  sub: 'Subtitles',
  subs: 'Subtitles',
  subtitles: 'Subtitles',
};

export function formatPreferredAudio(
  value: string | null | undefined,
  locale: string,
): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const dict = locale === 'ru' ? AUDIO_LABELS_RU : AUDIO_LABELS_EN;
  const parts = trimmed
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => dict[part.toLowerCase()] ?? part);

  return parts.length ? parts.join(', ') : null;
}
