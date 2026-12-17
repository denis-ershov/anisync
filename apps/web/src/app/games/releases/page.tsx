import { Suspense } from 'react';

import { GamesReleasesView } from '@/components/games/games-releases-view';

export const dynamic = 'force-dynamic';

export default function GamesReleasesPage() {
  return (
    <Suspense fallback={null}>
      <GamesReleasesView />
    </Suspense>
  );
}
