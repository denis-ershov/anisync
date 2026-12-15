import { bold, footer, paragraph, type RichMessageBlock, type TelegramNotificationModel } from '../types';

export function buildReleaseDetailsBlock(model: TelegramNotificationModel): RichMessageBlock | null {
  const innerBlocks: RichMessageBlock[] = [];

  if (model.rawReleaseTitle) {
    innerBlocks.push(paragraph(model.rawReleaseTitle));
  }

  if (model.indexer) {
    innerBlocks.push(footer(`Источник · ${model.indexer}`));
  }

  if (model.seeders != null || model.leechers != null) {
    const peers = [
      model.seeders != null ? `Сиды: ${model.seeders}` : null,
      model.leechers != null ? `Пиры: ${model.leechers}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    if (peers) innerBlocks.push(footer(peers));
  }

  if (model.style === 'dense' && model.genre) {
    innerBlocks.push(footer(model.genre));
  }

  // В Cinematic и Editorial полное описание уже показано в теле сообщения — не дублируем его.
  // В Dense описание скрыто из тела ради компактности, поэтому выводим его здесь.
  if (model.style === 'dense' && model.showDescription && model.fullPlot) {
    innerBlocks.push(paragraph(model.fullPlot));
  }

  if (!innerBlocks.length) return null;

  return {
    type: 'details',
    summary: bold('Информация о раздаче'),
    blocks: innerBlocks,
  };
}
