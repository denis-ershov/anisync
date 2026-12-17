import { Suspense } from 'react';

import { GamesCatalogView } from '@/components/games/games-catalog-view';

export const dynamic = 'force-dynamic';

export default function GamesCatalogPage() {
  return (
    <Suspense fallback={null}>
      <GamesCatalogView />
    </Suspense>
  );
}
