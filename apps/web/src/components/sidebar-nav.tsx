'use client';

import { usePathname, useRouter, Link } from '@/navigation';
import { cn } from '@/lib/utils';

interface SidebarNavProps extends React.HTMLAttributes<HTMLElement> {
  items: {
    href: string;
    title: string;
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

      {/* Десктопное вертикальное меню */}
      <nav className="hidden lg:flex lg:flex-col lg:gap-1" {...props}>
        {items.map((item) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-h-11 items-center rounded-[var(--radius-control)] px-3.5 text-sm font-bold transition-colors',
                active
                  ? 'bg-accent text-[var(--iris)]'
                  : 'text-muted-foreground hover:bg-card hover:text-foreground',
              )}
            >
              {item.title}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
