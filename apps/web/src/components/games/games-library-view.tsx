'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { GameCard } from '@/components/games/game-card';
import { GameDetailModal } from '@/components/games/game-detail-modal';
import { GamesSubnav } from '@/components/games/games-subnav';
import { StateBlock } from '@/components/shared';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useSyncUrlQuery } from '@/hooks/use-url-query-sync';
import type { GameLibraryEntryDto, GameLibraryStatus } from '@/lib/games/types';
import { cn } from '@/lib/utils';
import { useRouter } from '@/navigation';

type StatusTab = 'all' | GameLibraryStatus;
type LibrarySort = 'updated' | 'rating' | 'personal' | 'year';

const STATUS_TABS: StatusTab[] = ['all', 'plan', 'playing', 'completed', 'on_hold', 'dropped'];

const DEFAULT_QUERY = {
  status: 'all',
  q: '',
  platform: 'all',
  genre: 'all',
  sort: 'updated',
};

export function GamesLibraryView() {
  const t = useTranslations('Games');
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const [statusTab, setStatusTab] = useState<StatusTab>(() => {
    const raw = searchParams.get('status') as StatusTab | null;
    return raw && STATUS_TABS.includes(raw) ? raw : 'all';
  });
  const [query, setQuery] = useState(() => searchParams.get('q') ?? '');
  const [platformFilter, setPlatformFilter] = useState(() => searchParams.get('platform') ?? 'all');
  const [genreFilter, setGenreFilter] = useState(() => searchParams.get('genre') ?? 'all');
  const [sort, setSort] = useState<LibrarySort>(() => {
    const raw = searchParams.get('sort') as LibrarySort | null;
    return raw && ['updated', 'rating', 'personal', 'year'].includes(raw) ? raw : 'updated';
  });

  const [allItems, setAllItems] = useState<GameLibraryEntryDto[]>([]);
  const [counts, setCounts] = useState<Record<StatusTab, number>>({
    all: 0,
    plan: 0,
    playing: 0,
    completed: 0,
    on_hold: 0,
    dropped: 0,
  });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [selectedGameId, setSelectedGameId] = useState<number | null>(null);

  useSyncUrlQuery(
    { status: statusTab, q: query.trim(), platform: platformFilter, genre: genreFilter, sort },
    DEFAULT_QUERY
  );

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/games/library', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setAllItems((data.items ?? []) as GameLibraryEntryDto[]);
        if (data.counts) {
          setCounts(data.counts);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const availablePlatforms = useMemo(() => {
    const set = new Set<string>();
    for (const item of allItems) {
      if (item.platformName) set.add(item.platformName);
    }
    return Array.from(set).sort();
  }, [allItems]);

  const availableGenres = useMemo(() => {
    const set = new Set<string>();
    for (const item of allItems) {
      for (const g of item.genres) set.add(g);
    }
    return Array.from(set).sort();
  }, [allItems]);

  const filteredItems = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = allItems.filter((item) => {
      if (statusTab !== 'all' && item.status !== statusTab) return false;
      if (needle && !item.title.toLowerCase().includes(needle)) return false;
      if (platformFilter !== 'all' && item.platformName !== platformFilter) return false;
      if (genreFilter !== 'all' && !item.genres.includes(genreFilter)) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sort === 'rating') return (b.igdbRating ?? 0) - (a.igdbRating ?? 0);
      if (sort === 'personal') return (b.personalRating ?? 0) - (a.personalRating ?? 0);
      if (sort === 'year') return (b.releaseYear ?? 0) - (a.releaseYear ?? 0);
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [allItems, statusTab, query, platformFilter, genreFilter, sort]);

  const handleStatusChange = async (item: GameLibraryEntryDto, nextStatus: GameLibraryStatus) => {
    setBusyId(item.igdbId);
    try {
      const res = await fetch(`/api/games/library/${item.igdbId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error(t('saveError'));
      await loadLibrary();
      toast({ title: t('savedToast') });
    } catch {
      toast({ variant: 'destructive', title: t('saveError') });
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (igdbId: number) => {
    setBusyId(igdbId);
    try {
      const res = await fetch(`/api/games/library/${igdbId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('saveError'));
      await loadLibrary();
      toast({ title: t('removedToast') });
    } catch {
      toast({ variant: 'destructive', title: t('saveError') });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <GamesSubnav libraryCount={counts.all} />

      <div className="mx-auto w-[min(1280px,93%)] space-y-5 py-6">
        {/* Пилюли статусов */}
        <div className="flex flex-wrap items-center gap-2">
          {STATUS_TABS.map((tab) => {
            const active = statusTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusTab(tab)}
                className={cn(
                  'inline-flex min-h-9 items-center gap-2 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors sm:text-sm',
                  active
                    ? 'border-[var(--iris)]/50 bg-accent text-[var(--iris)]'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                )}
              >
                <span>{t(`status.${tab}`)}</span>
                <span className="rounded bg-background/60 px-1.5 py-0.5 text-[11px]">
                  {counts[tab] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        {/* Заголовок + фильтры */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="text-lg font-extrabold tracking-tight">
            {t('inLibrary')} · {filteredItems.length}
          </h2>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
            <div className="relative min-w-0 sm:col-span-2 lg:w-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="min-h-10 bg-card pl-9"
              />
            </div>

            {availablePlatforms.length > 0 ? (
              <Select value={platformFilter} onValueChange={setPlatformFilter}>
                <SelectTrigger className="min-h-10 bg-card lg:w-40">
                  <SelectValue placeholder={t('allPlatforms')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('allPlatforms')}</SelectItem>
                  {availablePlatforms.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            {availableGenres.length > 0 ? (
              <Select value={genreFilter} onValueChange={setGenreFilter}>
                <SelectTrigger className="min-h-10 bg-card lg:w-40">
                  <SelectValue placeholder={t('allGenres')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('allGenres')}</SelectItem>
                  {availableGenres.map((g) => (
                    <SelectItem key={g} value={g}>
                      {g}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            <Select value={sort} onValueChange={(v) => setSort(v as LibrarySort)}>
              <SelectTrigger className="min-h-10 bg-card lg:w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="updated">{t('sort.newest')}</SelectItem>
                <SelectItem value="rating">{t('sort.rating')}</SelectItem>
                <SelectItem value="personal">{t('detail.ratingLabel')}</SelectItem>
                <SelectItem value="year">{t('detail.firstRelease')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Сетка библиотеки */}
        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="aspect-[3/4.6] animate-pulse rounded-[var(--radius-panel)] border border-border bg-card"
              />
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <StateBlock
            variant="empty"
            title={t('emptyLibrary')}
            description={t('emptyLibraryHint')}
            actionLabel={t('openCatalog')}
            onAction={() => router.push('/games/catalog')}
          />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {filteredItems.map((item) => (
              <GameCard
                key={item.igdbId}
                game={{
                  igdbId: item.igdbId,
                  title: item.title,
                  coverUrl: item.coverUrl,
                  releaseYear: item.releaseYear,
                  genres: item.genres,
                  igdbRating: item.igdbRating,
                  status: item.status,
                  platformName: item.platformName,
                  personalRating: item.personalRating,
                }}
                busy={busyId === item.igdbId}
                onOpen={() => setSelectedGameId(item.igdbId)}
                onSelectStatus={(nextStatus) => handleStatusChange(item, nextStatus)}
                onRemove={() => handleRemove(item.igdbId)}
              />
            ))}
          </div>
        )}
      </div>

      <GameDetailModal
        igdbId={selectedGameId}
        open={selectedGameId !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedGameId(null);
        }}
        onSelectGame={(nextId) => setSelectedGameId(nextId)}
        onLibraryChanged={() => {
          void loadLibrary();
        }}
      />
    </div>
  );
}
