import { buildSignedDownloadUrl } from './download-token';
import { messageLayout, type FormatTorrentRichMessageInput, type InlineKeyboardButtonRich, type TelegramRichMessagePayload } from './layout';

export type * from './layout';

function publicLink(value?: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password ||
        [...url.searchParams.keys()].some(key => /api[_-]?key|token|passkey|secret/i.test(key))) return null;
    return url.href;
  } catch { return null; }
}

export function buildTorrentRichMessagePayload(input: FormatTorrentRichMessageInput): TelegramRichMessagePayload {
  const { blocks, button } = messageLayout(input);
  const keyboard: InlineKeyboardButtonRich[][] = [];
  const base = publicLink(input.appBaseUrl)?.replace(/\/$/, '');
  const target = input.links?.directDownloadUrl || input.links?.downloadUrl || input.links?.magnet;
  if (input.changeType === 'error') {
    if (base) keyboard.push([{ text: button, url: base + '/torrents', style: 'danger' }]);
  } else {
    if (base && target && /^(https?:\/\/|magnet:\?xt=urn:btih:)/i.test(target)) {
      const url = buildSignedDownloadUrl(base, target);
      if (url.length <= 2048) keyboard.push([{ text: button, url, style: 'success' }]);
    }
    const secondary: InlineKeyboardButtonRich[] = [];
    const info = publicLink(input.links?.infoUrl);
    if (info) secondary.push({ text: '↗ Страница раздачи', url: info });
    if (/^tt\d+$/i.test(input.imdbId)) {
      secondary.push({ text: '☆ IMDb', url: 'https://www.imdb.com/title/' + input.imdbId + '/' });
    }
    if (secondary.length) keyboard.push(secondary);
  }
  return { rich_message: { blocks }, ...(keyboard.length && { reply_markup: { inline_keyboard: keyboard } }) };
}

function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function formatStyledTorrentFallbackHtml(input: FormatTorrentRichMessageInput): string {
  const parts: string[] = [];
  for (const block of messageLayout(input).blocks) {
    switch (block.type) {
      case 'photo': break;
      case 'heading': parts.push('<b>' + escape(block.text) + '</b>'); break;
      case 'paragraph':
        parts.push(typeof block.text === 'string' ? escape(block.text)
          : escape(block.text[0]) + '<a href="' + block.text[1].url + '">' + escape(block.text[1].text) + '</a>');
        break;
      case 'table':
        parts.push(block.cells[0].map((cell, index) =>
          '<b>' + escape(cell.text) + '</b>  ' + escape(block.cells[1][index].text)).join('\n'));
        break;
      case 'details':
        parts.push('<b>' + escape(block.summary) + '</b>\n<blockquote expandable>' +
          escape(block.blocks[0].text) + '</blockquote>');
    }
  }
  return parts.join(input.style === 'compact' ? '\n' : '\n\n');
}
