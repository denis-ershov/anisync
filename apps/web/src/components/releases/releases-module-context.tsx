'use client';

import { useUrlDetail } from '@/hooks/use-url-query-sync';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { useInvalidateReleaseWatchlist } from '@/lib/releases/hooks';
import type { ReleaseCatalogItem } from '@/lib/releases/types';

type ReleasesModuleContextValue = {
  selectedItem: ReleaseCatalogItem | null;
  openDetail: (item: ReleaseCatalogItem) => void;
  closeDetail: () => void;
  notifyWatchlistChanged: () => void;
};

const ReleasesModuleContext = createContext<ReleasesModuleContextValue | null>(null);

export function ReleasesModuleProvider({ children }: { children: React.ReactNode }) {
  const [raw, select, clearInvalid] = useUrlDetail('selected');
  const [snapshot, setSelectedItem] = useState<ReleaseCatalogItem | null>(null);
  const selectedItem = useMemo<ReleaseCatalogItem | null>(() => {
    const match = /^(movie|show):([1-9]\d{0,8})$/.exec(raw ?? '');
    if (!match) return null;
    if (snapshot && raw === `${snapshot.type}:${snapshot.tmdbId}`) return snapshot;
    return {
      type: match[1] === 'movie' ? 'movie' : 'show', tmdbId: Number(match[2]),
      title: '', titleRu: null, rating: 0, popularity: 0, posterPath: null,
      genre: null, genreRu: null, year: null, releaseDate: null,
    };
  }, [raw, snapshot]);

  useEffect(() => {
    if (raw && !selectedItem) {
      clearInvalid();
    }
  }, [raw, selectedItem, clearInvalid]);
  const invalidateWatchlist = useInvalidateReleaseWatchlist();

  const openDetail = useCallback((item: ReleaseCatalogItem) => {
    setSelectedItem(item);
    select(`${item.type}:${item.tmdbId}`);
  }, [select]);

  const closeDetail = useCallback(() => {
    select(null);
  }, [select]);

  const notifyWatchlistChanged = useCallback(() => {
    invalidateWatchlist();
  }, [invalidateWatchlist]);

  const value = useMemo(
    () => ({
      selectedItem,
      openDetail,
      closeDetail,
      notifyWatchlistChanged,
    }),
    [closeDetail, notifyWatchlistChanged, openDetail, selectedItem]
  );

  return <ReleasesModuleContext.Provider value={value}>{children}</ReleasesModuleContext.Provider>;
}

export function useReleasesModule() {
  const context = useContext(ReleasesModuleContext);
  if (!context) {
    throw new Error('useReleasesModule must be used within ReleasesModuleProvider');
  }

  return context;
}
