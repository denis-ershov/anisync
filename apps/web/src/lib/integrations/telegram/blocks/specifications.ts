import {
  bold,
  paragraph,
  type RichBlockTableCell,
  type RichMessageBlock,
  type RichTextNode,
  type TelegramCanonicalStyle,
  type TelegramNotificationModel,
} from '../types';

export function buildNativeTable(
  headers: string[],
  values: string[],
  style: TelegramCanonicalStyle,
): RichMessageBlock {
  const align: RichBlockTableCell['align'] = style === 'dense' ? 'center' : 'left';
  const headerRow: RichBlockTableCell[] = headers.map((text) => ({
    text,
    align,
    valign: 'middle',
    is_header: true,
  }));
  const valueRow: RichBlockTableCell[] = values.map((text) => ({
    text: bold(text),
    align,
    valign: 'middle',
  }));

  return {
    type: 'table',
    is_compact: true,
    ...(style === 'editorial' ? { is_bordered: true } : {}),
    ...(style === 'dense' ? { is_striped: true } : {}),
    cells: [headerRow, valueRow],
  };
}

export function buildSpecificationsBlock(model: TelegramNotificationModel): RichMessageBlock | null {
  const quality = model.quality || '—';
  const size = model.size || '—';
  const lang = model.languages || '—';

  if (quality === '—' && size === '—' && lang === '—') return null;

  if (model.style === 'dense') {
    const nodes: RichTextNode[] = [];
    if (model.quality) nodes.push(bold(model.quality));
    if (model.size) {
      if (nodes.length) nodes.push(' · ');
      nodes.push(bold(model.size));
    }
    if (model.languages) {
      if (nodes.length) nodes.push(' · ');
      nodes.push(model.languages);
    }
    return nodes.length ? paragraph(nodes) : null;
  }

  return buildNativeTable(['Качество', 'Размер', 'Язык'], [quality, size, lang], model.style);
}
