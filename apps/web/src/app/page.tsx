'use client';

import { loginUrl } from '@/hooks/use-url-query-sync';
import { useEffect, useState } from 'react';

import { PlatformShell } from '@/components/platform-shell';
import { StateBlock } from '@/components/shared';
import { MyWeekView } from '@/components/week/my-week-view';
import { useAuth } from '@/contexts/auth-context';

export default function HomePage() {
  const { user, isLoading } = useAuth();
  const [isClient, setIsClient] = useState(false);

  useEffect(() => {
    setIsClient(true);
  }, []);

  useEffect(() => {
    if (!isClient) return;
    if (!isLoading && !user) {
      const timeoutId = setTimeout(() => {
        fetch('/api/auth/me', { credentials: 'include' })
          .then((res) => {
            if (!res.ok) {
              window.location.replace(loginUrl());
            }
          })
          .catch(() => {
            window.location.replace(loginUrl());
          });
      }, 500);

      return () => clearTimeout(timeoutId);
    }
  }, [user, isLoading, isClient]);

  if (!isClient || isLoading) {
    return (
      <PlatformShell>
        <div className="mx-auto w-[min(1280px,93%)] py-6">
          <StateBlock variant="loading-hero" />
        </div>
      </PlatformShell>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <PlatformShell>
      <MyWeekView />
    </PlatformShell>
  );
}
