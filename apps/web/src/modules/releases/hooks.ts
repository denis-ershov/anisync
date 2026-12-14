'use client';

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  addToReleaseWatchlist,
  deleteReleaseWatchlistItem,
  fetchReleaseContentDetail,
  fetchReleaseGenres,
  fetchReleaseSeasonDetail,
  fetchReleaseWatchlist,
  fetchReleaseWatchlistStats,
  fetchUpcomingCatalog,
  searchReleaseContent,
  updateReleaseWatchlistItem,
  type ReleaseWatchlistPatchInput,
} from '@/lib/releases/api';
import { releaseQueryKeys, type UpcomingCatalogParams } from '@/lib/releases/query-keys';
import { useLocale, useTranslations } from 'next-intl';
import { useUndoToast } from '@/hooks/use-undo-toast';
import { useToast } from '@/hooks/use-toast';
import type { ReleaseWatchlistItem, ReleaseWatchlistStatus } from '@/lib/releases/types';

const defaultQueryOptions = {
  retry: false,
  refetchOnWindowFocus: false,
  staleTime: 5 * 60 * 1000,
} as const;

export function useInvalidateReleaseWatchlist() {
  const queryClient = useQueryClient();

  return () => {
    void queryClient.invalidateQueries({ queryKey: releaseQueryKeys.watchlist.root });
    void queryClient.invalidateQueries({ queryKey: ['my-week', 'releases'] });
  };
}

export function useReleaseGenres(lang: string) {
  return useQuery({
    queryKey: releaseQueryKeys.genres(lang),
    queryFn: () => fetchReleaseGenres(lang),
    ...defaultQueryOptions,
  });
}

export function useReleaseWatchlist(lang: string, enabled = true) {
  return useQuery({
    queryKey: releaseQueryKeys.watchlist.list(lang),
    enabled,
    queryFn: () => fetchReleaseWatchlist(lang),
    ...defaultQueryOptions,
  });
}

export function useReleaseWatchlistStats() {
  return useQuery({
    queryKey: releaseQueryKeys.watchlist.stats(),
    queryFn: fetchReleaseWatchlistStats,
    ...defaultQueryOptions,
  });
}

export function useReleaseUpcomingCatalog(lang: string, params: UpcomingCatalogParams, enabled = true) {
  return useQuery({
    queryKey: releaseQueryKeys.catalog.upcoming(lang, params),
    queryFn: ({ signal }) => fetchUpcomingCatalog(lang, params, signal),
    enabled,
    placeholderData: (previousData) => previousData,
    ...defaultQueryOptions,
  });
}

export function useReleaseSearch(lang: string, query: string) {
  return useInfiniteQuery({
    queryKey: releaseQueryKeys.catalog.search(lang, query),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => searchReleaseContent(lang, query, pageParam, signal),
    getNextPageParam: (lastPage) => (lastPage.hasNextPage ? lastPage.page + 1 : undefined),
    enabled: query.length > 0,
    ...defaultQueryOptions,
  });
}

export function useReleaseContentDetail(
  tmdbId: number | null,
  type: 'movie' | 'show' | null,
  lang: string
) {
  return useQuery({
    queryKey: releaseQueryKeys.detail(tmdbId ?? 0, type ?? 'movie', lang),
    queryFn: () => fetchReleaseContentDetail(tmdbId!, type!, lang),
    enabled: tmdbId !== null && type !== null,
    ...defaultQueryOptions,
  });
}

export function useReleaseSeasonDetail(
  tmdbId: number | null,
  seasonNumber: number | null,
  lang: string,
  enabled = true,
) {
  return useQuery({
    queryKey: ['releases', 'season', tmdbId ?? 0, seasonNumber ?? 0, lang],
    queryFn: () => fetchReleaseSeasonDetail(tmdbId!, seasonNumber!, lang),
    enabled: enabled && tmdbId !== null && seasonNumber !== null && seasonNumber >= 1,
    ...defaultQueryOptions,
  });
}

export function useAddToReleaseWatchlist() {
  const invalidateWatchlist = useInvalidateReleaseWatchlist();

  return useMutation({
    mutationFn: addToReleaseWatchlist,
    onSuccess: invalidateWatchlist,
  });
}

export function useUpdateReleaseWatchlistItem() {
  const invalidateWatchlist = useInvalidateReleaseWatchlist();
  const client = useQueryClient();
  const key = releaseQueryKeys.watchlist.list(useLocale() === 'ru' ? 'ru' : 'en');
  const current = (id: number) => client.getQueryData<ReleaseWatchlistItem[]>(key)?.find(item => item.id === id);
  const t = useTranslations('Releases');
  const notify = useUndoToast();
  const { toast } = useToast();

  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: ReleaseWatchlistPatchInput }) =>
      updateReleaseWatchlistItem(id, status),
    onMutate: ({ id }) => current(id)?.status,
    onSuccess: (_, { id, status }, previous) => {
      invalidateWatchlist();
      if (typeof status !== 'string' || !previous || previous === status) return;
      notify(t('detail.statusUpdated'), async () => {
        if (current(id)?.status !== status) return;
        await updateReleaseWatchlistItem(id, previous);
        invalidateWatchlist();
      }, t('errors.actionFailed'));
    },
    onError: () => toast({ title: t('errors.actionFailed'), variant: 'destructive' }),
  });
}

export function useDeleteReleaseWatchlistItem() {
  const invalidateWatchlist = useInvalidateReleaseWatchlist();

  return useMutation({
    mutationFn: deleteReleaseWatchlistItem,
    onSuccess: invalidateWatchlist,
  });
}
