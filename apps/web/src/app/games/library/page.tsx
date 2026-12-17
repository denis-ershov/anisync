import { Suspense } from 'react';

import { GamesLibraryView } from '@/components/games/games-library-view';

export const dynamic = 'force-dynamic';

export default function GamesLibraryPage() {
  return (
    <Suspense fallback={null}>
      <GamesLibraryView />
    </Suspense>
  );
}
