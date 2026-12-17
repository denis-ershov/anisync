'use client';

import { useTranslations } from 'next-intl';

import { SubNav } from '@/components/shared';
import { usePathname } from '@/navigation';

type GamesSubnavProps = {
  libraryCount?: number;
};

export function GamesSubnav({ libraryCount }: GamesSubnavProps) {
  const t = useTranslations('Games');
  const pathname = usePathname() || '/games/catalog';

  return (
    <div className="mx-auto flex w-[min(1280px,93%)] flex-wrap items-center gap-x-6 gap-y-2 border-b border-border pt-4">
      <h1 className="pb-3 text-2xl font-extrabold tracking-tight text-foreground">
        {t('title')}
      </h1>
      <SubNav
        className="border-b-0 pt-0"
        items={[
          {
            href: '/games/catalog',
            label: t('tabs.catalog'),
            active:
              pathname.startsWith('/games/catalog') ||
              pathname === '/games',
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
    </div>
  );
}
