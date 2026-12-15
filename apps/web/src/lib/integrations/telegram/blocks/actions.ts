import { buildSignedDownloadUrl } from '../download-token';
import type { InlineKeyboardButtonRich, TelegramNotificationModel } from '../types';

function publicLink(value?: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (
      !/^https?:$/.test(url.protocol) ||
      url.username ||
      url.password ||
      [...url.searchParams.keys()].some((key) =>
        /api[_-]?key|token|passkey|secret/i.test(key),
      )
    ) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

export function buildActionsKeyboard(
  model: TelegramNotificationModel,
): InlineKeyboardButtonRich[][] {
  const keyboard: InlineKeyboardButtonRich[][] = [];
  const base = publicLink(model.appBaseUrl)?.replace(/\/$/, '');

  if (model.isError) {
    if (base) {
      keyboard.push([
        { text: model.actionButtonText, url: `${base}/torrents`, style: 'danger' },
      ]);
    }
    return keyboard;
  }

  const target =
    model.links?.directDownloadUrl || model.links?.downloadUrl || model.links?.magnet;
  if (base && target && /^(https?:\/\/|magnet:\?xt=urn:btih:)/i.test(target)) {
    const url = buildSignedDownloadUrl(base, target);
    if (url.length <= 2048) {
      keyboard.push([{ text: model.actionButtonText, url, style: 'success' }]);
    }
  }

  const secondary: InlineKeyboardButtonRich[] = [];
  const infoUrl = publicLink(model.links?.infoUrl);
  if (infoUrl) {
    secondary.push({ text: '↗ Страница раздачи', url: infoUrl });
  }
  if (model.imdbUrl) {
    secondary.push({ text: '☆ IMDb', url: model.imdbUrl });
  }
  if (secondary.length) {
    keyboard.push(secondary);
  }

  return keyboard;
}
