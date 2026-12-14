export type ShowWatchedProgressMap = Record<string, number[]>;

/**
 * Нормализует и валидирует карту просмотренных серий `{ "1": [1, 2, 3], "2": [1] }`:
 * — только целые сезоны 1..999 и серии 1..9999;
 * — сортировка по возрастанию, без дублей;
 * — пустые сезоны удаляются.
 */
export function normalizeWatchedProgress(raw: unknown): ShowWatchedProgressMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const result: ShowWatchedProgressMap = {};
  for (const [seasonKey, episodesRaw] of Object.entries(raw as Record<string, unknown>)) {
    const seasonNum = Number(seasonKey);
    if (!Number.isInteger(seasonNum) || seasonNum < 1 || seasonNum > 999) continue;
    if (!Array.isArray(episodesRaw)) continue;
    const unique = new Set<number>();
    for (const ep of episodesRaw) {
      const epNum = Number(ep);
      if (Number.isInteger(epNum) && epNum >= 1 && epNum <= 9999) {
        unique.add(epNum);
      }
    }
    if (unique.size > 0) {
      result[String(seasonNum)] = Array.from(unique).sort((a, b) => a - b);
    }
  }
  return result;
}

/**
 * Переключает отметку одной конкретной серии в сезоне.
 */
export function toggleEpisodeInProgress(
  progress: ShowWatchedProgressMap,
  seasonNumber: number,
  episodeNumber: number,
): ShowWatchedProgressMap {
  const next = normalizeWatchedProgress(progress);
  const key = String(seasonNumber);
  const current = new Set(next[key] ?? []);
  if (current.has(episodeNumber)) {
    current.delete(episodeNumber);
  } else {
    current.add(episodeNumber);
  }
  if (current.size === 0) {
    delete next[key];
  } else {
    next[key] = Array.from(current).sort((a, b) => a - b);
  }
  return next;
}

/**
 * Отмечает все вышедшие серии сезона целиком; если все уже отмечены — снимает отметку со всего сезона.
 */
export function toggleSeasonInProgress(
  progress: ShowWatchedProgressMap,
  seasonNumber: number,
  airedEpisodeCount: number,
): ShowWatchedProgressMap {
  const next = normalizeWatchedProgress(progress);
  if (!Number.isInteger(airedEpisodeCount) || airedEpisodeCount <= 0) {
    return next;
  }
  const key = String(seasonNumber);
  const current = new Set(next[key] ?? []);
  const allAiredNumbers = Array.from({ length: airedEpisodeCount }, (_, idx) => idx + 1);
  const allWatched = allAiredNumbers.every((ep) => current.has(ep));

  if (allWatched) {
    delete next[key];
  } else {
    for (const ep of allAiredNumbers) {
      current.add(ep);
    }
    next[key] = Array.from(current).sort((a, b) => a - b);
  }
  return next;
}

/**
 * Вычисляет сводные показатели прогресса для обратной совместимости с полями
 * `watchedSeason` / `watchedEpisodes` и отображения в прогресс-барах.
 */
export function summarizeWatchedProgress(
  progress: ShowWatchedProgressMap | null | undefined,
  fallbackSeason?: number | null,
  fallbackEpisodes?: number | null,
): {
  watchedTotal: number;
  latestSeason: number | null;
  latestSeasonWatchedCount: number;
} {
  const normalized = normalizeWatchedProgress(progress);
  const seasonNums = Object.keys(normalized)
    .map(Number)
    .sort((a, b) => a - b);

  if (seasonNums.length === 0) {
    const legacyWatched = Math.max(0, Number(fallbackEpisodes ?? 0) || 0);
    return {
      watchedTotal: legacyWatched,
      latestSeason: fallbackSeason ?? null,
      latestSeasonWatchedCount: legacyWatched,
    };
  }

  let watchedTotal = 0;
  for (const s of seasonNums) {
    watchedTotal += normalized[String(s)].length;
  }
  const latestSeason = seasonNums[seasonNums.length - 1];
  const latestSeasonWatchedCount = normalized[String(latestSeason)].length;

  return {
    watchedTotal,
    latestSeason,
    latestSeasonWatchedCount,
  };
}

/**
 * Определяет, нужно ли показывать сериал из списка `watching` в блоке «Продолжить просмотр»
 * на странице «Моя неделя», и возвращает точные счётчики `watched` / `aired`.
 */
export function evaluateShowContinueWatching(input: {
  status: string;
  watchedProgress?: ShowWatchedProgressMap | null;
  watchedSeason?: number | null;
  watchedEpisodes?: number | null;
  airedEpisodesTotal?: number | null;
  nextEpisodeSeason?: number | null;
  nextEpisodeNumber?: number | null;
}): {
  include: boolean;
  watched: number;
  aired: number | null;
  seasonLabel: string;
} {
  if (input.status !== 'watching') {
    return { include: false, watched: 0, aired: null, seasonLabel: 'S1' };
  }

  const summary = summarizeWatchedProgress(
    input.watchedProgress,
    input.watchedSeason,
    input.watchedEpisodes,
  );
  const effectiveSeason = summary.latestSeason ?? input.nextEpisodeSeason ?? 1;
  const seasonLabel = `S${effectiveSeason}`;

  // Если известно общее количество вышедших серий по всем сезонам (из TMDB) —
  // это самый точный источник истины (работает и для 1-го сезона, и для 2-го+!).
  if (input.airedEpisodesTotal != null && input.airedEpisodesTotal > 0) {
    const include = summary.watchedTotal < input.airedEpisodesTotal;
    return {
      include,
      watched: summary.watchedTotal,
      aired: input.airedEpisodesTotal,
      seasonLabel,
    };
  }

  // Fallback для старых записей, по которым ещё не подгружались сезоны TMDB:
  // оцениваем по текущему сезону, если есть nextEpisodeNumber, и не выводим 1-й сезон без отметок.
  const seasonAired =
    input.nextEpisodeNumber &&
    (!input.watchedSeason || input.watchedSeason === input.nextEpisodeSeason)
      ? Math.max(0, input.nextEpisodeNumber - 1)
      : null;

  if (seasonAired !== null) {
    const include =
      summary.latestSeasonWatchedCount < seasonAired &&
      (effectiveSeason >= 2 || summary.watchedTotal > 0);
    return {
      include,
      watched: summary.latestSeasonWatchedCount,
      aired: seasonAired,
      seasonLabel,
    };
  }

  return {
    include: effectiveSeason >= 2 || summary.watchedTotal > 0,
    watched: summary.watchedTotal,
    aired: null,
    seasonLabel,
  };
}
