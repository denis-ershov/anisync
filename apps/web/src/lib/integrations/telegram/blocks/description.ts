import { footer, paragraph, type RichMessageBlock, type TelegramNotificationModel } from '../types';

export function buildDescriptionBlock(
  model: TelegramNotificationModel,
  asFooter: boolean,
): RichMessageBlock | null {
  if (!model.fullPlot) return null;
  return asFooter ? footer(model.fullPlot) : paragraph(model.fullPlot);
}
