import { createLogger } from '@/lib/observability/logger';
import type { TelegramRichMessagePayload } from '@/lib/integrations/telegram/rich-message';

const log = createLogger('integrations:telegram');

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeHref(url: string): string {
  return url.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

const TELEGRAM_CAPTION_LIMIT = 1024;
const TELEGRAM_REQUEST_TIMEOUT_MS = 25_000;

function safeNetworkErrorMeta(error: unknown) {
  if (!(error instanceof Error)) return { message: String(error) };
  const cause = (error as Error & { cause?: { code?: string; message?: string } }).cause;
  return {
    name: error.name,
    message: error.message.replace(/bot[^/\s]+/gi, 'bot<REDACTED>'),
    ...(cause?.code ? { code: cause.code } : {}),
    ...(cause?.message ? { causeMessage: cause.message } : {}),
  };
}

function isPreDeliveryNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const cause = (error as Error & { cause?: { code?: string } }).cause;
  const code = cause?.code || '';
  return [
    'UND_ERR_CONNECT_TIMEOUT',
    'ECONNREFUSED',
    'ENOTFOUND',
    'EAI_AGAIN',
    'EHOSTUNREACH',
    'ENETUNREACH',
  ].includes(code);
}

// Telegram ограничивает длину caption по видимому тексту после разбора HTML-разметки,
// поэтому теги и href (например, длинные magnet-ссылки) в лимит не входят.
function visibleHtmlLength(html: string): number {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:lt|gt|amp|quot);/g, '_').length;
}

