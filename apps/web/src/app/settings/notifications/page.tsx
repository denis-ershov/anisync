'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';

import { TelegramPreview } from '@/components/telegram-preview';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import {
  normalizeProgressScale,
  normalizeTelegramStyle,
  type TelegramCanonicalStyle,
  type TelegramProgressScale,
} from '@/lib/integrations/telegram/types';
import type { NotificationPreferences } from '@/lib/types';

export default function NotificationsSettingsPage() {
  const t = useTranslations('SettingsNotifications');
  const locale = useLocale();
  const ru = locale === 'ru';
  const { toast } = useToast();

  const [prefs, setPrefs] = useState<NotificationPreferences>({
    inApp: true,
    telegram: false,
    email: false,
    telegramChatId: '',
    telegramStyle: 'cinematic',
    telegramProgressScale: 'auto',
    telegramShowMedia: true,
    telegramShowDescription: true,
  });
  const [savedChat, setSavedChat] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const response = await fetch('/api/user/settings');
      if (!response.ok) {
        throw new Error('Failed to load');
      }
      const data = await response.json();
      const np = data.settings?.notificationPreferences ?? {};
      setSavedChat(np.telegram ? np.telegramChatId?.trim() || '' : '');
      setPrefs({
        inApp: np.inApp ?? true,
        telegram: np.telegram ?? false,
        email: np.email ?? false,
        telegramChatId: np.telegramChatId ?? '',
        telegramStyle: normalizeTelegramStyle(np.telegramStyle),
        telegramProgressScale: normalizeProgressScale(np.telegramProgressScale),
        anime: np.anime ?? true,
        releases: np.releases ?? true,
        torrents: np.torrents ?? true,
        telegramShowMedia: np.telegramShowMedia ?? true,
        telegramShowDescription: np.telegramShowDescription ?? true,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t('loadError'),
        description: t('loadErrorDescription'),
      });
    } finally {
      setIsLoading(false);
    }
  }, [t, toast]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  async function saveSettings() {
    setIsSaving(true);
    try {
      const chatId = (prefs.telegramChatId || '').trim() || null;
      const response = await fetch('/api/user/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notificationPreferences: {
            anime: prefs.anime ?? true,
            releases: prefs.releases ?? true,
            torrents: prefs.torrents ?? true,
            inApp: prefs.inApp ?? true,
            telegram: Boolean(prefs.telegram && chatId),
            email: prefs.email ?? false,
            telegramChatId: chatId,
            telegramStyle: normalizeTelegramStyle(prefs.telegramStyle),
            telegramProgressScale: normalizeProgressScale(prefs.telegramProgressScale),
            telegramShowMedia: prefs.telegramShowMedia ?? true,
            telegramShowDescription: prefs.telegramShowDescription ?? true,
          },
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to save');
      }

      const result = await response.json();
      const np = result.settings?.notificationPreferences ?? {};
      setSavedChat(np.telegram ? np.telegramChatId?.trim() || '' : '');
      setPrefs({
        inApp: np.inApp ?? true,
        telegram: np.telegram ?? false,
        email: np.email ?? false,
        telegramChatId: np.telegramChatId ?? '',
        telegramStyle: normalizeTelegramStyle(np.telegramStyle),
        telegramProgressScale: normalizeProgressScale(np.telegramProgressScale),
        anime: np.anime ?? true,
        releases: np.releases ?? true,
        torrents: np.torrents ?? true,
        telegramShowMedia: np.telegramShowMedia ?? true,
        telegramShowDescription: np.telegramShowDescription ?? true,
      });

      toast({
        title: t('saved'),
        description: t('savedDescription'),
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t('saveError'),
        description: t('saveErrorDescription'),
      });
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading) {
    return (
      <div role="status" aria-label={t('loading')} className="space-y-4">
        {[1, 2, 3].map((key) => (
          <div key={key} className="h-32 rounded-md bg-muted motion-safe:animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">{t('title')}</h2>
        <p className="text-muted-foreground">{t('description')}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('channelsTitle')}</CardTitle>
          <CardDescription>{t('channelsDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 px-3 sm:px-6">
          <div className="flex min-h-11 items-center justify-between gap-4">
            <div className="space-y-0.5">
              <Label htmlFor="in-app">{t('inApp')}</Label>
              <p className="text-sm text-muted-foreground">{t('inAppDescription')}</p>
            </div>
            <Switch
              id="in-app"
              checked={Boolean(prefs.inApp)}
              onCheckedChange={(checked) => setPrefs((prev) => ({ ...prev, inApp: checked }))}
            />
          </div>

          <div id="telegram" className="flex min-h-11 scroll-mt-20 items-center justify-between gap-4">
            <div className="space-y-0.5">
              <Label htmlFor="telegram-enabled">{t('telegram')}</Label>
              <p className="text-sm text-muted-foreground">{t('telegramDescription')}</p>
            </div>
            <Switch
              id="telegram-enabled"
              checked={Boolean(prefs.telegram)}
              onCheckedChange={(checked) => setPrefs((prev) => ({ ...prev, telegram: checked }))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="telegram-chat-id">{t('telegramChatId')}</Label>
            <Input
              id="telegram-chat-id"
              className="min-h-11"
              inputMode="numeric"
              autoComplete="off"
              placeholder={t('telegramChatIdPlaceholder')}
              value={prefs.telegramChatId ?? ''}
              onChange={(event) =>
                setPrefs((prev) => ({ ...prev, telegramChatId: event.target.value }))
              }
            />
            <p className="text-sm text-muted-foreground">{t('telegramChatIdHint')}</p>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-bold">
              {ru ? 'Типы событий' : 'Event types'}
            </legend>
            {(['anime', 'releases', 'torrents'] as const).map((key, i) => (
              <div key={key} className="flex min-h-11 items-center justify-between">
                <Label htmlFor={'event-' + key}>
                  {(ru ? ['Аниме', 'Релизы', 'Торренты'] : ['Anime', 'Releases', 'Torrents'])[i]}
                </Label>
                <Switch
                  id={'event-' + key}
                  checked={prefs[key] !== false}
                  onCheckedChange={(checked) => setPrefs((prev) => ({ ...prev, [key]: checked }))}
                />
              </div>
            ))}
          </fieldset>

          <div className="space-y-4 rounded-[var(--radius-panel)] border border-border bg-muted/30 p-3 sm:p-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="telegram-style">
                  {ru ? 'Вариант оформления Telegram' : 'Telegram message variant'}
                </Label>
                <Select
                  value={normalizeTelegramStyle(prefs.telegramStyle)}
                  onValueChange={(value) =>
                    setPrefs((prev) => ({
                      ...prev,
                      telegramStyle: value as TelegramCanonicalStyle,
                    }))
                  }
                >
                  <SelectTrigger
                    id="telegram-style"
                    className="h-auto min-h-11 min-w-0 text-left [&>span]:whitespace-normal"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cinematic">
                      {ru
                        ? 'A · Cinematic — обложка с подписью и цветная шкала'
                        : 'A · Cinematic — cover caption & color scale'}
                    </SelectItem>
                    <SelectItem value="editorial">
                      {ru
                        ? 'B · Editorial — типографика, разделители и рамки'
                        : 'B · Editorial — typography, dividers & borders'}
                    </SelectItem>
                    <SelectItem value="dense">
                      {ru
                        ? 'C · Dense — компактная сводка и числовой прогресс'
                        : 'C · Dense — compact summary & numeric progress'}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="telegram-progress-scale">
                  {ru ? 'Шкала прогресса серий' : 'Episode progress scale'}
                </Label>
                <Select
                  value={normalizeProgressScale(prefs.telegramProgressScale)}
                  onValueChange={(value) =>
                    setPrefs((prev) => ({
                      ...prev,
                      telegramProgressScale: value as TelegramProgressScale,
                    }))
                  }
                >
                  <SelectTrigger
                    id="telegram-progress-scale"
                    className="h-auto min-h-11 min-w-0 text-left [&>span]:whitespace-normal"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">
                      {ru
                        ? 'Авто по варианту (A: цвет, B: моно, C: числа)'
                        : 'Auto by variant (A: color, B: mono, C: numbers)'}
                    </SelectItem>
                    <SelectItem value="color">
                      {ru ? 'Цветная шкала (🟦🟩⬜)' : 'Color scale (🟦🟩⬜)'}
                    </SelectItem>
                    <SelectItem value="mono">
                      {ru ? 'Минималистичная (▰▰▱)' : 'Minimalist (▰▰▱)'}
                    </SelectItem>
                    <SelectItem value="line">
                      {ru ? 'Типографическая (━━┄)' : 'Typographic (━━┄)'}
                    </SelectItem>
                    <SelectItem value="numbers">
                      {ru ? 'Только числа (таблица)' : 'Numbers only (table)'}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex min-h-11 items-center justify-between gap-4">
              <Label htmlFor="telegram-show-media">
                {ru ? 'Показывать обложку (оригинальный backdrop / постер)' : 'Show cover artwork (original backdrop / poster)'}
              </Label>
              <Switch
                id="telegram-show-media"
                checked={prefs.telegramShowMedia !== false}
                onCheckedChange={(checked) =>
                  setPrefs((prev) => ({ ...prev, telegramShowMedia: checked }))
                }
              />
            </div>

            <div className="flex min-h-11 items-center justify-between gap-4">
              <Label htmlFor="telegram-show-desc">
                {ru ? 'Показывать описание сюжета' : 'Show plot description'}
              </Label>
              <Switch
                id="telegram-show-desc"
                checked={prefs.telegramShowDescription !== false}
                onCheckedChange={(checked) =>
                  setPrefs((prev) => ({ ...prev, telegramShowDescription: checked }))
                }
              />
            </div>

            <TelegramPreview
              prefs={prefs}
              canSend={Boolean(
                prefs.telegram && savedChat && savedChat === prefs.telegramChatId?.trim(),
              )}
              onSelectStyle={(style) =>
                setPrefs((prev) => ({ ...prev, telegramStyle: style }))
              }
            />
          </div>

          <Button
            type="button"
            className="min-h-11 cursor-pointer"
            disabled={isSaving}
            onClick={() => void saveSettings()}
          >
            {isSaving ? t('saving') : t('save')}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
