import {createLocalizedPathnamesNavigation} from 'next-intl/navigation';
 
export const locales = ['en', 'ru'] as const;

export const pathnames = {
  '/': '/',
  '/releases': '/releases',
  '/releases/dashboard': '/releases/dashboard',
  '/releases/discover': '/releases/discover',
  '/releases/watchlist': '/releases/watchlist',
  '/torrents': '/torrents',
  '/settings': '/settings',
  '/settings/account': '/settings/account',
  '/settings/appearance': '/settings/appearance',
  '/settings/integrations': '/settings/integrations',
  '/settings/api-keys': '/settings/api-keys',
  '/settings/profile': '/settings/profile',
};
 
export const {Link, redirect, usePathname, useRouter} =
  createLocalizedPathnamesNavigation({
    locales,
    pathnames: pathnames as typeof pathnames & Record<string & {}, string>
  });
