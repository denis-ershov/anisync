'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Clapperboard, MonitorPlay, Search, Star } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { searchReleaseContent } from '@/lib/releases/api';
import { isClientFeatureEnabled } from '@/lib/feature-flags';
import { useRouter } from '@/navigation';

type SearchHit = {
  id: string;
  kind: 'anime' | 'release';
  title: string;
  subtitle: string;
  posterUrl: string | null;
  rating: string | null;
  href: string;
};

type GlobalSearchDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function GlobalSearchDialog({ open, onOpenChange }: GlobalSearchDialogProps) {
  const t = useTranslations('PlatformNav');
  const locale = useLocale();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [degraded, setDegraded] = useState(false);
  const seqRef = useRef(0);

  const runSearch = useCallback(
    async (rawTerm: string) => {
      const term = rawTerm.trim();
      const seq = ++seqRef.current;

      if (term.length < 2) {
        setHits([]);
        setLoading(false);
        setDegraded(false);
        return;
      }

      setLoading(true);
      setDegraded(false);

      const lang = locale === 'ru' ? 'ru' : 'en';
      const [animeRes, releaseRes] = await Promise.allSettled([
        fetch(`/api/user/search?q=${encodeURIComponent(term)}`, { credentials: 'include' }).then(
          async (r) => {
            if (!r.ok) throw new Error('anime search failed');
            return (await r.json()) as { results?: Array<Record<string, unknown>> };
          },
        ),
        isClientFeatureEnabled('releases') ? searchReleaseContent(lang, term) : Promise.resolve({ items: [] }),
      ]);

      if (seq !== seqRef.current) return;

      const nextHits: SearchHit[] = [];
      let hadError = false;

      if (animeRes.status === 'fulfilled') {
        for (const item of (animeRes.value.results ?? []).slice(0, 6)) {
          const title = String(item.title ?? item.title_en ?? '');
          if (!title) continue;
          const episodes = Number(item.episodes ?? 0);
          const watched = Number(item.watched_episodes ?? 0);
          nextHits.push({
            id: `anime:${String(item.id)}`,
            kind: 'anime',
            title,
            subtitle: episodes > 0 ? `${watched} / ${episodes}` : String(item.studio ?? ''),
            posterUrl: typeof item.cover_image === 'string' ? item.cover_image : null,
            rating:
              typeof item.rating === 'number' && item.rating > 0
                ? item.rating.toFixed(1)
                : null,
            href: `/anime?search=${encodeURIComponent(title)}&entry=${Number(item.id)}`,
          });
        }
      } else {
        hadError = true;
      }

      if (releaseRes.status === 'fulfilled') {
        for (const item of (releaseRes.value.items ?? []).slice(0, 6)) {
          const title =
            locale === 'ru' && typeof item.titleRu === 'string' && item.titleRu
              ? item.titleRu
              : String(item.title ?? '');
          if (!title) continue;
          const posterPath = typeof item.posterPath === 'string' ? item.posterPath : null;
          nextHits.push({
            id: `release:${String(item.type)}:${String(item.tmdbId)}`,
            kind: 'release',
            title,
            subtitle: [item.year, locale === 'ru' ? item.genreRu || item.genre : item.genre]
              .filter(Boolean)
              .join(' · '),
            posterUrl: posterPath ? `https://image.tmdb.org/t/p/w154${posterPath}` : null,
            rating:
              typeof item.rating === 'number' && item.rating > 0
                ? item.rating.toFixed(1)
                : null,
            href: `/releases/discover?q=${encodeURIComponent(term)}&selected=${encodeURIComponent(String(item.type) + ":" + String(item.tmdbId))}`,
          });
        }
      } else {
        hadError = true;
      }

      setHits(nextHits);
      setDegraded(hadError);
      setLoading(false);
    },
    [locale],
  );

  useEffect(() => {
    if (!open) {
      seqRef.current += 1;
      setQuery('');
      setHits([]);
      setDegraded(false);
      setLoading(false);
      return;
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(() => {
      void runSearch(query);
    }, 220);
    return () => clearTimeout(handle);
  }, [open, query, runSearch]);

  const handleSelect = (hit: SearchHit) => {
    onOpenChange(false);
    router.push(hit.href);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl gap-0 overflow-hidden border-border bg-card p-0 sm:rounded-[var(--radius-dialog)]">
        <DialogHeader className="border-b border-border px-5 py-4">
          <DialogTitle className="text-lg font-extrabold tracking-tight">
            {t('searchTitle')}
          </DialogTitle>
        </DialogHeader>

        <div className="p-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && hits.length > 0) {
                  e.preventDefault();
                  handleSelect(hits[0]);
                }
              }}
              placeholder={t('searchPlaceholder')}
              aria-label={t('searchPlaceholder')}
              className="min-h-11 bg-background pl-10 text-base sm:text-sm"
            />
          </div>

          {degraded ? (
            <div
              role="alert"
              className="mt-3 flex items-center justify-between gap-2 rounded-md border-l-[3px] border-amber-400 bg-amber-400/10 px-3 py-2 text-xs"
            >
              <span>{t('searchDegraded')}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => void runSearch(query)}
              >
                {t('searchRetry')}
              </Button>
            </div>
          ) : null}

          <div className="mt-3 max-h-[55vh] space-y-1 overflow-y-auto" aria-live="polite">
            {loading ? (
              <div className="space-y-2 py-1" aria-busy="true">
                <div className="anisync-bone h-14 w-full" />
                <div className="anisync-bone h-14 w-full" />
                <div className="anisync-bone h-14 w-full" />
              </div>
            ) : query.trim().length < 2 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {t('searchPrompt')}
              </p>
            ) : hits.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {t('searchEmpty')}
              </p>
            ) : (
              hits.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => handleSelect(hit)}
                  className="flex min-h-14 w-full items-center gap-3 rounded-[var(--radius-control)] px-2.5 py-2 text-left transition-colors hover:bg-accent/60"
                >
                  <div className="flex h-12 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-label)] bg-muted">
                    {hit.posterUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={hit.posterUrl}
                        alt=""
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    ) : hit.kind === 'anime' ? (
                      <MonitorPlay className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <Clapperboard className="h-4 w-4 text-muted-foreground" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-foreground">
                      {hit.title}
                    </div>
                    <div className="flex items-center gap-2 truncate text-xs text-muted-foreground">
                      <span>
                        {hit.kind === 'anime' ? t('groupAnime') : t('groupReleases')}
                      </span>
                      {hit.subtitle ? <span>· {hit.subtitle}</span> : null}
                    </div>
                  </div>
                  {hit.rating ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-amber-400">
                      <Star className="h-3.5 w-3.5 fill-current" />
                      {hit.rating}
                    </span>
                  ) : null}
                </button>
              ))
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
