import { footer, paragraph, type RichMessageBlock, type TelegramNotificationModel } from '../types';

export function buildDescriptionBlock(
  model: TelegramNotificationModel,
  asFooter: boolean,
): RichMessageBlock | null {
  if (!model.shortPlot) return null;
  return asFooter ? footer(model.shortPlot) : paragraph(model.shortPlot);
}
