'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowUpRight, Camera, Loader2, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { UserAvatar } from '@/components/user-avatar';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/auth-context';
import { toast } from '@/hooks/use-toast';

const profileFormSchema = z.object({
  username: z
    .string()
    .min(2, { message: 'Username must be at least 2 characters.' })
    .max(30, { message: 'Username must not be longer than 30 characters.' }),
  email: z.string().min(1, { message: 'Please select an email to display.' }).email(),
  bio: z.string().max(160).min(4),
});

type ProfileFormValues = z.infer<typeof profileFormSchema>;

async function compressAvatarFile(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Canvas is not supported');
  }

  // Центрированный квадратный кроп (object-cover)
  const minSide = Math.min(bitmap.width, bitmap.height);
  const sx = Math.floor((bitmap.width - minSide) / 2);
  const sy = Math.floor((bitmap.height - minSide) / 2);
  ctx.drawImage(bitmap, sx, sy, minSide, minSide, 0, 0, size, size);
  bitmap.close();

  const tryEncode = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

  const webp = await tryEncode('image/webp', 0.86);
  if (webp && webp.size > 0 && webp.size <= 250 * 1024) {
    return webp;
  }
  const jpeg = await tryEncode('image/jpeg', 0.85);
  if (jpeg && jpeg.size > 0) {
    return jpeg;
  }
  throw new Error('Failed to encode avatar image');
}

export default function ProfileForm() {
  const t = useTranslations('SettingsProfile');
  const locale = useLocale();
  const { user, updateUser } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: {
      username: user?.username || '',
      email: user?.email || '',
      bio: user?.bio || '',
    },
    mode: 'onChange',
  });

  useEffect(() => {
    if (user) {
      form.reset({
        username: user.username,
        email: user.email,
        bio: user.bio || '',
      });
    }
  }, [user, form]);

  async function onSubmit(data: ProfileFormValues) {
    setIsLoading(true);
    try {
      const response = await fetch('/api/user/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });

      if (response.ok) {
        const result = await response.json();
        updateUser({ ...user!, ...result.user });
        toast({
          title: t('profileUpdated'),
          description: t('profileUpdatedDescription'),
        });
      } else {
        throw new Error('Failed to update profile');
      }
    } catch {
      toast({
        variant: 'destructive',
        title: t('updateError'),
        description: t('updateErrorDescription'),
      });
    } finally {
      setIsLoading(false);
    }
  }

  async function handleAvatarChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !user) return;

    if (file.size > 5 * 1024 * 1024) {
      toast({
        variant: 'destructive',
        title: t('avatar.errorTitle'),
        description: t('avatar.tooLarge'),
      });
      return;
    }

    setAvatarBusy(true);
    try {
      const compressed = await compressAvatarFile(file);
      const formData = new FormData();
      formData.append('avatar', compressed, compressed.type === 'image/webp' ? 'avatar.webp' : 'avatar.jpg');

      const response = await fetch('/api/user/profile/avatar', {
        method: 'POST',
        body: formData,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || t('avatar.errorDescription'));
      }

      updateUser({ ...user, avatarUrl: data.avatarUrl ?? null });
      toast({
        title: t('avatar.updatedTitle'),
        description: t('avatar.updatedDescription'),
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('avatar.errorTitle'),
        description: err instanceof Error ? err.message : t('avatar.errorDescription'),
      });
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleAvatarDelete() {
    if (!user) return;
    setAvatarBusy(true);
    try {
      const response = await fetch('/api/user/profile/avatar', { method: 'DELETE' });
      if (!response.ok) {
        throw new Error(t('avatar.errorDescription'));
      }
      updateUser({ ...user, avatarUrl: null });
      toast({
        title: t('avatar.removedTitle'),
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t('avatar.errorTitle'),
        description: t('avatar.errorDescription'),
      });
    } finally {
      setAvatarBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-[var(--radius-panel)] border border-border bg-card p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">
              {locale === 'ru' ? 'Данные профиля' : 'Profile details'}
            </h2>
          </div>
          <Link
            href="/profile"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--radius-control)] bg-accent px-3.5 text-xs font-bold text-[var(--iris)] transition-colors hover:bg-accent/80"
          >
            <span>{locale === 'ru' ? 'Открыть профиль' : 'Open profile'}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </div>

        {/* Фото профиля */}
        <div className="mb-6 flex flex-wrap items-center gap-4 rounded-[var(--radius-control)] border border-border bg-muted/25 p-4">
          <UserAvatar
            username={user?.username}
            email={user?.email}
            avatarUrl={user?.avatarUrl}
            className="h-16 w-16 border border-border"
            fallbackClassName="text-xl"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="text-sm font-extrabold">{t('avatar.title')}</div>
            <p className="text-xs text-muted-foreground">{t('avatar.hint')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handleAvatarChange}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-10 font-bold"
              disabled={avatarBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              {avatarBusy ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Camera className="mr-1.5 h-4 w-4" />
              )}
              {t('avatar.upload')}
            </Button>
            {user?.avatarUrl ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-10 font-bold text-destructive hover:text-destructive"
                disabled={avatarBusy}
                onClick={handleAvatarDelete}
              >
                <Trash2 className="mr-1.5 h-4 w-4" />
                {t('avatar.remove')}
              </Button>
            ) : null}
          </div>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            <FormField
              control={form.control}
              name="username"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('username.label')}</FormLabel>
                  <FormControl>
                    <Input className="min-h-11" placeholder={t('username.placeholder')} {...field} />
                  </FormControl>
                  <FormDescription>{t('username.description')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('email.label')}</FormLabel>
                  <FormControl>
                    <Input className="min-h-11" placeholder={t('email.placeholder')} {...field} />
                  </FormControl>
                  <FormDescription>{t('email.description')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="bio"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('bio.label')}</FormLabel>
                  <FormControl>
                    <Textarea className="min-h-[100px]" placeholder={t('bio.placeholder')} {...field} />
                  </FormControl>
                  <FormDescription>{t('bio.description')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" className="min-h-11 font-bold" disabled={isLoading}>
              {isLoading ? t('updating') : t('submitButton')}
            </Button>
          </form>
        </Form>
      </section>
    </div>
  );
}
