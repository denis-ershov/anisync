import { buildAudioDetailsBlock } from '../blocks/audio-details';
import { buildCoverBlock, buildEventBadge } from '../blocks/cover';
import { buildDescriptionBlock } from '../blocks/description';
import { buildHeadingBlock } from '../blocks/heading';
import { buildMetadataBlock } from '../blocks/metadata';
import { buildProgressBlocks } from '../blocks/progress';
import { buildReleaseDetailsBlock } from '../blocks/release-details';
import { buildSpecificationsBlock } from '../blocks/specifications';
import { footer, paragraph, type RichMessageBlock, type TelegramNotificationModel } from '../types';

/**
 * Вариант A — Cinematic Native.
 * Обложка с подписью события, крупный заголовок, приглушённые метаданные и описание,
 * единая цветная шкала прогресса, компактная таблица и раскрывающиеся секции.
 */
export function buildCinematicBlocks(model: TelegramNotificationModel): RichMessageBlock[] {
  const blocks: RichMessageBlock[] = [];
  const push = (block: RichMessageBlock | null) => {
    if (block) blocks.push(block);
  };

  const cover = buildCoverBlock(model, true);
  if (cover) {
    blocks.push(cover);
  } else {
    blocks.push(footer(buildEventBadge(model)));
  }

  blocks.push(buildHeadingBlock(model, 1));
  push(buildMetadataBlock(model));

  if (model.isError) {
    blocks.push(paragraph(model.errorMessage));
    if (model.lastCheckedTime) {
      blocks.push(footer(`Последняя успешная проверка · ${model.lastCheckedTime}`));
    }
    return blocks;
  }

  push(buildDescriptionBlock(model, true));
  blocks.push(...buildProgressBlocks(model));
  push(buildSpecificationsBlock(model));
  push(buildAudioDetailsBlock(model));
  push(buildReleaseDetailsBlock(model));

  return blocks;
}
