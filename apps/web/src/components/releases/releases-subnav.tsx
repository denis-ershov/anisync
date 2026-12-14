'use client';

import { useTranslations } from 'next-intl';

import { SubNav } from '@/components/shared';
import { usePathname } from '@/navigation';

const tabs = [
  { id: 'dashboard', href: '/releases/dashboard' },
  { id: 'discover', href: '/releases/discover' },
  { id: 'watchlist', href: '/releases/watchlist' },
] as const;

export function ReleasesSubnav() {
  const t = useTranslations('Releases');
  const pathname = usePathname() || '/releases/dashboard';

  return (
    <div className="mx-auto w-[min(1280px,93%)]">
      <SubNav
        items={tabs.map((tab) => ({
          href: tab.href,
          label: t(`tabs.${tab.id}`),
          active:
            pathname.startsWith(tab.href) ||
            (tab.id === 'dashboard' &&
              (pathname === '/releases' || pathname.endsWith('/releases'))),
        }))}
      />
    </div>
  );
}
