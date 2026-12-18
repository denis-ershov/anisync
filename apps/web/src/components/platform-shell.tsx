'use client';

import { Fragment, useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  Bell,
  CalendarDays,
  Clapperboard,
  Gamepad2,
  LogIn,
  LogOut,
  MonitorPlay,
  Palette,
  Search,
  Settings,
  User,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { BrandLogo } from '@/components/brand-logo';
import { GlobalSearchDialog } from '@/components/global-search-dialog';
import { NotificationsBell } from '@/components/notifications-bell';
import { UserAvatar } from '@/components/user-avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/auth-context';
import { isClientFeatureEnabled } from '@/lib/feature-flags';
import { cn } from '@/lib/utils';
import { Link, usePathname, useRouter } from '@/navigation';

type PlatformShellProps = {
  children: React.ReactNode;
};

type NavItem = {
  id: 'week' | 'anime' | 'releases' | 'games' | 'torrents';
  href: string;
  labelKey: 'week' | 'anime' | 'releases' | 'games' | 'torrents';
  icon: typeof CalendarDays;
  match: (pathname: string) => boolean;
  enabled: boolean;
};

export function PlatformShell({ children }: PlatformShellProps) {
  const t = useTranslations('PlatformNav');
  const pathname = usePathname() || '/';
  const [revision, restore] = useState(0);
  useEffect(() => {
    // При возврате между страницами выдачи заново читаем начальные фильтры.
    // Модалки и дни не размонтируют список и не сбрасывают прокрутку.
    function getListKey() {
      const params = new URLSearchParams(location.search);
      for (const key of ['entry', 'game', 'selected', 'tab', 'torrent', 'panel', 'seasonItem', 'date', 'section', 'event']) params.delete(key);
      params.sort();
      return location.pathname + '?' + params;
    }
    const originalPath = location.pathname;
    let key = getListKey();
    const remember = () => { key = getListKey(); };
    const back = () => {
      if (originalPath === location.pathname && getListKey() !== key) restore(n => n + 1);
      remember();
    };
    window.addEventListener('anisync:url', remember);
    window.addEventListener('popstate', back);
    return () => {
      window.removeEventListener('anisync:url', remember);
      window.removeEventListener('popstate', back);
    };
  }, [pathname]);
  const router = useRouter();
  const { user, logout } = useAuth();
  const [searchOpen, setSearchOpen] = useState(false);

  const releasesEnabled = isClientFeatureEnabled('releases');
  const gamesEnabled = isClientFeatureEnabled('games') && Boolean(user?.settings?.igdbEnabled);
  const torrentsEnabled = isClientFeatureEnabled('torrents');

  const allNavItems: NavItem[] = [
    {
      id: 'week',
      href: '/',
      labelKey: 'week',
      icon: CalendarDays,
      match: (p) => p === '/' || p === '',
      enabled: true,
    },
    {
      id: 'anime',
      href: '/anime',
      labelKey: 'anime',
      icon: MonitorPlay,
      match: (p) => p === '/anime' || p.startsWith('/anime/') || p === '/seasons' || p.startsWith('/seasons/'),
      enabled: true,
    },
    {
      id: 'releases',
      href: '/releases/dashboard',
      labelKey: 'releases',
      icon: Clapperboard,
      match: (p) => p === '/releases' || p.startsWith('/releases/'),
      enabled: releasesEnabled,
    },
    {
      id: 'games',
      href: '/games/catalog',
      labelKey: 'games',
      icon: Gamepad2,
      match: (p) => p === '/games' || p.startsWith('/games/'),
      enabled: gamesEnabled,
    },
    {
      id: 'torrents',
      href: '/torrents',
      labelKey: 'torrents',
      icon: ArrowDownToLine,
      match: (p) => p === '/torrents' || p.startsWith('/torrents/'),
      enabled: torrentsEnabled,
    },
  ];
  const navItems = allNavItems.filter((item) => item.enabled);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.code === 'KeyK') {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleLogout = async () => {
    await logout();
    router.push('/login');
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Единая верхняя панель навигации для всех разделов */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
        <div className="mx-auto flex h-[60px] w-[min(1280px,93%)] items-center gap-3 md:h-[72px] md:gap-5">
          {/* Бренд AniSync */}
          <Link
            href="/"
            className="inline-flex min-h-11 shrink-0 items-center gap-2 text-xl font-extrabold tracking-[-0.04em] text-foreground transition-colors hover:text-[var(--iris)] md:mr-3 md:text-2xl"
            aria-label={`AniSync — ${t('week')}`}
          >
            <BrandLogo className="h-8 w-8 md:h-9 md:w-9" />
            <span>AniSync</span>
          </Link>

          {/* Десктопная навигация */}
          <nav
            className="hidden h-full items-center gap-1.5 md:flex"
            aria-label={t('ariaLabel')}
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = item.match(pathname);
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] px-3.5 text-sm font-bold transition-colors',
                    active
                      ? 'bg-accent text-[var(--iris)]'
                      : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                  )}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
                  <span>{t(item.labelKey)}</span>
                </Link>
              );
            })}
          </nav>

          {/* Правая группа: Ctrl+K поиск, уведомления, профиль */}
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label={t('searchAria')}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2.5 rounded-[var(--radius-control)] border border-border bg-card px-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:border-[var(--iris)]/50 hover:text-foreground sm:px-3"
            >
              <Search className="h-4 w-4 shrink-0" aria-hidden />
              <span className="hidden lg:inline">{t('search')}</span>
              <kbd className="ml-5 hidden rounded-[var(--radius-label)] border border-border px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground xl:inline">
                Ctrl K
              </kbd>
            </button>

            {user ? <NotificationsBell /> : null}

            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={t('profile')}
                    className="inline-flex h-11 w-11 items-center justify-center overflow-hidden rounded-full ring-offset-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <UserAvatar
                      username={user.username}
                      email={user.email}
                      avatarUrl={user.avatarUrl}
                      className="h-11 w-11"
                    />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuLabel className="font-normal">
                    <div className="flex flex-col space-y-0.5">
                      <p className="truncate text-sm font-bold">{user.username}</p>
                      <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuItem asChild>
                      <Link href="/profile" className="cursor-pointer">
                        <User className="mr-2 h-4 w-4" />
                        <span>{t('profile')}</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/settings/profile" className="cursor-pointer">
                        <Settings className="mr-2 h-4 w-4" />
                        <span>{t('settings')}</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/settings/appearance" className="cursor-pointer">
                        <Palette className="mr-2 h-4 w-4" />
                        <span>{t('appearance')}</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/settings/notifications" className="cursor-pointer">
                        <Bell className="mr-2 h-4 w-4" />
                        <span>{t('notifications')}</span>
                      </Link>
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={handleLogout}
                    className="cursor-pointer text-destructive focus:text-destructive"
                  >
                    <LogOut className="mr-2 h-4 w-4" />
                    <span>{t('logout')}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button asChild size="sm" className="min-h-11 gap-1.5 font-bold">
                <Link href="/login">
                  <LogIn className="h-4 w-4" />
                  <span>{t('login')}</span>
                </Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Основной контент */}
      <main
        className={cn(
          'min-h-[calc(100vh-4.5rem)]',
          'pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:pb-8',
        )}
      >
        <Fragment key={revision}>{children}</Fragment>
      </main>

      {/* Мобильный нижний таббар (4 раздела, >= 44px, safe-area) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 grid border-t border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85 pb-[env(safe-area-inset-bottom)] md:hidden"
        style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
        aria-label={t('ariaLabel')}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = item.match(pathname);
          return (
            <Link
              key={item.id}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-h-[54px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-bold transition-colors',
                active ? 'text-[var(--iris)]' : 'text-muted-foreground',
              )}
            >
              <Icon className="h-5 w-5 shrink-0" aria-hidden />
              <span className="truncate">{t(item.labelKey)}</span>
            </Link>
          );
        })}
      </nav>

      <GlobalSearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}
