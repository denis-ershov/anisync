import { pluralizeTracksRu } from '../episode';
import { bold, footer, paragraph, type RichMessageBlock, type TelegramNotificationModel } from '../types';

export function buildAudioDetailsBlock(model: TelegramNotificationModel): RichMessageBlock | null {
  if (!model.audioTracks.length && !model.hasSubtitles) return null;

  const title = model.style === 'dense' ? 'Озвучки' : 'Озвучки и субтитры';
  const extra =
    model.audioTrackCount > 0
      ? ` · ${model.audioTrackCount} ${pluralizeTracksRu(model.audioTrackCount)}`
      : '';

  const innerBlocks: RichMessageBlock[] = model.audioTracks.map((track) =>
    paragraph([bold(track.label), ` · ${track.value}`]),
  );

  if (model.hasSubtitles) {
    innerBlocks.push(footer('Субтитры включены'));
  }

  if (!innerBlocks.length) return null;

  return {
    type: 'details',
    summary: extra ? [bold(title), extra] : bold(title),
    blocks: innerBlocks,
  };
}
