'use client';

import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import {
  APP_FONT_OPTIONS,
  useAppTheme,
  type AppFontFamily,
  type AppThemeMode,
} from '@/components/providers/theme-provider';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { DEFAULT_TIMEZONE, TIMEZONE_OPTIONS } from '@/lib/timezone';
import { cn } from '@/lib/utils';
import { useRouter } from '@/navigation';

interface AppearanceSettings {
  theme: 'light' | 'dark';
  language: 'en' | 'ru';
  timezone: string;
}

export default function AppearancePage() {
  const t = useTranslations('Appearance');
  const locale = useLocale();
  const router = useRouter();
  const { toast } = useToast();
  const { user, updateUser, checkAuth } = useAuth();
  const { theme: activeTheme, setTheme: applyAppTheme, font: activeFont, setFont: applyAppFont } =
    useAppTheme();

  const [settings, setSettings] = useState<AppearanceSettings>({
    theme: 'dark',
    language: locale === 'ru' ? 'ru' : 'en',
    timezone: DEFAULT_TIMEZONE,
  });
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch('/api/auth/me');
        if (response.ok) {
          const data = await response.json();
          if (data.user?.settings) {
            setSettings({
              theme: data.user.settings.theme ?? 'dark',
              language: data.user.settings.language ?? (locale === 'ru' ? 'ru' : 'en'),
              timezone: data.user.settings.timezone ?? DEFAULT_TIMEZONE,
            });
          }
        }
      } catch (error) {
        console.error('Failed to fetch user settings:', error);
      } finally {
        setIsLoading(false);
      }
    })();
  }, [locale]);

  const updateSettings = async (newSettings: Partial<AppearanceSettings>) => {
    try {
      const response = await fetch('/api/user/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSettings),
      });

      if (response.ok) {
        const result = await response.json();
        setSettings((prev) => ({ ...prev, ...newSettings }));
        if (result.settings && user) {
          updateUser({
            ...user,
            settings: {
              ...user.settings,
              ...result.settings,
              createdAt:
                typeof result.settings.createdAt === 'string'
                  ? result.settings.createdAt
                  : user.settings.createdAt,
              updatedAt:
                typeof result.settings.updatedAt === 'string'
                  ? result.settings.updatedAt
                  : new Date().toISOString(),
            },
          });
        } else {
          await checkAuth();
        }
        toast({
          title: t('settingsUpdated'),
          description: t('settingsUpdatedDescription'),
        });
      } else {
        throw new Error('Failed to update settings');
      }
    } catch {
      toast({
        variant: 'destructive',
        title: t('updateError'),
        description: t('updateErrorDescription'),
      });
    }
  };

  const handleThemeSelect = (mode: AppThemeMode) => {
    applyAppTheme(mode);
    if (mode === 'dark' || mode === 'light') {
      void updateSettings({ theme: mode });
    }
  };

  const handleFontSelect = (fontId: AppFontFamily) => {
    applyAppFont(fontId);
    toast({
      title: locale === 'ru' ? 'Шрифт применён' : 'Font updated',
      description: APP_FONT_OPTIONS.find((f) => f.id === fontId)?.label,
    });
  };

  const handleLanguageChange = async (language: 'en' | 'ru') => {
    await updateSettings({ language });
    await fetch('/api/locale', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale: language }),
    }).catch(() => {});
    router.refresh();
  };

  const handleTimezoneChange = (timezone: string) => {
    void updateSettings({ timezone });
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="anisync-bone h-44 w-full" />
        <div className="anisync-bone h-56 w-full" />
        <div className="anisync-bone h-40 w-full" />
      </div>
    );
  }

  const themeCards: Array<{ id: AppThemeMode; label: string; sampleClass: string }> = [
    {
      id: 'dark',
      label: locale === 'ru' ? 'Тёмная' : 'Dark',
      sampleClass: 'bg-[#101016]',
    },
    {
      id: 'light',
      label: locale === 'ru' ? 'Светлая' : 'Light',
      sampleClass: 'bg-[#faf9ff]',
    },
    {
      id: 'system',
      label: locale === 'ru' ? 'Системная' : 'System',
      sampleClass: 'bg-[linear-gradient(115deg,#161620_50%,#eeeef8_50%)]',
    },
  ];

  return (
    <div className="space-y-5">
      {/* Тема оформления */}
      <section className="rounded-[var(--radius-panel)] border border-border bg-card p-5 sm:p-7">
        <h2 className="text-xl font-extrabold tracking-tight">{t('Theme.title')}</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">{t('Theme.description')}</p>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {themeCards.map((card) => {
            const active = activeTheme === card.id;
            return (
              <button
                key={card.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleThemeSelect(card.id)}
                className={cn(
                  'flex flex-col items-start gap-3 rounded-[var(--radius-control)] border p-3 text-left transition-colors',
                  active
                    ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
                    : 'border-border bg-background/50 hover:border-[var(--iris)]/50',
                )}
              >
                <span
                  className={cn(
                    'block w-full rounded-[var(--radius-label)] border border-border/60 p-3',
                    card.sampleClass,
                  )}
                >
                  <i className="mb-1.5 block h-2 w-2/5 rounded-[var(--radius-label)] bg-[#a390fb]" />
                  <i
                    className={cn(
                      'mb-1.5 block h-2 w-3/4 rounded-[var(--radius-label)]',
                      card.id === 'light' ? 'bg-[#d6d3e2]' : 'bg-[#46405a]',
                    )}
                  />
                  <i
                    className={cn(
                      'block h-2 w-3/5 rounded-[var(--radius-label)]',
                      card.id === 'light' ? 'bg-[#d6d3e2]' : 'bg-[#46405a]',
                    )}
                  />
                </span>
                <span className="flex w-full items-center justify-between text-sm font-bold">
                  <span>{card.label}</span>
                  {active ? <Check className="h-4 w-4" aria-hidden /> : null}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Выбор шрифта */}
      <section className="rounded-[var(--radius-panel)] border border-border bg-card p-5 sm:p-7">
        <h2 className="text-xl font-extrabold tracking-tight">
          {locale === 'ru' ? 'Шрифт интерфейса' : 'Interface Font'}
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {locale === 'ru'
            ? 'Выберите гарнитуру для всех заголовков, карточек и списков. Применяется мгновенно.'
            : 'Choose a typeface for headings, cards, and lists. Applied immediately.'}
        </p>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {APP_FONT_OPTIONS.map((opt) => {
            const active = activeFont === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleFontSelect(opt.id)}
                style={{ fontFamily: opt.cssFamily }}
                className={cn(
                  'flex min-h-[76px] flex-col items-start justify-between gap-1.5 rounded-[var(--radius-control)] border p-3.5 text-left transition-colors',
                  active
                    ? 'border-[var(--iris)] bg-accent'
                    : 'border-border bg-background/50 hover:border-[var(--iris)]/50',
                )}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className={cn('text-base font-extrabold', active && 'text-[var(--iris)]')}>
                    {opt.label}
                  </span>
                  {active ? <Check className="h-4 w-4 text-[var(--iris)]" aria-hidden /> : null}
                </div>
                <span className="text-xs text-muted-foreground">{opt.sample}</span>
                <span className="text-sm font-semibold text-foreground/90">
                  Аа Бб Вв · AniSync 2027 · 08 / 12
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Язык и часовой пояс */}
      <section className="rounded-[var(--radius-panel)] border border-border bg-card p-5 sm:p-7">
        <h2 className="text-xl font-extrabold tracking-tight">
          {locale === 'ru' ? 'Язык и часовой пояс' : 'Language & Timezone'}
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">{t('Language.description')}</p>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="appearance-lang">{t('Language.title')}</Label>
            <Select
              value={settings.language}
              onValueChange={(value) => void handleLanguageChange(value as 'en' | 'ru')}
            >
              <SelectTrigger id="appearance-lang" className="min-h-11 bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ru">Русский</SelectItem>
                <SelectItem value="en">English</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="appearance-tz">{t('Timezone.title')}</Label>
            <Select value={settings.timezone} onValueChange={handleTimezoneChange}>
              <SelectTrigger id="appearance-tz" className="min-h-11 bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIMEZONE_OPTIONS.map((tz) => (
                  <SelectItem key={tz.value} value={tz.value}>
                    {tz.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </section>
    </div>
  );
}
