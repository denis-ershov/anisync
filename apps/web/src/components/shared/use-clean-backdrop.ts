'use client';

import { useQuery } from '@tanstack/react-query';

export type UseCleanBackdropInput = {
  enabled?: boolean;
  existingBackdropUrl?: string | null;
  tmdbId?: number | null;
  mediaType?: 'movie' | 'tv';
  title?: string | null;
  altTitle?: string | null;
  year?: number | null;
  isAnime?: boolean;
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
  altTitle,
  year,
  isAnime = false,
}: UseCleanBackdropInput): string | null {
  const hasTitle = Boolean((title && title.trim().length >= 2) || (altTitle && altTitle.trim().length >= 2));
  const canQuery =
    enabled &&
    !existingBackdropUrl &&
    ((tmdbId != null && tmdbId > 0) || hasTitle);

  const { data } = useQuery<string | null>({
    queryKey: [
      'clean-backdrop',
      mediaType,
      tmdbId ?? null,
      title ?? '',
      altTitle ?? '',
      year ?? null,
      isAnime,
    ],
    enabled: canQuery,
    staleTime: 60 * 60 * 1000, // 1 hour
    gcTime: 6 * 60 * 60 * 1000,
    queryFn: async () => {
      const params = new URLSearchParams({ type: mediaType });
      if (tmdbId != null && tmdbId > 0) {
        params.set('tmdbId', String(tmdbId));
      } else {
        if (title && title.trim().length >= 2) params.set('title', title.trim());
        if (altTitle && altTitle.trim().length >= 2) params.set('altTitle', altTitle.trim());
        if (year && Number.isFinite(year)) params.set('year', String(year));
        if (isAnime) params.set('anime', '1');
      }
      const res = await fetch(`/api/media/backdrop?${params.toString()}`);
      if (!res.ok) return null;
      const json = (await res.json()) as { backdropUrl?: string | null };
      return json.backdropUrl ?? null;
    },
  });

  return existingBackdropUrl || data || null;
}
