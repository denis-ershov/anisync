'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { useRouter } from '@/navigation';

export default function AccountPage() {
  const locale = useLocale();
  const t = useTranslations('SettingsAccount');
  const { toast } = useToast();
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handlePasswordSave = async () => {
    setIsSubmitting(true);
    try {
      const response = await fetch('/api/user/account/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });

      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Failed to update password');
      }

      toast({
        title: t('Password.saveButton'),
        description: t('Password.description'),
      });
      router.push('/login');
    } catch (error) {
      toast({
        variant: 'destructive',
        title: t('title'),
        description: error instanceof Error ? error.message : 'Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const response = await fetch('/api/user/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: deletePassword }),
      });

      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Failed to delete account');
      }

      router.push('/register');
    } catch (error) {
      toast({
        variant: 'destructive',
        title: t('DeleteAccount.title'),
        description: error instanceof Error ? error.message : 'Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-[var(--radius-panel)] border border-border bg-card p-6 space-y-5">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight">{t('Password.title')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('Password.description')}</p>
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="current-password">{t('Password.current')}</Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              className="min-h-11"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-password">{t('Password.new')}</Label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              className="min-h-11"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm-password">{t('Password.confirm')}</Label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              className="min-h-11"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </div>
        </div>

        <Button className="min-h-11 font-bold" disabled={isSubmitting} onClick={handlePasswordSave}>
          {t('Password.saveButton')}
        </Button>
      </section>

      <section className="rounded-[var(--radius-panel)] border border-destructive/50 bg-card p-6 space-y-5">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight text-destructive">
            {t('DeleteAccount.title')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('DeleteAccount.description')}</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="delete-password">{t('Password.current')}</Label>
          <Input
            id="delete-password"
            type="password"
            autoComplete="current-password"
            className="min-h-11"
            value={deletePassword}
            onChange={(event) => setDeletePassword(event.target.value)}
          />
        </div>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" className="min-h-11 font-bold" disabled={!deletePassword || isSubmitting}>
              {t('DeleteAccount.deleteButton')}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('DeleteAccount.title')}?</AlertDialogTitle>
              <AlertDialogDescription>{t('DeleteAccount.description')}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="min-h-11">{locale === 'ru' ? 'Отмена' : 'Cancel'}</AlertDialogCancel>
              <AlertDialogAction className="min-h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={!deletePassword || isSubmitting} onClick={handleDeleteAccount}>
                {t('DeleteAccount.deleteButton')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </section>
    </div>
  );
}
