import type { TorrentWatchlistItem } from './types';

export type TorrentEpisodeProgress = {
  season: number | null;
  aired: number;
  total: number | null;
  source: 'tmdb' | 'release';
  isComplete: boolean;
  percent: number | null;
};

/**
 * Вычисляет прогресс выхода серий для сериала в торрент watchlist.
 * Приоритет: данные TMDB по сезону (`airedEpisodes` / `seasonEpisodeCount`),
 * fallback: распарсенные серии из последнего найденного релиза.
 */
export function getTorrentEpisodeProgress(
  item: Pick<
    TorrentWatchlistItem,
    | 'type'
    | 'targetSeason'
    | 'airedSeason'
    | 'airedEpisodes'
    | 'seasonEpisodeCount'
    | 'latestRelease'
  >,
): TorrentEpisodeProgress | null {
  if (item.type !== 'tv') {
    return null;
  }

  if (item.airedEpisodes != null && Number.isFinite(item.airedEpisodes)) {
    const total =
      item.seasonEpisodeCount != null && item.seasonEpisodeCount > 0
        ? item.seasonEpisodeCount
        : null;
    const aired = total != null ? Math.min(Math.max(0, item.airedEpisodes), total) : Math.max(0, item.airedEpisodes);
    const isComplete = total != null && aired >= total;
    const percent = total != null ? Math.round((aired / total) * 100) : null;

    return {
      season: item.airedSeason ?? item.targetSeason ?? null,
      aired,
      total,
      source: 'tmdb',
      isComplete,
      percent,
    };
  }

  if (item.latestRelease?.currentEpisode != null && Number.isFinite(item.latestRelease.currentEpisode)) {
    const total =
      item.latestRelease.totalEpisodes != null && item.latestRelease.totalEpisodes > 0
        ? item.latestRelease.totalEpisodes
        : item.seasonEpisodeCount != null && item.seasonEpisodeCount > 0
          ? item.seasonEpisodeCount
          : null;
    const aired = Math.max(0, item.latestRelease.currentEpisode);
    const isComplete = total != null && aired >= total;
    const percent = total != null ? Math.min(100, Math.round((aired / total) * 100)) : null;

    return {
      season: item.targetSeason ?? item.airedSeason ?? null,
      aired,
      total,
      source: 'release',
      isComplete,
      percent,
    };
  }

  return null;
}
