import {
  messageLayout,
  type FormatTorrentRichMessageInput,
  type RichMessageBlock,
  type RichText,
  type TelegramRichMessagePayload,
} from './layout';

export * from './layout';

export function buildTorrentRichMessagePayload(
  input: FormatTorrentRichMessageInput,
): TelegramRichMessagePayload {
  const { blocks, keyboard } = messageLayout(input);
  return {
    rich_message: { blocks },
    ...(keyboard.length ? { reply_markup: { inline_keyboard: keyboard } } : {}),
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderRichTextToHtml(node: RichText): string {
  if (Array.isArray(node)) {
    return node.map(renderRichTextToHtml).join('');
  }
  if (typeof node === 'string') {
    return escapeHtml(node);
  }
  switch (node.type) {
    case 'bold':
      return `<b>${renderRichTextToHtml(node.text)}</b>`;
    case 'italic':
      return `<i>${renderRichTextToHtml(node.text)}</i>`;
    case 'url':
      return `<a href="${escapeHtml(node.url)}">${renderRichTextToHtml(node.text)}</a>`;
    default:
      return '';
  }
}

export function renderRichTextPlain(node: RichText): string {
  if (Array.isArray(node)) {
    return node.map(renderRichTextPlain).join('');
  }
  if (typeof node === 'string') {
    return node;
  }
  return renderRichTextPlain(node.text);
}

function renderBlockToHtml(block: RichMessageBlock): string | null {
  switch (block.type) {
    case 'photo':
      return block.caption ? renderRichTextToHtml(block.caption.text) : null;
    case 'heading':
      return renderRichTextToHtml(block.text);
    case 'paragraph':
      return renderRichTextToHtml(block.text);
    case 'footer':
      return `<i>${renderRichTextToHtml(block.text)}</i>`;
    case 'divider':
      return '──────────';
    case 'table': {
      const headers = block.cells[0] ?? [];
      const values = block.cells[1] ?? [];
      return headers
        .map((cell, index) => {
          const val = values[index];
          return `${renderRichTextToHtml(cell.text)}: ${val ? renderRichTextToHtml(val.text) : '—'}`;
        })
        .join('\n');
    }
    case 'details': {
      const inner = block.blocks
        .map(renderBlockToHtml)
        .filter((part): part is string => Boolean(part))
        .join('\n');
      if (!inner) return null;
      return `${renderRichTextToHtml(block.summary)}\n<blockquote expandable>${inner}</blockquote>`;
    }
    default:
      return null;
  }
}

export function formatStyledTorrentFallbackHtml(input: FormatTorrentRichMessageInput): string {
  const { model, blocks } = messageLayout(input);
  const parts = blocks
    .map(renderBlockToHtml)
    .filter((part): part is string => Boolean(part));
  return parts.join(model.style === 'dense' ? '\n' : '\n\n');
}