export async function sendTelegramMessage(input: {
  text: string;
  chatId?: string | null;
  photoUrl?: string | null;
  replyMarkup?: {
    inline_keyboard: Array<Array<{ text: string; url?: string; callback_data?: string }>>;
  };
}): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const targetChat = (input.chatId || process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token) {
    log.warn('Telegram send skipped: TELEGRAM_BOT_TOKEN is not configured');
    return false;
  }
  if (!targetChat) {
    log.warn('Telegram send skipped: target chatId is missing and TELEGRAM_CHAT_ID is empty');
    return false;
  }

  const base = `https://api.telegram.org/bot${token}`;

  async function post(method: string, body: Record<string, unknown>) {
    try {
      const response = await fetch(`${base}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TELEGRAM_REQUEST_TIMEOUT_MS),
      });
      const result = await response.json().catch(() => null);
      if (response.ok && result?.ok === true) return 'sent';
      log.warn(
        { method, status: response.status, description: result?.description },
        'Telegram отклонил сообщение',
      );
      return response.status === 400 ? 'rejected' : 'failed';
    } catch (error) {
      log.warn({ method, err: safeNetworkErrorMeta(error) }, 'Ошибка соединения с Telegram');
      return 'failed';
    }
  }

  const common = {
    chat_id: targetChat,
    parse_mode: 'HTML',
    ...(input.replyMarkup ? { reply_markup: input.replyMarkup } : {}),
  };
  if (input.photoUrl) {
    const result =
      visibleHtmlLength(input.text) <= TELEGRAM_CAPTION_LIMIT
        ? await post('sendPhoto', { ...common, photo: input.photoUrl, caption: input.text })
        : await post('sendMessage', {
            ...common,
            text: input.text,
            link_preview_options: {
              url: input.photoUrl,
              prefer_large_media: true,
              show_above_text: true,
            },
          });
    if (result !== 'rejected') return result === 'sent';
  }
  return (
    (await post('sendMessage', {
      ...common,
      text: input.text,
      link_preview_options: { is_disabled: true },
    })) === 'sent'
  );
}

export type TorrentNotificationLinks = {
  magnet?: string | null;
  downloadUrl?: string | null;
  directDownloadUrl?: string | null;
  infoUrl?: string | null;
};

function truncatePlot(plot: string, maxLength = 350): string {
  const clean = plot
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  if (clean.length <= maxLength) return clean;
  const truncated = clean.slice(0, maxLength);
  const lastSpace = truncated.lastIndexOf(' ');
  const sliceIndex = lastSpace > maxLength * 0.7 ? lastSpace : maxLength;
  return clean.slice(0, sliceIndex).trim() + '…';
}

export function formatTorrentNotification(input: {
  title: string;
  releaseTitle: string;
  quality?: string | null;
  size?: number | null;
  seeders?: number | null;
  imdbId: string;
  year?: string | null;
  genre?: string | null;
  rating?: number | string | null;
  plot?: string | null;
  itemType?: string | null;
  changeType?: 'new' | 'update' | 'new_episode';
  links?: TorrentNotificationLinks | null;
}): string {
  void input.quality;
  void input.seeders;

  const title = escapeHtml(input.title || 'Unknown');
  const year = escapeHtml(String(input.year || '').trim());
  const genre = escapeHtml(String(input.genre || '').trim());
  const rating =
    input.rating != null && String(input.rating).trim() !== ''
      ? escapeHtml(String(input.rating).trim())
      : '';
  const typeEmoji = input.itemType === 'tv' ? '📺' : '🎬';

  let header = '🌙 <b>NightWatcher</b>\n\n';
  if (input.changeType === 'new_episode') {
    header += '🆕 <b>Новый эпизод!</b>\n\n';
  } else if (input.changeType === 'update') {
    header += '♻️ <b>Обновление раздачи!</b>\n\n';
  } else {
    header += '✨ <b>Новый релиз!</b>\n\n';
  }

  let info = `${typeEmoji} <b>${title}</b>`;
  if (year) {
    info += ` (${year})`;
  }
  info += '\n';

  const rawImdbId = String(input.imdbId || '').trim();
  const imdbUrl = /^tt\d+/i.test(rawImdbId)
    ? `https://www.imdb.com/title/${encodeURIComponent(rawImdbId)}/`
    : null;

  if (rating) {
    if (imdbUrl) {
      info += `⭐️ IMDb: <a href="${escapeHref(imdbUrl)}">${rating}</a>\n`;
    } else {
      info += `⭐️ IMDb: ${rating}\n`;
    }
  } else if (imdbUrl) {
    info += `⭐️ <a href="${escapeHref(imdbUrl)}">IMDb</a>\n`;
  }

  if (genre) {
    info += `🎭 ${genre}\n`;
  }

  const plot = truncatePlot(String(input.plot || ''));
  if (plot) {
    info += `\n📖 <i>${escapeHtml(plot)}</i>\n`;
  }

  info += `\n📥 <b>Релиз:</b>\n`;
  info += `📝 ${escapeHtml(input.releaseTitle || 'N/A')}\n`;

  if (input.size != null) {
    const sizeGb = Number(input.size) / 1024 ** 3;
    if (Number.isFinite(sizeGb) && sizeGb > 0) {
      info += `💾 Размер: ${sizeGb.toFixed(2)} GB\n`;
    }
  }

  const magnet = input.links?.magnet?.trim() || null;
  const downloadUrl = input.links?.downloadUrl?.trim() || null;
  let directDownloadUrl = input.links?.directDownloadUrl?.trim() || null;
  let infoUrl = input.links?.infoUrl?.trim() || null;

  if (directDownloadUrl && downloadUrl && directDownloadUrl === downloadUrl) {
    directDownloadUrl = null;
  }
  if (infoUrl && (infoUrl === downloadUrl || infoUrl === directDownloadUrl)) {
    infoUrl = null;
  }

  const links: string[] = [];
  if (magnet) {
    links.push(`<a href="${escapeHref(magnet)}">🧲 Magnet-ссылка</a>`);
  }
  if (downloadUrl) {
    links.push(`<a href="${escapeHref(downloadUrl)}">📥 Скачать (Prowlarr)</a>`);
  }
  if (directDownloadUrl && /^https?:\/\//i.test(directDownloadUrl)) {
    links.push(`<a href="${escapeHref(directDownloadUrl)}">💾 Прямой torrent</a>`);
  }
  if (infoUrl && /^https?:\/\//i.test(infoUrl)) {
    links.push(`<a href="${escapeHref(infoUrl)}">🔗 Страница раздачи</a>`);
  }
  if (imdbUrl) {
    links.push(`<a href="${escapeHref(imdbUrl)}">⭐️ IMDb</a>`);
  }

  if (links.length) {
    info += `\n${links.join(' | ')}\n`;
  }

  return header + info;
}

/**
 * Отправляет структурированное нативное сообщение через Telegram Bot API 10.5 (`sendRichMessage`)
 * с автоматическим fallback на `sendTelegramMessage` (`sendPhoto` / `sendMessage`),
 * если клиент/API отклоняет Rich Message.
 */
export async function sendTelegramRichMessage(input: {
  payload: TelegramRichMessagePayload;
  fallbackText: string;
  fallbackPhotoUrl?: string | null;
  chatId?: string | null;
}): Promise<boolean> {
  return (await deliverTelegramMessage(input)) !== 'failed';
}

export async function deliverTelegramMessage(
  input: Parameters<typeof sendTelegramRichMessage>[0],
): Promise<'rich' | 'html' | 'failed'> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = (input.chatId || process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) return 'failed';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/sendRichMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, ...input.payload }),
        signal: AbortSignal.timeout(TELEGRAM_REQUEST_TIMEOUT_MS),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.ok === true) {
        log.info({ format: 'rich' }, 'Telegram принял сообщение');
        return 'rich';
      }
      const status = data?.error_code || response.status;
      const fallback = status === 400 || status === 404;
      log.warn(
        { status, description: data?.description, fallback },
        'Telegram отклонил sendRichMessage',
      );
      if (!fallback) return 'failed';
      break;
    } catch (error) {
      const meta = safeNetworkErrorMeta(error);
      if (attempt === 0 && isPreDeliveryNetworkError(error)) {
        log.warn({ err: meta }, 'Сбой подключения к Telegram до отправки, повторяем попытку');
        await new Promise((resolve) => setTimeout(resolve, 600));
        continue;
      }
      // При таймауте чтения ответа Telegram уже мог принять сообщение. Не дублируем его.
      log.warn({ err: meta }, 'Не удалось подтвердить доставку sendRichMessage');
      return 'failed';
    }
  }

  const hasPhotoBlock = input.payload.rich_message.blocks.some((b) => b.type === 'photo');
  const sent = await sendTelegramMessage({
    text: input.fallbackText,
    chatId,
    photoUrl: hasPhotoBlock ? input.fallbackPhotoUrl : null,
    replyMarkup: input.payload.reply_markup,
  });
  log.info({ format: 'html', sent }, 'Резервная доставка Telegram');
  return sent ? 'html' : 'failed';
}
