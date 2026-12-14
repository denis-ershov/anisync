'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EpisodeProgressMeter } from '@/components/shared';
import { useUpdateReleaseWatchlistItem } from '@/lib/releases/hooks';
import type { ReleaseWatchlistItem } from '@/lib/releases/types';

export function ReleaseProgress({ item }: { item: ReleaseWatchlistItem }) {
  const ru = useLocale() === 'ru';
  const t = useTranslations('Releases');
  const update = useUpdateReleaseWatchlistItem();
  const [season, setSeason] = useState(String(item.watchedSeason ?? item.nextEpisodeSeason ?? 1));
  const [episodes, setEpisodes] = useState(String(item.watchedEpisodes ?? 0));
  const aired = Number(season) === item.nextEpisodeSeason && item.nextEpisodeNumber ? item.nextEpisodeNumber - 1 : null;
  return (
    <form className="space-y-3" onSubmit={event => {
      event.preventDefault();
      update.mutate({ id: item.id, status: { watchedSeason: Number(season), watchedEpisodes: Number(episodes) } });
    }}>
      <fieldset disabled={update.isPending} className="grid min-w-0 grid-cols-2 gap-2 text-sm">
        <label>{ru ? 'Сезон' : 'Season'}
          <Input className="min-h-11" type="number" min={1} max={999} required value={season}
            onChange={e => { setSeason(e.target.value); setEpisodes(Number(e.target.value) === item.watchedSeason ? String(item.watchedEpisodes ?? 0) : '0'); update.reset(); }} />
        </label>
        <label>{ru ? 'Просмотрено' : 'Watched'}
          <Input className="min-h-11" type="number" min={0} max={99999} required value={episodes}
            onChange={e => { setEpisodes(e.target.value); update.reset(); }} />
        </label>
      </fieldset>
      {aired !== null && <EpisodeProgressMeter watchedEpisodes={Number(episodes)} episodesAired={aired} totalEpisodes={0} />}
      <Button className="min-h-11 w-full" type="submit" disabled={update.isPending}>
        {ru ? 'Сохранить прогресс' : 'Save progress'}
      </Button>
      <p role="status">{update.isError ? t('errors.actionFailed') : update.isSuccess ? (ru ? 'Сохранено' : 'Saved') : null}</p>
    </form>
  );
}
