'use client';

import { ReleaseDetailModal } from './release-detail-modal';
import { ReleasesModuleProvider, useReleasesModule } from './releases-module-context';

function ActiveRelease() {
  const { selectedItem } = useReleasesModule();
  return selectedItem ? <ReleaseDetailModal /> : null;
}

export function ReleaseScope({ children }: { children: React.ReactNode }) {
  return <ReleasesModuleProvider>{children}<ActiveRelease /></ReleasesModuleProvider>;
}
