import { PlatformShell } from "@/components/platform-shell";
import { SidebarNav } from "@/components/sidebar-nav";
import { getTranslations } from "next-intl/server";

const sidebarNavItems = [
  {
    title: "profile",
    href: "/settings/profile",
  },
  {
    title: "account",
    href: "/settings/account",
  },
  {
    title: "appearance",
    href: "/settings/appearance",
  },
  {
    title: "notifications",
    href: "/settings/notifications",
  },
  {
    title: "integrations",
    href: "/settings/integrations",
  },
  {
    title: "apiKeys",
    href: "/settings/api-keys",
  },
  {
    title: "adminImport",
    href: "/settings/admin/import",
    adminOnly: true,
    legacyImport: true,
  },
];

function isLegacyOntrashImportEnabled() {
  const raw = process.env.LEGACY_ONTRASH_IMPORT_ENABLED;
  if (!raw) {
    return false;
  }
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

interface SettingsLayoutProps {
  children: React.ReactNode;
}

export default async function SettingsLayout({ children }: SettingsLayoutProps) {
  const t = await getTranslations('SettingsLayout');
  const { requireCurrentUser } = await import('@/lib/api/auth');
  const user = await requireCurrentUser();
  const isAdmin = user?.role === 'admin';
  const legacyImportEnabled = isLegacyOntrashImportEnabled();

  const translatedNavItems = sidebarNavItems
    .filter((item) => {
      if ('legacyImport' in item && item.legacyImport && !legacyImportEnabled) {
        return false;
      }
      if ('adminOnly' in item && item.adminOnly && !isAdmin) {
        return false;
      }
      return true;
    })
    .map((item) => ({
      href: item.href,
      iconKey: item.title as 'profile' | 'account' | 'appearance' | 'notifications' | 'integrations' | 'apiKeys' | 'adminImport',
      title: t(`nav.${item.title}` as 'profile' | 'account' | 'appearance' | 'notifications' | 'integrations' | 'apiKeys' | 'adminImport'),
    }));

  return (
    <PlatformShell>
      <div className="mx-auto w-[min(1280px,93%)] py-6">
        <div className="mb-6 space-y-1">
          <h1 className="text-2xl font-extrabold tracking-[-0.04em] sm:text-3xl">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">{t('description')}</p>
        </div>
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-[235px_minmax(0,820px)]">
          <aside className="lg:sticky lg:top-24 lg:self-start">
            <SidebarNav items={translatedNavItems} />
          </aside>
          <div className="min-w-0 flex-1">{children}</div>
        </div>
      </div>
    </PlatformShell>
  );
}
