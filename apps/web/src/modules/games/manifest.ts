import type { ModuleManifest } from '@/modules/types';

export const gamesManifest: ModuleManifest = {
  id: 'games',
  featureFlag: 'games',
  enabledByDefault: false,
  nav: [{ href: '/games/catalog', labelKey: 'games', order: 25 }],
  apiPrefix: '/api/games',
};
