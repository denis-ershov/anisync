import { bold, type RichMessageBlock, type TelegramNotificationModel } from '../types';

export function buildHeadingBlock(
  model: TelegramNotificationModel,
  size: 1 | 2 = 1,
): RichMessageBlock {
  return {
    type: 'heading',
    size,
    text: bold(model.title),
  };
}
