'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { mapLibraryEntryToAnime } from '@/lib/anime-api-mapper';
import type { Anime } from '@/lib/types';
import { readEntryId } from '@/lib/ui/url-query';
import { useUrlDetail } from './use-url-query-sync';

/**
 * Управляет открытием записи аниме через `?entry=<userRateId>`.
 * - По возможности берёт актуальный объект из `liveItems` (список страницы / кеш).
 * - Если запись выпала из фильтра после смены статуса, удерживает подтверждённый `snapshot` до закрытия.
 * - При прямом переходе по ссылке вне загруженного списка подгружает запись через `/api/user/library/:id`.
 * - Очищает невалидный или недоступный параметр через `replaceState`, не ломая фон.
 */
export function useAnimeEntry(liveItems?: readonly Anime[]) {
  const [raw, select, clearInvalid] = useUrlDetail('entry');
  const id = readEntryId(raw);
  const [snapshot, setSnapshot] = useState<Anime | null>(null);

  useEffect(() => {
    if (raw && id === null) {
      clearInvalid();
    }
  }, [raw, id, clearInvalid]);

  const fromLive = useMemo(() => {
    if (!id || !liveItems?.length) return null;
    return liveItems.find((item) => item.userRateId === raw) ?? null;
  }, [id, liveItems, raw]);

  // Синхронизируем снимок с актуальным списком, чтобы быстрый +1 или правка обновляли и открытую модалку.
  useEffect(() => {
    if (fromLive) {
      setSnapshot(fromLive);
    }
  }, [fromLive]);

  const current = id
    ? fromLive ?? (snapshot?.userRateId === raw ? snapshot : null)
    : null;
  const loaded = Boolean(current);

  useEffect(() => {
    if (!id || loaded) return;
    const controller = new AbortController();
    void fetch('/api/user/library/' + id, { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if (response.status === 404 || response.status === 403) {
          clearInvalid();
          return;
        }
        if (!response.ok) return;
        const data = await response.json();
        if (data.entry && !controller.signal.aborted) {
          setSnapshot(mapLibraryEntryToAnime(data.entry));
        }
      })
      .catch(() => {
        /* Оставляем доступным список на фоне. */
      });
    return () => controller.abort();
  }, [id, loaded, clearInvalid]);

  const open = useCallback(
    (item: Anime | null) => {
      if (item) {
        setSnapshot(item);
        select(item.userRateId || null);
      } else {
        select(null);
      }
    },
    [select],
  );

  return [current, open, setSnapshot] as const;
}

export function usePublishAnime() {
  const client = useQueryClient();
  return useCallback(
    (id: string, entry: Anime | null) => {
      for (const queryKey of [['my-week', 'anime'], ['profile', 'collection']]) {
        void client.cancelQueries({ queryKey });
        client.setQueriesData<Anime[]>({ queryKey }, (rows) =>
          rows?.flatMap((row) =>
            row.userRateId !== id ? [row] : entry ? [{ ...row, ...entry }] : [],
          ),
        );
        void client.invalidateQueries({ queryKey, refetchType: 'none' });
      }
    },
    [client],
  );
}
