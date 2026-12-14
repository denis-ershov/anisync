import { buildSignedDownloadUrl } from '@/lib/integrations/telegram/download-token';

export type TelegramRichStyle = 'compact' | 'standard' | 'premium';
export type TelegramTorrentEventType = 'new' | 'new_episode' | 'new_season' | 'update' | 'error';

export type RichMessageBlock =
  | { type: 'section_heading'; level?: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'media'; media_type: 'photo'; url: string }
  | { type: 'table'; rows: string[][] }
  | { type: 'expandable_block_quotation'; title?: string; text: string };

export type InlineKeyboardButtonRich = {
  text: string;
  url?: string;
  callback_data?: string;
  style?: 'primary' | 'success' | 'danger';
};

export type TelegramRichMessagePayload = {
  rich_message: {
    blocks: RichMessageBlock[];
  };
  reply_markup?: {
    inline_keyboard: InlineKeyboardButtonRich[][];
  };
};

export type FormatTorrentRichMessageInput = {
  title: string;
  originalTitle?: string | null;
  releaseTitle: string;
  imdbId: string;
  year?: string | null;
  genre?: string | null;
  rating?: number | string | null;
  plot?: string | null;
  quality?: string | null;
  audioSummary?: string | null;
  episodeLabel?: string | null;
  sizeBytes?: number | null;
  backdropUrl?: string | null;
  posterUrl?: string | null;
  changeType?: TelegramTorrentEventType;
  style?: TelegramRichStyle;
  showMedia?: boolean;
  showDescription?: boolean;
  appBaseUrl?: string | null;
  links?: {
    downloadUrl?: string | null;
    directDownloadUrl?: string | null;
    infoUrl?: string | null;
  } | null;
};

const EVENT_HEADERS: Record<TelegramTorrentEventType, string> = {
  new: '🟢 Новый релиз',
  new_episode: '🔵 Новые серии',
  new_season: '🟣 Новый сезон',
  update: '🟠 Обновление раздачи',
  error: '🔴 Ошибка мониторинга',
};

function formatSizeGb(bytes: number | null | undefined): string | null {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return null;
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(gb >= 10 ? 0 : 1)} ГБ` : `${Math.round(bytes / 1024 ** 2)} МБ`;
}

/**
 * Собирает структуру Telegram Bot API 10.1 `sendRichMessage` для уведомлений NightWatcher.
 * Поддерживает 3 стиля (`compact`, `standard` / Cinematic, `premium`),
 * раскрывающиеся блоки и безопасные подписанные ссылки скачивания (без API-ключа Prowlarr).
 */
export function buildTorrentRichMessagePayload(
  input: FormatTorrentRichMessageInput,
): TelegramRichMessagePayload {
  const style: TelegramRichStyle = input.style ?? 'standard';
  const eventType: TelegramTorrentEventType = input.changeType ?? 'new';
  const showMedia = input.showMedia !== false && eventType !== 'error';
  const showDescription = input.showDescription !== false;

  const blocks: RichMessageBlock[] = [];
  const mediaUrl = input.backdropUrl || input.posterUrl || null;
  const sizeLabel = formatSizeGb(input.sizeBytes);
  const rawImdbId = String(input.imdbId || '').trim();
  const imdbUrl = /^tt\d+/i.test(rawImdbId)
    ? `https://www.imdb.com/title/${encodeURIComponent(rawImdbId)}/`
    : null;

  if (style === 'premium' && showMedia && mediaUrl) {
    blocks.push({ type: 'media', media_type: 'photo', url: mediaUrl });
  }

  blocks.push({
    type: 'paragraph',
    text: `🌙 NightWatcher · ${EVENT_HEADERS[eventType]}`,
  });

  if (style === 'standard' && showMedia && mediaUrl) {
    blocks.push({ type: 'media', media_type: 'photo', url: mediaUrl });
  }

  blocks.push({
    type: 'section_heading',
    level: 1,
    text: input.title || 'Unknown',
  });

  const metaParts = [
    input.originalTitle && input.originalTitle !== input.title ? input.originalTitle : null,
    input.year ? String(input.year).trim() : null,
    input.genre ? String(input.genre).trim() : null,
    input.rating != null && String(input.rating).trim() !== '' ? `⭐ ${input.rating}` : null,
  ].filter(Boolean);

  if (metaParts.length > 0) {
    blocks.push({ type: 'paragraph', text: metaParts.join(' · ') });
  }

  if (style === 'premium') {
    if (input.episodeLabel) {
      blocks.push({ type: 'paragraph', text: input.episodeLabel });
    }
    blocks.push({
      type: 'table',
      rows: [
        ['Качество', 'Размер', 'Озвучка'],
        [input.quality || '—', sizeLabel || '—', input.audioSummary || 'RU'],
      ],
    });
  } else {
    const techParts = [
      input.episodeLabel || null,
      input.quality || null,
      sizeLabel || null,
      input.audioSummary || null,
    ].filter(Boolean);
    if (techParts.length > 0) {
      blocks.push({ type: 'paragraph', text: techParts.join(' · ') });
    }
  }

  if (showDescription && input.plot && input.plot.trim()) {
    blocks.push({
      type: 'expandable_block_quotation',
      title: 'Описание',
      text: input.plot.trim().slice(0, 900),
    });
  }

  if (input.releaseTitle && input.releaseTitle.trim()) {
    blocks.push({
      type: 'expandable_block_quotation',
      title: 'Оригинальное название раздачи',
      text: input.releaseTitle.trim(),
    });
  }

  // Безопасная ссылка скачивания через подписанный токен AniSync
  const rawDownload = input.links?.directDownloadUrl || input.links?.downloadUrl || null;
  const safeDownloadUrl =
    rawDownload && input.appBaseUrl
      ? buildSignedDownloadUrl(input.appBaseUrl, rawDownload)
      : rawDownload;

  const keyboard: InlineKeyboardButtonRich[][] = [];

  if (safeDownloadUrl && /^https?:\/\//i.test(safeDownloadUrl)) {
    keyboard.push([
      {
        text: sizeLabel ? `⬇ Скачать · ${sizeLabel}` : '⬇ Скачать',
        url: safeDownloadUrl,
        style: eventType === 'error' ? 'danger' : 'success',
      },
    ]);
  }

  const secondaryRow: InlineKeyboardButtonRich[] = [];
  if (input.links?.infoUrl && /^https?:\/\//i.test(input.links.infoUrl)) {
    secondaryRow.push({ text: '↗ Страница раздачи', url: input.links.infoUrl });
  }
  if (imdbUrl) {
    secondaryRow.push({ text: '☆ IMDb', url: imdbUrl });
  }
  if (secondaryRow.length > 0) {
    keyboard.push(secondaryRow);
  }

  return {
    rich_message: { blocks },
    ...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
  };
}
