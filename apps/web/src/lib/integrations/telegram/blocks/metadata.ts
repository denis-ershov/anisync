import { footer, urlNode, type RichMessageBlock, type RichTextNode, type TelegramNotificationModel } from '../types';
import { buildEventBadge } from './cover';

export function buildMetadataBlock(model: TelegramNotificationModel): RichMessageBlock | null {
  const nodes: RichTextNode[] = [];

  if (model.style === 'dense') {
    const parts = [model.year, model.rating ? `⭐ ${model.rating}` : null].filter(Boolean);
    nodes.push(buildEventBadge(model));
    if (parts.length) nodes.push(` · ${parts.join(' · ')}`);
    if (model.imdbUrl) {
      nodes.push(' · ', urlNode('IMDb', model.imdbUrl));
    }
    return footer(nodes);
  }

  const parts = [
    model.year,
    model.genre,
    model.rating ? `⭐ ${model.rating}` : null,
  ].filter(Boolean);

  if (parts.length) {
    nodes.push(parts.join(' · '));
  }
  if (model.imdbUrl) {
    if (nodes.length) nodes.push(' · ');
    nodes.push(urlNode('IMDb', model.imdbUrl));
  }
  if (!nodes.length) return null;
  return footer(nodes.length === 1 ? nodes[0] : nodes);
}
