'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowUpRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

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

export default function ProfileForm() {
  const t = useTranslations('SettingsProfile');
  const locale = useLocale();
  const { user, updateUser } = useAuth();
  const [isLoading, setIsLoading] = useState(false);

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
