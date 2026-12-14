'use client';

import Link from 'next/link';
import { redirect, usePathname, useRouter } from 'next/navigation';

import { SUPPORTED_LOCALES } from '@/lib/i18n/locale';

export const locales = SUPPORTED_LOCALES;

export const pathnames = {
  '/': '/',
  '/anime': '/anime',
  '/seasons': '/seasons',
  '/releases': '/releases',
  '/releases/dashboard': '/releases/dashboard',
  '/releases/discover': '/releases/discover',
  '/releases/watchlist': '/releases/watchlist',
  '/torrents': '/torrents',
  '/profile': '/profile',
  '/settings': '/settings',
  '/settings/account': '/settings/account',
  '/settings/appearance': '/settings/appearance',
  '/settings/integrations': '/settings/integrations',
  '/settings/notifications': '/settings/notifications',
  '/settings/api-keys': '/settings/api-keys',
  '/settings/profile': '/settings/profile',
  '/settings/admin/import': '/settings/admin/import',
} as const;

export { Link, redirect, usePathname, useRouter };
