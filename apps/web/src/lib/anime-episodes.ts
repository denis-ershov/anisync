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

/**
 * Вычисляет фактическое количество уже вышедших серий аниме.
 * - Если источник передал `episodesAired > 0` — используем его (с ограничением по `totalEpisodes`).
 * - Если тайтл уже завершён (`released` / `finished` / `completed`) и известно `totalEpisodes > 0` — считаем вышедшими все серии.
 * - Если тайтл в онгоинге и `episodesAired === 0` — возвращаем `0`, чтобы явно показать, что серии ещё не вышли.
 * - Иначе возвращаем `null` (данных о вышедших сериях нет).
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

/**
 * Вычисляет разницу между вышедшими и просмотренными сериями:
 * - `unwatchedAired > 0`: сколько вышедших серий можно посмотреть сейчас;
 * - `aheadOfAired`: true, если пользователь отметил больше серий, чем вышло.
 */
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
    aheadOfAired: watchedEpisodes > airedEpisodes,
  };
}
