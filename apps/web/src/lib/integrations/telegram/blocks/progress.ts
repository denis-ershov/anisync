import {
  bold,
  paragraph,
  type RichMessageBlock,
  type TelegramNotificationModel,
  type TelegramResolvedProgressScale,
} from '../types';
import { buildNativeTable } from './specifications';

const SCALE_GLYPHS: Record<Exclude<TelegramResolvedProgressScale, 'numbers'>, [string, string, string]> = {
  color: ['🟦', '🟩', '⬜'],
  mono: ['▰', '▱', '·'],
  line: ['━', '┄', '·'],
};

/**
 * Генерирует текстовую шкалу прогресса для сезонов до 12 серий включительно,
 * когда известны и total, и aired.
 */
export function renderProgressScaleBar(
  kind: TelegramResolvedProgressScale,
  total: number | null,
  aired: number | null,
  start: number | null,
  end: number | null,
): string {
  if (!total || aired == null || kind === 'numbers' || total > 12) return '';
  const glyphs = SCALE_GLYPHS[kind];
  const s = start ?? -1;
  const e = end ?? -1;
  return Array.from({ length: total }, (_, index) => {
    const epNumber = index + 1;
    if (s > 0 && e >= s && epNumber >= s && epNumber <= e) return glyphs[0];
    if (index < aired) return glyphs[1];
    return glyphs[2];
  }).join('');
}

export function buildProgressBlocks(model: TelegramNotificationModel): RichMessageBlock[] {
  const p = model.progress;
  if (!p) return [];

  const blocks: RichMessageBlock[] = [];
  if (p.seasonLine) {
    blocks.push(paragraph(bold(p.seasonLine)));
  }

  const bar = renderProgressScaleBar(model.scale, p.total, p.aired, p.start, p.end);
  if (bar) {
    blocks.push(paragraph(bar));
  }

  const totalStr = p.total != null ? String(p.total) : '—';
  const airedStr = p.aired != null ? String(p.aired) : '—';
  const countStr = p.count != null ? String(p.count) : '—';

  if (model.scale === 'numbers') {
    blocks.push(
      buildNativeTable(
        ['Всего', 'Вышло', 'В раздаче'],
        [totalStr, airedStr, countStr],
        model.style,
      ),
    );
  } else {
    blocks.push(
      paragraph([
        bold(countStr),
        ' в раздаче · ',
        bold(airedStr),
        ' вышло · ',
        bold(totalStr),
        ' всего',
      ]),
    );
  }

  return blocks;
}
