'use client';

import { loginUrl } from '@/hooks/use-url-query-sync';
import { useEffect, useState } from 'react';

import { PlatformShell } from '@/components/platform-shell';
import { SeasonalCatalogView } from '@/components/seasonal-catalog-view';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';

export default function AnimeSeasonsPage() {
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
      <div className="min-h-screen bg-background text-foreground">
        <div className="p-4 space-y-4">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <PlatformShell>
      <SeasonalCatalogView />
    </PlatformShell>
  );
}
