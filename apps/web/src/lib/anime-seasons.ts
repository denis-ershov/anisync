import type { IntegrationServiceName, LibraryStatus } from '@/lib/integrations/provider-types';

export const ANIME_SEASONS = ['winter', 'spring', 'summer', 'fall'] as const;
export type AnimeSeasonName = (typeof ANIME_SEASONS)[number];

export type AnimeSeasonRef = {
  season: AnimeSeasonName;
  year: number;
};

export type SeasonalPrequelRef = {
  externalAnimeId: string;
  malId?: number | null;
  title?: string | null;
  relationKind?: string | null;
};

export type SeasonalRawAnime = {
  externalAnimeId: string;
  malId: number | null;
  service: IntegrationServiceName;
  title: string;
  titleSecondary: string | null;
  coverImage: string | null;
  kind: string | null;
  status: string | null;
  score: number | null;
  episodes: number | null;
  episodesAired: number | null;
  airedOn: string | null;
  url: string | null;
  genres: string[];
  studios: string[];
  description: string | null;
  prequels: SeasonalPrequelRef[];
};

export type SeasonalUserEntry = {
  watchStatus: LibraryStatus;
  watchedEpisodes: number;
  totalEpisodes: number | null;
  personalRating: number | null;
  isContinuing: boolean;
  isOnHold: boolean;
};

export type SeasonalPrequelState = 'completed' | 'dropped' | 'unfinished';

export type SeasonalPrequelMatch = {
  prequelTitle: string;
  watchStatus: LibraryStatus;
  watchedEpisodes: number;
  totalEpisodes: number | null;
  personalRating: number | null;
  state: SeasonalPrequelState;
};

export type SeasonalAnimeItem = Omit<SeasonalRawAnime, 'prequels'> & {
  isSequel: boolean;
  userEntry: SeasonalUserEntry | null;
  prequelMatch: SeasonalPrequelMatch | null;
};

export type LibraryMatchCandidate = {
  externalAnimeId?: string | null;
  malId?: number | null;
  title: string;
  titleEn?: string | null;
  watchStatus: LibraryStatus;
  watchedEpisodes: number;
  totalEpisodes: number | null;
  personalRating: number | null;
};

export function getCurrentAnimeSeason(now: Date = new Date()): AnimeSeasonRef {
  const month = now.getMonth(); // 0..11
  const year = now.getFullYear();
  if (month <= 2) return { season: 'winter', year };
  if (month <= 5) return { season: 'spring', year };
  if (month <= 8) return { season: 'summer', year };
  return { season: 'fall', year };
}

export function getNextAnimeSeason(ref: AnimeSeasonRef = getCurrentAnimeSeason()): AnimeSeasonRef {
  const idx = ANIME_SEASONS.indexOf(ref.season);
  if (idx === ANIME_SEASONS.length - 1) {
    return { season: 'winter', year: ref.year + 1 };
  }
  return { season: ANIME_SEASONS[idx + 1], year: ref.year };
}

export function getPrevAnimeSeason(ref: AnimeSeasonRef = getCurrentAnimeSeason()): AnimeSeasonRef {
  const idx = ANIME_SEASONS.indexOf(ref.season);
  if (idx <= 0) {
    return { season: 'fall', year: ref.year - 1 };
  }
  return { season: ANIME_SEASONS[idx - 1], year: ref.year };
}

export function parseAnimeSeasonParams(
  seasonRaw: string | null | undefined,
  yearRaw: string | null | undefined,
  fallback: AnimeSeasonRef = getNextAnimeSeason(),
): AnimeSeasonRef {
  const normalizedSeason = (seasonRaw ?? '').trim().toLowerCase() as AnimeSeasonName;
  const season = ANIME_SEASONS.includes(normalizedSeason) ? normalizedSeason : fallback.season;
  const parsedYear = yearRaw ? Number.parseInt(yearRaw, 10) : NaN;
  const year =
    Number.isFinite(parsedYear) && parsedYear >= 1980 && parsedYear <= 2035
      ? parsedYear
      : fallback.year;
  return { season, year };
}

/**
 * Нормализует название аниме, отбрасывая суффиксы сезона/части
 * (Season 2, 2nd Season, Part 2, II, 2 сезон и т.д.) для сопоставления франшиз.
 */
