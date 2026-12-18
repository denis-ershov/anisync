'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { SlidersHorizontal } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { updateUrl } from '@/hooks/use-url-query-sync';
import {
  parseMultiParam,
  serializeMultiParam,
  toggleMultiValue,
  type QueryParamValue,
} from '@/lib/ui/url-query';
import { cn } from '@/lib/utils';

const ANIME_GENRES = [
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Fantasy',
  'Romance',
  'Sci-Fi',
  'Slice of Life',
  'Supernatural',
  'Mystery',
  'Psychological',
  'Thriller',
  'Horror',
  'Mecha',
  'Sports',
  'Music',
] as const;

const ANIME_TYPES = ['TV', 'OVA', 'Movie', 'Special', 'ONA'] as const;
const ANIME_STATUSES = [
  'watching',
  'planned',
  'rewatching',
  'completed',
  'on_hold',
  'dropped',
] as const;

const RANGES = [
  ['Year', 'releaseYear'],
  ['Rating', 'rating'],
  ['Episodes', 'episodes'],
] as const;

export function ScheduleFilters() {
  const [open, setOpen] = useState(false);
  const t = useTranslations('Filters');
  const status = useTranslations('AnimeCard.watchStatus');
  const genre = useTranslations('Genres');
  const ru = useLocale() === 'ru';
  const params = useSearchParams();

  const [error, setError] = useState(false);
  const title = ru ? 'Фильтры' : 'Filters';

  const [selectedGenres, setSelectedGenres] = useState<string[]>(() =>
    parseMultiParam(params.get('genres')),
  );
  const [selectedTypes, setSelectedTypes] = useState<string[]>(() =>
    parseMultiParam(params.get('types')),
  );
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(() =>
    parseMultiParam(params.get('status'), ANIME_STATUSES),
  );
  const [studio, setStudio] = useState(() => params.get('studio') ?? '');
  const [rangeValues, setRangeValues] = useState<Record<string, string>>({});

  // Синхронизируем локальную форму с актуальными URL-параметрами при открытии модалки
  useEffect(() => {
    if (!open) return;
    setSelectedGenres(parseMultiParam(params.get('genres')));
    setSelectedTypes(parseMultiParam(params.get('types')));
    setSelectedStatuses(parseMultiParam(params.get('status'), ANIME_STATUSES));
    setStudio(params.get('studio') ?? '');
    const nextRanges: Record<string, string> = {};
    for (const [key] of RANGES) {
      nextRanges['min' + key] = params.get('min' + key) ?? '';
      nextRanges['max' + key] = params.get('max' + key) ?? '';
    }
    setRangeValues(nextRanges);
    setError(false);
  }, [open, params]);

  const activeCount =
    parseMultiParam(params.get('genres')).length +
    parseMultiParam(params.get('types')).length +
    parseMultiParam(params.get('status'), ANIME_STATUSES).length +
    (params.get('studio')?.trim() ? 1 : 0) +
    RANGES.reduce(
      (acc, [key]) => acc + (params.get('min' + key) || params.get('max' + key) ? 1 : 0),
      0,
    );

  const apply = (reset = false) => {
    const patch: Record<string, QueryParamValue> = {
      genres: null,
      types: null,
      status: null,
      studio: null,
    };
    for (const [key] of RANGES) {
      patch['min' + key] = null;
      patch['max' + key] = null;
    }
    if (!reset) {
      for (const [key] of RANGES) {
        const lo = rangeValues['min' + key]?.trim() ?? '';
        const hi = rangeValues['max' + key]?.trim() ?? '';
        if (lo && hi && Number(lo) > Number(hi)) {
          setError(true);
          return;
        }
        if (lo) patch['min' + key] = lo;
        if (hi) patch['max' + key] = hi;
      }

      const genresCsv = serializeMultiParam(selectedGenres);
      if (genresCsv) patch.genres = genresCsv;
      const typesCsv = serializeMultiParam(selectedTypes);
      if (typesCsv) patch.types = typesCsv;
      const statusesCsv = serializeMultiParam(selectedStatuses);
      if (statusesCsv) patch.status = statusesCsv;
      if (studio.trim()) patch.studio = studio.trim();
    }
    setOpen(false);
    updateUrl(patch, false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); setError(false); }}>
      <DialogTrigger asChild>
        <Button variant="secondary" className="min-h-11 min-w-11 gap-1.5 px-2.5" aria-label={title}>
          <SlidersHorizontal className="size-4" />
          <span className="hidden sm:inline">{title}</span>
          {activeCount > 0 ? (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--iris)] px-1 text-[11px] font-extrabold text-[var(--iris-ink)]">
              {activeCount}
            </span>
          ) : null}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] max-w-xl overflow-y-auto">
        <DialogTitle>{title}</DialogTitle>
        <form
          className="grid gap-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            apply(false);
          }}
        >
          {/* Мультивыбор статусов */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              {t('status.title')}
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {ANIME_STATUSES.map((v) => {
                const active = selectedStatuses.includes(v);
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedStatuses((prev) => toggleMultiValue(prev, v))}
                    className={cn(
                      'min-h-9 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors',
                      active
                        ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {status(v)}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Мультивыбор жанров */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              {t('genres')}
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {ANIME_GENRES.map((v) => {
                const active = selectedGenres.includes(v);
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedGenres((prev) => toggleMultiValue(prev, v))}
                    className={cn(
                      'min-h-9 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors',
                      active
                        ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {genre(v)}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Мультивыбор форматов / типов */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              {t('type.title')}
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {ANIME_TYPES.map((v) => {
                const active = selectedTypes.includes(v);
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedTypes((prev) => toggleMultiValue(prev, v))}
                    className={cn(
                      'min-h-9 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors',
                      active
                        ? 'border-[var(--iris)] bg-accent text-[var(--iris)]'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t('type.' + v)}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Студии (поддерживается несколько через запятую) */}
          <label className="space-y-1.5">
            <span className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              {t('studio')}
            </span>
            <Input
              name="studio"
              value={studio}
              onChange={(e) => setStudio(e.target.value)}
              placeholder={ru ? 'MAPPA, Madhouse, Bones…' : 'MAPPA, Madhouse, Bones…'}
            />
          </label>

          {/* Диапазоны */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {RANGES.map(([key, label]) => (
              <fieldset key={key} className="space-y-1.5">
                <legend className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                  {t(label)}
                </legend>
                <div className="flex gap-2">
                  {(['min', 'max'] as const).map((start, i) => {
                    const text = ru ? (i ? 'До' : 'От') : i ? 'To' : 'From';
                    const fieldName = start + key;
                    return (
                      <Input
                        type="number"
                        key={start}
                        min={0}
                        step={key === 'Rating' ? 0.1 : 1}
                        max={key === 'Rating' ? 10 : 99999}
                        name={fieldName}
                        value={rangeValues[fieldName] ?? ''}
                        onChange={(e) =>
                          setRangeValues((prev) => ({ ...prev, [fieldName]: e.target.value }))
                        }
                        placeholder={text}
                        aria-label={t(label) + ' ' + text}
                      />
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </div>

          {error ? (
            <p role="alert" className="text-xs font-bold text-destructive">
              {ru ? 'Проверьте границы диапазона' : 'Check the range limits'}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => apply(true)}>
              {t('reset')}
            </Button>
            <Button type="submit">{t('apply')}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
