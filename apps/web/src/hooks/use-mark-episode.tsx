'use client';

import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { ToastAction } from '@/components/ui/toast';
import { useToast } from '@/hooks/use-toast';
import { mapLibraryEntryToAnime } from '@/lib/anime-api-mapper';
import type { Anime } from '@/lib/types';
import { usePublishAnime } from './use-anime-entry';

export function useMarkEpisode() {
  const locale = useLocale();
  const t = useTranslations('MyWeek');
  const { toast } = useToast();
  const client = useQueryClient();
  const publish = usePublishAnime();

  const [markingIds, setMarkingIds] = useState<Set<string>>(() => new Set());
  const pendingRef = useRef<Map<string, { anime: Anime; episodes: number; previous: number; silent?: boolean }>>(
    new Map(),
  );
  const runningRef = useRef<Set<string>>(new Set());

  const runForEntry = useCallback(
    async (key: string) => {
      if (runningRef.current.has(key)) return;
      runningRef.current.add(key);
      setMarkingIds((prev) => new Set(prev).add(key));

      try {
        while (pendingRef.current.has(key)) {
          const task = pendingRef.current.get(key)!;
          pendingRef.current.delete(key);
          const { anime, episodes, previous, silent } = task;

          try {
            const response = await fetch(
              anime.userRateId
                ? `/api/user/library/${anime.userRateId}`
                : `/api/user/anime/${anime.id}/episodes`,
              {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(
                  anime.userRateId ? { watchedEpisodes: episodes } : { episodes },
                ),
              },
            );
            if (!response.ok) throw new Error('Failed to save progress');

            if (anime.userRateId) {
              const { entry } = await response.json();
              if (entry) {
                const mapped = mapLibraryEntryToAnime(entry);
                publish(mapped.userRateId || anime.userRateId, mapped);
              }
            } else {
              await Promise.all([
                client.invalidateQueries({ queryKey: ['my-week', 'anime'] }),
                client.invalidateQueries({ queryKey: ['profile', 'collection'] }),
              ]);
            }

            if (!silent) {
              toast({
                title: t('episodeMarked', {
                  title:
                    locale === 'ru' && anime.titleRussian
                      ? anime.titleRussian
                      : anime.titleRomaji || anime.titleRussian,
                  watched: episodes,
                  total: anime.totalEpisodes || '?',
                }),
                action: (
                  <ToastAction
                    altText={t('undo')}
                    onClick={() => {
                      pendingRef.current.set(key, {
                        anime,
                        episodes: previous,
                        previous: episodes,
                        silent: true,
                      });
                      void runForEntry(key);
                    }}
                  >
                    {t('undo')}
                  </ToastAction>
                ),
              });
            }
          } catch {
            toast({
              title:
                locale === 'ru'
                  ? 'Не удалось сохранить прогресс'
                  : 'Could not save progress',
              variant: 'destructive',
              action: (
                <ToastAction
                  altText={locale === 'ru' ? 'Повторить' : 'Retry'}
                  onClick={() => {
                    pendingRef.current.set(key, task);
                    void runForEntry(key);
                  }}
                >
                  {locale === 'ru' ? 'Повторить' : 'Retry'}
                </ToastAction>
              ),
            });
          }
        }
      } finally {
        runningRef.current.delete(key);
        setMarkingIds((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [client, locale, publish, t, toast],
  );

  const handleMarkEpisode = useCallback(
    (anime: Anime, episodes: number, previous: number) => {
      const key = String(anime.id);
      pendingRef.current.set(key, { anime, episodes, previous });
      void runForEntry(key);
    },
    [runForEntry],
  );

  // Сохраняем совместимость со старым полем `markingId` (первый активный ID) + добавим `isMarking`
  const markingId = markingIds.size > 0 ? Array.from(markingIds)[0] : null;
  const isMarking = useCallback((id: string | number) => markingIds.has(String(id)), [markingIds]);

  return { handleMarkEpisode, markingId, isMarking };
}
