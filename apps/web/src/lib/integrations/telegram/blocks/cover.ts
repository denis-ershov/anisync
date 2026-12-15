import { bold, type RichMessageBlock, type TelegramNotificationModel } from '../types';

export function buildEventBadge(model: TelegramNotificationModel) {
  if (model.style === 'cinematic') {
    return bold(`🌙 NIGHTWATCHER / ${model.eventLabel.toUpperCase()}`);
  }
  return bold(model.eventLabel);
}

export function buildCoverBlock(
  model: TelegramNotificationModel,
  withCaption: boolean,
): RichMessageBlock | null {
  if (!model.coverUrl) return null;
  return {
    type: 'photo',
    photo: { type: 'photo', media: model.coverUrl },
    ...(withCaption ? { caption: { text: buildEventBadge(model) } } : {}),
  };
}
