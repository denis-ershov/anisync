'use client';

import {
  Bell,
  Database,
  KeyRound,
  Layers,
  Lock,
  Palette,
  User,
} from 'lucide-react';

import { Link, usePathname, useRouter } from '@/navigation';
import { cn } from '@/lib/utils';

export type SettingsNavIconKey =
  | 'profile'
  | 'account'
  | 'appearance'
  | 'notifications'
  | 'integrations'
  | 'apiKeys'
  | 'adminImport';

const NAV_ICONS: Record<SettingsNavIconKey, React.ComponentType<{ className?: string }>> = {
  profile: User,
  account: Lock,
  appearance: Palette,
  notifications: Bell,
  integrations: Layers,
  apiKeys: KeyRound,
  adminImport: Database,
};

interface SidebarNavProps extends React.HTMLAttributes<HTMLElement> {
  items: {
    href: string;
    title: string;
    iconKey?: SettingsNavIconKey;
  }[];
}

export function SidebarNav({ className, items, ...props }: SidebarNavProps) {
  const pathname = usePathname();
  const router = useRouter();

  return (
    <div className={cn('w-full', className)}>
      {/* Мобильный селект раздела (как в демо) */}
      <div className="lg:hidden">
        <select
          aria-label="Раздел настроек"
          value={items.find((item) => item.href === pathname)?.href ?? items[0]?.href ?? ''}
          onChange={(event) => {
            if (event.target.value) {
              router.push(event.target.value);
            }
          }}
          className="min-h-11 w-full rounded-[var(--radius-control)] border border-border bg-card px-3.5 text-sm font-bold text-foreground focus:border-[var(--iris)] focus:outline-none"
        >
          {items.map((item) => (
            <option key={item.href} value={item.href}>
              {item.title}
            </option>
          ))}
        </select>
      </div>

      {/* Десктопное вертикальное меню с иконками как в демо */}
      <nav className="hidden lg:flex lg:flex-col lg:gap-1" {...props}>
        {items.map((item) => {
          const active = pathname === item.href;
          const Icon = item.iconKey ? NAV_ICONS[item.iconKey] : null;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-h-11 items-center gap-2.5 rounded-[var(--radius-control)] px-3.5 text-sm font-bold transition-colors',
                active
                  ? 'bg-accent text-[var(--iris)]'
                  : 'text-muted-foreground hover:bg-card hover:text-foreground',
              )}
            >
              {Icon ? <Icon className="h-4 w-4 shrink-0" aria-hidden /> : null}
              <span>{item.title}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
