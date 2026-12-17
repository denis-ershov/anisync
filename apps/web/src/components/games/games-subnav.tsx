'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';

import { SubNav } from '@/components/shared';
import { usePathname } from '@/navigation';

type GamesSubnavProps = {
  libraryCount?: number;
  releasesCount?: number;
  rightSlot?: ReactNode;
};

export function GamesSubnav({ libraryCount, releasesCount, rightSlot }: GamesSubnavProps) {
  const t = useTranslations('Games');
  const pathname = usePathname() || '/games/catalog';

  return (
    <div className="mx-auto flex w-[min(1280px,93%)] flex-wrap items-center gap-x-6 gap-y-2 border-b border-border pt-4">
      <h1 className="pb-3 text-2xl font-extrabold tracking-tight text-foreground">
        {t('title')}
      </h1>
      <SubNav
        className="mt-0 border-b-0 pt-0"
        items={[
          {
            href: '/games/catalog',
            label: t('tabs.catalog'),
            active:
              pathname.startsWith('/games/catalog') ||
              pathname === '/games',
          },
          {
            href: '/games/releases',
            label:
              typeof releasesCount === 'number' && releasesCount > 0
                ? `${t('tabs.releases')} · ${releasesCount}`
                : t('tabs.releases'),
            active: pathname.startsWith('/games/releases'),
          },
          {
            href: '/games/library',
            label:
              typeof libraryCount === 'number' && libraryCount > 0
                ? `${t('tabs.library')} · ${libraryCount}`
                : t('tabs.library'),
            active: pathname.startsWith('/games/library'),
          },
        ]}
      />
      {rightSlot ? <div className="ml-auto pb-2.5">{rightSlot}</div> : null}
    </div>
  );
}
