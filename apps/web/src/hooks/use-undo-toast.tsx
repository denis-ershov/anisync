'use client';

import { useTranslations } from 'next-intl';
import { ToastAction } from '@/components/ui/toast';
import { useToast } from '@/hooks/use-toast';

export function useUndoToast() {
  const { toast } = useToast();
  const undo = useTranslations('MyWeek')('undo');
  return (title: string, revert: () => Promise<void>, failure: string) => {
    toast({
      title,
      action: <ToastAction altText={undo} onClick={() => {
        void revert().catch(() => toast({ title: failure, variant: 'destructive' }));
      }}>{undo}</ToastAction>,
    });
  };
}