export function normalizeFranchiseBaseTitle(title: string | null | undefined): string {
  if (!title) return '';
  return title
    .toLowerCase()
    .replace(/\b(?:season\s*\d+|\d+(?:st|nd|rd|th)\s+season|part\s*\d+|cour\s*\d+)\b/gi, ' ')
    .replace(/(?:^|[^a-zа-яё0-9])(?:сезон\s*\d+|\d+\s*сезон|часть\s*\d+)(?=[^a-zа-яё0-9]|$)/gi, ' ')
    .replace(/\b(?:ii|iii|iv|v)\s*$/i, ' ')
    .replace(/[:\-–—.,!?'"()[\]]+/g, ' ')
    .replace(/\s+\d{1,2}\s*$/, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyPrequelState(entry: Pick<LibraryMatchCandidate, 'watchStatus'>): SeasonalPrequelState {
  if (entry.watchStatus === 'dropped') {
    return 'dropped';
  }
  if (entry.watchStatus === 'completed' || entry.watchStatus === 'rewatching') {
    return 'completed';
  }
  return 'unfinished';
}

export type LibraryMatchIndex = {
  byExternalId: Map<string, LibraryMatchCandidate>;
  byMalId: Map<number, LibraryMatchCandidate>;
  byBaseTitle: Map<string, LibraryMatchCandidate[]>;
};

export function buildLibraryMatchIndex(entries: LibraryMatchCandidate[]): LibraryMatchIndex {
  const byExternalId = new Map<string, LibraryMatchCandidate>();
  const byMalId = new Map<number, LibraryMatchCandidate>();
  const byBaseTitle = new Map<string, LibraryMatchCandidate[]>();

  for (const entry of entries) {
    if (entry.externalAnimeId) {
      byExternalId.set(String(entry.externalAnimeId), entry);
    }
    if (entry.malId != null && Number.isFinite(entry.malId) && entry.malId > 0) {
      byMalId.set(entry.malId, entry);
    }
    for (const rawTitle of [entry.title, entry.titleEn]) {
      const base = normalizeFranchiseBaseTitle(rawTitle);
      if (base.length >= 4) {
        const list = byBaseTitle.get(base) ?? [];
        if (!list.includes(entry)) {
          list.push(entry);
          byBaseTitle.set(base, list);
        }
      }
    }
  }

  return { byExternalId, byMalId, byBaseTitle };
}

const PREQUEL_PRIORITY: Record<SeasonalPrequelState, number> = {
  dropped: 3,
  unfinished: 2,
  completed: 1,
};

function pickBestPrequelCandidate(candidates: LibraryMatchCandidate[]): LibraryMatchCandidate | null {
  if (candidates.length === 0) return null;
  return [...candidates].sort((a, b) => {
    const ratingDiff = (b.personalRating ?? -1) - (a.personalRating ?? -1);
    const stateA = classifyPrequelState(a);
    const stateB = classifyPrequelState(b);
    if (PREQUEL_PRIORITY[stateA] !== PREQUEL_PRIORITY[stateB]) {
      return PREQUEL_PRIORITY[stateB] - PREQUEL_PRIORITY[stateA];
    }
    return ratingDiff;
  })[0];
}

export function matchSeasonalItemWithLibrary(
  item: SeasonalRawAnime,
  index: LibraryMatchIndex,
): SeasonalAnimeItem {
  const direct =
    index.byExternalId.get(String(item.externalAnimeId)) ??
    (item.malId != null ? index.byMalId.get(item.malId) : undefined) ??
    null;

  const userEntry: SeasonalUserEntry | null = direct
    ? {
        watchStatus: direct.watchStatus,
        watchedEpisodes: direct.watchedEpisodes,
        totalEpisodes: direct.totalEpisodes,
        personalRating: direct.personalRating,
        isContinuing: direct.watchStatus === 'watching' || direct.watchStatus === 'rewatching',
        isOnHold: direct.watchStatus === 'on_hold',
      }
    : null;

  const matchedPrequels: LibraryMatchCandidate[] = [];

  for (const prequel of item.prequels) {
    const byExt = index.byExternalId.get(String(prequel.externalAnimeId));
    const byMal = prequel.malId != null ? index.byMalId.get(prequel.malId) : undefined;
    const hit = byExt ?? byMal;
    if (hit && hit !== direct) {
      matchedPrequels.push(hit);
    }
  }

  // Fallback по нормализованному названию франшизы, если явные связи не нашли совпадение
  if (matchedPrequels.length === 0) {
    const titleLooksLikeSequel =
      item.prequels.length > 0 ||
      /\b(?:season\s*[2-9]|[2-9](?:st|nd|rd|th)\s+season|part\s*[2-9]|cour\s*[2-9]|ii|iii|iv)\b/i.test(
        `${item.title} ${item.titleSecondary ?? ''}`,
      ) ||
      /(?:^|[^a-zа-яё0-9])(?:сезон\s*[2-9]|[2-9]\s*сезон|часть\s*[2-9])(?=[^a-zа-яё0-9]|$)/i.test(
        `${item.title} ${item.titleSecondary ?? ''}`,
      );

    if (titleLooksLikeSequel) {
      for (const rawTitle of [item.title, item.titleSecondary]) {
        const base = normalizeFranchiseBaseTitle(rawTitle);
        if (base.length >= 4) {
          const group = index.byBaseTitle.get(base) ?? [];
          for (const candidate of group) {
            if (
              candidate !== direct &&
              String(candidate.externalAnimeId ?? '') !== String(item.externalAnimeId) &&
              (item.malId == null || candidate.malId !== item.malId)
            ) {
              matchedPrequels.push(candidate);
            }
          }
        }
      }
    }
  }

  const bestPrequel = pickBestPrequelCandidate(matchedPrequels);
  const prequelMatch: SeasonalPrequelMatch | null = bestPrequel
    ? {
        prequelTitle: bestPrequel.title,
        watchStatus: bestPrequel.watchStatus,
        watchedEpisodes: bestPrequel.watchedEpisodes,
        totalEpisodes: bestPrequel.totalEpisodes,
        personalRating: bestPrequel.personalRating,
        state: classifyPrequelState(bestPrequel),
      }
    : null;

  const { prequels, ...rest } = item;

  return {
    ...rest,
    isSequel: prequels.length > 0 || prequelMatch != null,
    userEntry,
    prequelMatch,
  };
}
