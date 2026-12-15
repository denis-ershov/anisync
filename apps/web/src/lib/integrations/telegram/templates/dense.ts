import { buildAudioDetailsBlock } from '../blocks/audio-details';
import { buildCoverBlock } from '../blocks/cover';
import { buildHeadingBlock } from '../blocks/heading';
import { buildMetadataBlock } from '../blocks/metadata';
import { buildProgressBlocks } from '../blocks/progress';
import { buildReleaseDetailsBlock } from '../blocks/release-details';
import { buildSpecificationsBlock } from '../blocks/specifications';
import { footer, paragraph, type RichMessageBlock, type TelegramNotificationModel } from '../types';

/**
 * Вариант C — Dense Native.
 * Максимальная информативность при минимальной высоте:
 * компактный заголовок (size 2), событие в строке метаданных, числовой прогресс,
 * одна строка характеристик, краткие раскрывающиеся секции.
 */
export function buildDenseBlocks(model: TelegramNotificationModel): RichMessageBlock[] {
  const blocks: RichMessageBlock[] = [];
  const push = (block: RichMessageBlock | null) => {
    if (block) blocks.push(block);
  };

  push(buildCoverBlock(model, false));
  blocks.push(buildHeadingBlock(model, 2));
  push(buildMetadataBlock(model));

  if (model.isError) {
    blocks.push(paragraph(model.errorMessage));
    if (model.lastCheckedTime) {
      blocks.push(footer(`Последняя успешная проверка · ${model.lastCheckedTime}`));
    }
    return blocks;
  }

  blocks.push(...buildProgressBlocks(model));
  push(buildSpecificationsBlock(model));
  push(buildAudioDetailsBlock(model));
  push(buildReleaseDetailsBlock(model));

  return blocks;
}
