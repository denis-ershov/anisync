'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { ToastAction } from '@/components/ui/toast';
import { useToast } from '@/hooks/use-toast';
import type { Anime } from '@/lib/types';

export function useMarkEpisode() {
  const locale = useLocale();
  const t = useTranslations('MyWeek');
  const { toast } = useToast();
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: async ({ anime, episodes }: { anime: Anime; episodes: number }) => {
      const response = await fetch(`/api/user/anime/${anime.id}/episodes`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ episodes }),
      });
      if (!response.ok) throw new Error('Не удалось сохранить прогресс');
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['my-week', 'anime'] }),
        client.invalidateQueries({ queryKey: ['profile', 'collection'] }),
      ]);
    },
    onError: () => toast({
      title: locale === 'ru' ? 'Не удалось сохранить прогресс' : 'Could not save progress',
      variant: 'destructive',
    }),
  });
  const handleMarkEpisode = (anime: Anime, episodes: number, previous: number) => {
    if (mutation.isPending) return;
    mutation.mutate({ anime, episodes }, {
      onSuccess: () => toast({
        title: t('episodeMarked', {
          title: locale === 'ru' && anime.titleRussian ? anime.titleRussian : anime.titleRomaji || anime.titleRussian,
          watched: episodes,
          total: anime.totalEpisodes || '?',
        }),
        action: <ToastAction altText={t('undo')} onClick={() => mutation.mutate({ anime, episodes: previous })}>
          {t('undo')}
        </ToastAction>,
      }),
    });
  };
  return { handleMarkEpisode, markingId: mutation.isPending ? String(mutation.variables.anime.id) : null };
}
