import { buildTelegramBackdropBannerUrl } from './backdrop-banner';
import { resolveMediaVisualsByTitle } from '@/lib/integrations/tmdb/backdrops';
import {
  getSampleScenario,
  sampleScenarioMessage,
  type FormatTorrentRichMessageInput,
  type TelegramProgressScale,
  type TelegramRichStyle,
  type TelegramSampleScenarioId,
} from './layout';
import { buildTorrentRichMessagePayload, formatStyledTorrentFallbackHtml } from './rich-message';
import { footer } from './types';

export type TelegramDelivery = {
  payload: ReturnType<typeof buildTorrentRichMessagePayload>;
  fallbackText: string;
  fallbackPhotoUrl?: string | null;
};

/**
 * Подготавливает нативное сообщение Telegram (чистый Bot API 10.5 Rich Message JSON + HTML fallback).
 * Никакой генерации JPEG или multipart-вложений — только оригинальный backdrop/постер.
 */
export async function prepareMessage(
  input: FormatTorrentRichMessageInput,
): Promise<TelegramDelivery> {
  const payload = buildTorrentRichMessagePayload(input);
  const photoBlock = payload.rich_message.blocks.find((block) => block.type === 'photo');
  const fallbackPhotoUrl = photoBlock?.type === 'photo' ? photoBlock.photo.media : null;
  const fallbackText = formatStyledTorrentFallbackHtml(input);
  return { payload, fallbackText, fallbackPhotoUrl };
}

export type SampleOptions = {
  scenario: TelegramSampleScenarioId;
  style: TelegramRichStyle;
  progressScale: TelegramProgressScale;
  showMedia: boolean;
  showDescription: boolean;
};

export async function buildSample(
  options: SampleOptions,
  base: string,
  backdrop: string | null,
  forRealDelivery = false,
): Promise<TelegramDelivery> {
  const sample = sampleScenarioMessage({
    scenario: options.scenario,
    style: options.style,
    progressScale: options.progressScale,
    showMedia: options.showMedia,
    showDescription: options.showDescription,
    backdropUrl: backdrop,
    appBaseUrl: base,
  });

  if (forRealDelivery) {
    // Используем валидную публичную ссылку вместо example.invalid, сохраняя 1-в-1 состав кнопок с предпросмотром.
    const safeDemoUrl = new URL('/torrents', base).href;
    sample.links = {
      downloadUrl: safeDemoUrl,
      infoUrl: safeDemoUrl,
    };
  }

  const delivery = await prepareMessage(sample);

  if (forRealDelivery) {
    delivery.payload.rich_message.blocks.push(footer('Тестовое сообщение AniSync'));
    delivery.fallbackText += '\n\n<i>Тестовое сообщение AniSync</i>';
  }

  return delivery;
}

// В кеше только URL обложки демо-тайтла (без пользовательских данных).
let cachedDemoBackdrop: { expires: number; promise: Promise<string | null> } | null = null;

export function resolveDemoBackdrop(appBaseUrl?: string | null): Promise<string | null> {
  if (cachedDemoBackdrop && cachedDemoBackdrop.expires > Date.now()) {
    return cachedDemoBackdrop.promise;
  }
  const promise = resolveMediaVisualsByTitle('Nocturne', {
    altTitles: ['Ноктюрн'],
    year: 2026,
    mediaType: 'tv',
  })
    .then((visuals) =>
      buildTelegramBackdropBannerUrl(appBaseUrl, visuals, {
        mediaType: 'tv',
        title: 'Nocturne',
        altTitle: 'Ноктюрн',
        year: 2026,
      }),
    )
    .catch(() => null);
  cachedDemoBackdrop = { expires: Date.now() + 300_000, promise };
  return promise;
}

export async function prepareSample(
  options: SampleOptions,
  base: string,
  forRealDelivery = false,
): Promise<TelegramDelivery> {
  const def = getSampleScenario(options.scenario);
  const backdrop =
    options.showMedia && def.event !== 'error' ? await resolveDemoBackdrop(base) : null;
  return buildSample(options, base, backdrop, forRealDelivery);
}
