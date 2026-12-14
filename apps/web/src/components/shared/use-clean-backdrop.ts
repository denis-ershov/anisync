'use client';

import { useQuery } from '@tanstack/react-query';

type UseCleanBackdropInput = {
  enabled?: boolean;
  existingBackdropUrl?: string | null;
  tmdbId?: number | null;
  mediaType?: 'movie' | 'tv';
  title?: string | null;
  year?: number | null;
};

/**
 * Клиентский хук для ленивой загрузки чистого TMDB backdrop без текста (`iso_639_1 === null`).
 * Если `existingBackdropUrl` уже передан (например, из AniList bannerImage или TMDB),
 * дополнительный сетевой запрос не выполняется.
 */
export function useCleanBackdrop({
  enabled = true,
  existingBackdropUrl,
  tmdbId,
  mediaType = 'tv',
  title,
  year,
}: UseCleanBackdropInput): string | null {
  const canQuery =
    enabled &&
    !existingBackdropUrl &&
    ((tmdbId != null && tmdbId > 0) || Boolean(title && title.trim().length >= 2));

  const { data } = useQuery<string | null>({
    queryKey: ['clean-backdrop', mediaType, tmdbId ?? null, title ?? '', year ?? null],
    enabled: canQuery,
    staleTime: 60 * 60 * 1000, // 1 hour
    gcTime: 6 * 60 * 60 * 1000,
    queryFn: async () => {
      const params = new URLSearchParams({ type: mediaType });
      if (tmdbId != null && tmdbId > 0) {
        params.set('tmdbId', String(tmdbId));
      } else if (title) {
        params.set('title', title.trim());
        if (year && Number.isFinite(year)) {
          params.set('year', String(year));
        }
      }
      const res = await fetch(`/api/media/backdrop?${params.toString()}`);
      if (!res.ok) return null;
      const json = (await res.json()) as { backdropUrl?: string | null };
      return json.backdropUrl ?? null;
    },
  });

  return existingBackdropUrl || data || null;
}
