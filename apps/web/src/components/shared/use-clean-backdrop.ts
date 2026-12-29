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

const STORAGE_KEY = 'anisync:media_visuals:v1';
const STORAGE_MAX_ENTRIES = 800;
const STORAGE_HIT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const STORAGE_MISS_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

type StoredVisualEntry = MediaVisualsClientResult & { ts: number };

let memoryVisualMap: Map<string, StoredVisualEntry> | null = null;

function loadVisualStorage(): Map<string, StoredVisualEntry> {
  if (memoryVisualMap) return memoryVisualMap;
  const map = new Map<string, StoredVisualEntry>();
  if (typeof window === 'undefined') {
    memoryVisualMap = map;
    return map;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, StoredVisualEntry>;
      const now = Date.now();
      for (const [k, v] of Object.entries(parsed)) {
        if (!v || typeof v !== 'object' || typeof v.ts !== 'number') continue;
        const hasHit = Boolean(v.backdropUrl || v.logoUrl);
        const ttl = hasHit ? STORAGE_HIT_TTL_MS : STORAGE_MISS_TTL_MS;
        if (now - v.ts <= ttl) {
          map.set(k, v);
        }
      }
    }
  } catch {
    // ignore corrupted storage
  }
  memoryVisualMap = map;
  return map;
}

function persistVisualStorage(map: Map<string, StoredVisualEntry>) {
  if (typeof window === 'undefined') return;
  try {
    if (map.size > STORAGE_MAX_ENTRIES) {
      const entries = Array.from(map.entries()).sort((a, b) => a[1].ts - b[1].ts);
      const removeCount = map.size - Math.floor(STORAGE_MAX_ENTRIES * 0.85);
      for (let i = 0; i < removeCount; i += 1) {
        map.delete(entries[i][0]);
      }
    }
    const obj: Record<string, StoredVisualEntry> = {};
    for (const [k, v] of map.entries()) {
      obj[k] = v;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore quota errors
  }
}

function buildVisualCacheKey(input: {
  mediaType: 'movie' | 'tv';
  tmdbId?: number | null;
  malId?: number | null;
  title?: string | null;
  altTitle?: string | null;
  year?: number | null;
  isAnime: boolean;
}): string {
  if (input.tmdbId != null && input.tmdbId > 0) {
    return `t:${input.mediaType}:${Math.trunc(input.tmdbId)}:${input.isAnime ? 1 : 0}`;
  }
  if (input.isAnime && input.malId != null && Number.isFinite(input.malId) && input.malId > 0) {
    return `m:${Math.trunc(input.malId)}`;
  }
  return `q:${input.mediaType}:${input.isAnime ? 1 : 0}:${(input.title ?? '').trim().toLowerCase()}:${(input.altTitle ?? '').trim().toLowerCase()}:${input.year ?? ''}`;
}

/**
 * Клиентский хук для ленивой загрузки чистого 16:9 backdrop и прозрачного логотипа
 * (TMDB + Fanart.tv + Taizen) с мгновенным persistent-кешем в `localStorage`.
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

  const storageKey = hasIdentifier
    ? buildVisualCacheKey({ mediaType, tmdbId, malId, title, altTitle, year, isAnime })
    : '';
  const storedEntry = storageKey ? loadVisualStorage().get(storageKey) : undefined;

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
    initialData: storedEntry
      ? {
          backdropUrl: storedEntry.backdropUrl,
          logoUrl: storedEntry.logoUrl,
          isCleanBackdrop: storedEntry.isCleanBackdrop,
          logoLang: storedEntry.logoLang,
        }
      : undefined,
    initialDataUpdatedAt: storedEntry?.ts,
    staleTime: 24 * 60 * 60 * 1000, // 24 hours
    gcTime: 24 * 60 * 60 * 1000,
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
      const result: MediaVisualsClientResult = {
        backdropUrl: json.backdropUrl ?? null,
        logoUrl: json.logoUrl ?? null,
        isCleanBackdrop: json.isCleanBackdrop ?? true,
        logoLang: json.logoLang ?? null,
      };
      if (storageKey) {
        const map = loadVisualStorage();
        map.set(storageKey, { ...result, ts: Date.now() });
        persistVisualStorage(map);
      }
      return result;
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
