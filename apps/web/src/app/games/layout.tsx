'use client';

import { PlatformShell } from '@/components/platform-shell';
import { ProtectedRoute } from '@/components/protected-route';

export default function GamesLayout({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedRoute>
      <PlatformShell>{children}</PlatformShell>
    </ProtectedRoute>
  );
}
