const FINISHED_STATUSES = new Set([
  'released',
  'finished',
  'finished_airing',
  'completed',
]);

const ONGOING_STATUSES = new Set([
  'ongoing',
  'currently_airing',
  'releasing',
]);

export type AnimeEpisodeProgressState =
  | 'completed'
  | 'ahead'
  | 'finale_ready'
  | 'penultimate'
  | 'binge_behind'
  | 'one_ready'
  | 'caught_up'
  | 'not_aired'
  | 'unknown';

export type AnimeEpisodeProgressMeta = {
  state: AnimeEpisodeProgressState;
  airedEpisodes: number | null;
  unwatchedAired: number;
  aheadOfAired: boolean;
  watchedPercent: number;
  airedPercent: number | null;
};

/**
 * Вычисляет фактическое количество уже вышедших серий аниме.
 */
export function resolveAiredEpisodesCount(input: {
  episodesAired?: number | null;
  totalEpisodes: number;
  status?: string | null;
}): number | null {
  const total = Number.isFinite(input.totalEpisodes) && input.totalEpisodes > 0 ? input.totalEpisodes : 0;
  const rawAired =
    input.episodesAired != null && Number.isFinite(input.episodesAired) && input.episodesAired >= 0
      ? Math.floor(input.episodesAired)
      : null;
  const normalizedStatus = (input.status ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');

  if (rawAired != null && rawAired > 0) {
    return total > 0 ? Math.min(rawAired, total) : rawAired;
  }

  if (FINISHED_STATUSES.has(normalizedStatus) && total > 0) {
    return total;
  }

  if (rawAired === 0 && ONGOING_STATUSES.has(normalizedStatus)) {
    return 0;
  }

  return null;
}

export function getAnimeEpisodeWatchState(
  watchedEpisodes: number,
  airedEpisodes: number | null,
): {
  unwatchedAired: number;
  aheadOfAired: boolean;
} {
  if (airedEpisodes == null) {
    return { unwatchedAired: 0, aheadOfAired: false };
  }
  return {
    unwatchedAired: Math.max(0, airedEpisodes - watchedEpisodes),
    // Помечаем «наперёд» только при расхождении на 2 и более серий (запас +1 на задержку API)
    aheadOfAired: watchedEpisodes - airedEpisodes >= 2,
  };
}

/**
 * Полная семантическая классификация прогресса просмотра аниме:
 * - `completed`    — сезон полностью просмотрен (`watched >= total > 0`)
 * - `ahead`        — отмечено на 2+ серии больше, чем вышло (`watched - aired >= 2`)
 * - `finale_ready` — вышла финальная серия (`aired >= total > 0`), но ещё не досмотрено
 * - `penultimate`  — вышла предпоследняя серия (`total >= 3 && aired === total - 1`), есть что смотреть
 * - `binge_behind` — накопилось 2 и более непросмотренных вышедших серий (`aired - watched >= 2`)
 * - `one_ready`    — доступна 1 новая вышедшая серия (`aired - watched === 1`)
 * - `caught_up`    — всё вышедшее просмотрено (`watched === aired` или `aired + 1`), ждём следующую серию
 * - `not_aired`    — ещё не вышло ни одной серии (`aired === 0 && watched === 0`)
 * - `unknown`      — нет данных о вышедших сериях
 */
export function getAnimeEpisodeProgressMeta(input: {
  watchedEpisodes: number;
  totalEpisodes: number;
  episodesAired?: number | null;
  status?: string | null;
}): AnimeEpisodeProgressMeta {
  const watched = Math.max(0, Math.floor(input.watchedEpisodes || 0));
  const total = Number.isFinite(input.totalEpisodes) && input.totalEpisodes > 0 ? Math.floor(input.totalEpisodes) : 0;
  const aired = resolveAiredEpisodesCount(input);
  const { unwatchedAired, aheadOfAired } = getAnimeEpisodeWatchState(watched, aired);

  const denominator = total > 0 ? total : Math.max(aired ?? 0, watched, 1);
  const watchedPercent =
    total > 0 || (aired != null && aired > 0) || watched > 0
      ? Math.min(100, Math.round((watched / denominator) * 100))
      : 0;
  const airedPercent =
    aired != null
      ? total > 0
        ? Math.min(100, Math.round((aired / total) * 100))
        : aired > 0
          ? Math.min(100, Math.round((aired / denominator) * 100))
          : 0
      : null;

  let state: AnimeEpisodeProgressState = 'unknown';

  if (total > 0 && watched >= total) {
    state = 'completed';
  } else if (aheadOfAired) {
    state = 'ahead';
  } else if (aired != null) {
    if (total > 0 && aired >= total && watched < total) {
      state = 'finale_ready';
    } else if (total >= 3 && aired === total - 1 && watched < aired) {
      state = 'penultimate';
    } else if (unwatchedAired >= 2) {
      state = 'binge_behind';
    } else if (unwatchedAired === 1) {
      state = 'one_ready';
    } else if (watched >= aired && (aired > 0 || watched > 0)) {
      state = 'caught_up';
    } else if (aired === 0 && watched === 0) {
      state = 'not_aired';
    }
  }

  return {
    state,
    airedEpisodes: aired,
    unwatchedAired,
    aheadOfAired,
    watchedPercent,
    airedPercent,
  };
}
