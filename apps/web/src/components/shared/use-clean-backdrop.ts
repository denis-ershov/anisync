'use client';

import { useQuery } from '@tanstack/react-query';

export type UseCleanBackdropInput = {
  enabled?: boolean;
  existingBackdropUrl?: string | null;
  tmdbId?: number | null;
  malId?: number | null;
  mediaType?: 'movie' | 'tv';
  title?: string | null;
  altTitle?: string | null;
  year?: number | null;
  isAnime?: boolean;
  /** Запрашивать ли логотип даже если `existingBackdropUrl` уже передан. */
  fetchLogo?: boolean;
};

export type MediaVisualsClientResult = {
  backdropUrl: string | null;
  logoUrl: string | null;
  isCleanBackdrop: boolean;
  logoLang: string | null;
};

/**
 * Клиентский хук для ленивой загрузки чистого 16:9 backdrop и прозрачного логотипа
 * (TMDB + Fanart.tv + Taizen).
 */
export function useMediaVisuals({
  enabled = true,
  existingBackdropUrl,
  tmdbId,
  malId,
  mediaType = 'tv',
  title,
  altTitle,
  year,
  isAnime = false,
  fetchLogo = true,
}: UseCleanBackdropInput): MediaVisualsClientResult {
  const hasTitle = Boolean(
    (title && title.trim().length >= 2) || (altTitle && altTitle.trim().length >= 2),
  );
  const hasMalId = malId != null && Number.isFinite(malId) && malId > 0;
  const hasIdentifier = (tmdbId != null && tmdbId > 0) || hasMalId || hasTitle;
  const canQuery = enabled && hasIdentifier && (!existingBackdropUrl || fetchLogo);

  const { data } = useQuery<MediaVisualsClientResult | null>({
    queryKey: [
      'media-visuals',
      mediaType,
      tmdbId ?? null,
      malId ?? null,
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
        if (isAnime) params.set('anime', '1');
      } else {
        if (hasMalId) params.set('malId', String(Math.trunc(malId!)));
        if (title && title.trim().length >= 2) params.set('title', title.trim());
        if (altTitle && altTitle.trim().length >= 2) params.set('altTitle', altTitle.trim());
        if (year && Number.isFinite(year)) params.set('year', String(year));
        if (isAnime) params.set('anime', '1');
      }
      const res = await fetch(`/api/media/backdrop?${params.toString()}`);
      if (!res.ok) return null;
      const json = (await res.json()) as {
        backdropUrl?: string | null;
        logoUrl?: string | null;
        isCleanBackdrop?: boolean;
        logoLang?: string | null;
      };
      return {
        backdropUrl: json.backdropUrl ?? null,
        logoUrl: json.logoUrl ?? null,
        isCleanBackdrop: json.isCleanBackdrop ?? true,
        logoLang: json.logoLang ?? null,
      };
    },
  });

  return {
    backdropUrl: existingBackdropUrl || data?.backdropUrl || null,
    logoUrl: data?.isCleanBackdrop === false ? null : (data?.logoUrl ?? null),
    isCleanBackdrop: data?.isCleanBackdrop ?? true,
    logoLang: data?.logoLang ?? null,
  };
}

/**
 * Обратно совместимая обёртка: возвращает только URL чистого 16:9 backdrop.
 */
export function useCleanBackdrop(input: UseCleanBackdropInput): string | null {
  return useMediaVisuals({ ...input, fetchLogo: false }).backdropUrl;
}
