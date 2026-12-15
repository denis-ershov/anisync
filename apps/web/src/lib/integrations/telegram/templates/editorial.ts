import { buildAudioDetailsBlock } from '../blocks/audio-details';
import { buildCoverBlock, buildEventBadge } from '../blocks/cover';
import { buildDescriptionBlock } from '../blocks/description';
import { buildHeadingBlock } from '../blocks/heading';
import { buildMetadataBlock } from '../blocks/metadata';
import { buildProgressBlocks } from '../blocks/progress';
import { buildReleaseDetailsBlock } from '../blocks/release-details';
import { buildSpecificationsBlock } from '../blocks/specifications';
import {
  divider,
  footer,
  paragraph,
  type RichMessageBlock,
  type TelegramNotificationModel,
} from '../types';

/**
 * Вариант B — Editorial Native.
 * Акцент на типографике, разделителях и таблицах с границами:
 * заголовок и метаданные сверху, затем обложка, бейдж события, описание, divider,
 * прогресс, таблица характеристик и раскрывающиеся секции.
 */
export function buildEditorialBlocks(model: TelegramNotificationModel): RichMessageBlock[] {
  const blocks: RichMessageBlock[] = [];
  const push = (block: RichMessageBlock | null) => {
    if (block) blocks.push(block);
  };

  blocks.push(buildHeadingBlock(model, 1));
  push(buildMetadataBlock(model));
  push(buildCoverBlock(model, false));
  blocks.push(paragraph(buildEventBadge(model)));

  if (model.isError) {
    blocks.push(paragraph(model.errorMessage));
    if (model.lastCheckedTime) {
      blocks.push(footer(`Последняя успешная проверка · ${model.lastCheckedTime}`));
    }
    return blocks;
  }

  push(buildDescriptionBlock(model, false));
  blocks.push(divider());
  blocks.push(...buildProgressBlocks(model));
  push(buildSpecificationsBlock(model));
  push(buildAudioDetailsBlock(model));
  push(buildReleaseDetailsBlock(model));

  return blocks;
}
