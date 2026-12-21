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
  url?: string | null;
  relationKind?: string | null;
};

export type SeasonalRawAnime = {
  externalAnimeId: string;
  malId: number | null;
  service: IntegrationServiceName;
  sourceServices?: IntegrationServiceName[];
  externalIds?: Partial<Record<IntegrationServiceName, string>>;
  urls?: Partial<Record<IntegrationServiceName, string>>;
  title: string;
  titleSecondary: string | null;
  titleAliases?: string[];
  coverImage: string | null;
  bannerImage?: string | null;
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
  entryId?: number;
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
  prequelUrl: string | null;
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
  entryId?: number;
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

const ROMAN_SEASON_MAP: Record<string, string> = {
  ii: '2',
  iii: '3',
  iv: '4',
  v: '5',
  vi: '6',
};

const SOURCE_MERGE_PRIORITY: Record<IntegrationServiceName, number> = {
  shikimori: 1,
  myanimelist: 2,
  anilist: 3,
};

/**
 * Каноническая нормализация названия для дедупликации сезонного каталога:
 * - снимает диакритику (ō → o, ū → u, é → e),
 * - унифицирует маркеры сезона (3rd Season / Season 3 / 3 сезон / 第3期 / III → s3) и части (Part 2 / Cour 2 / 第2クール → p2),
 * - убирает японскую и латинскую пунктуацию и лишние пробелы.
 */
export function normalizeExactSeasonTitle(title: string | null | undefined): string {
  if (!title) return '';
  let s = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  // CJK-маркеры сезона и кура
  s = s
    .replace(/第\s*(\d+)\s*期/g, ' s$1 ')
    .replace(/(\d+)\s*期/g, ' s$1 ')
    .replace(/第\s*(\d+)\s*クール/g, ' p$1 ');

  // Унификация EN/RU обозначений сезона и части
  s = s
    .replace(/\b(?:season\s*(\d+)|(\d+)(?:st|nd|rd|th)\s+season|s(\d+))\b/gi, (_, a, b, c) => ` s${a || b || c} `)
    .replace(/(?:^|[^a-zа-яё0-9])(?:сезон\s*(\d+)|(\d+)\s*сезон)(?=[^a-zа-яё0-9]|$)/gi, (_, a, b) => ` s${a || b} `)
    .replace(/\b(?:part\s*(\d+)|(\d+)(?:st|nd|rd|th)\s+(?:part|cour)|cour\s*(\d+))\b/gi, (_, a, b, c) => ` p${a || b || c} `)
    .replace(/(?:^|[^a-zа-яё0-9])(?:часть\s*(\d+)|(\d+)\s*часть)(?=[^a-zа-яё0-9]|$)/gi, (_, a, b) => ` p${a || b} `)
    .replace(/[×✕☆♥♪★!?:;\-–—.,'"()[\]{}/\\~`・～〜「」『』〈〉《》【】＆&／+*=°]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Римские цифры в конце строки (например, "Overlord IV" → "overlord s4")
  s = s.replace(/\s+(ii|iii|iv|v|vi)$/i, (_, roman: string) => ` s${ROMAN_SEASON_MAP[roman.toLowerCase()] ?? roman}`);
  // Одиночная цифра сезона в конце строки (например, "Dandadan 3" → "dandadan s3", но не годы 2026)
  s = s.replace(/\s+([2-9]|1[0-5])$/, ' s$1');

  return s.replace(/\s+/g, ' ').trim();
}

/**
 * Компактный ключ без пробелов — склеивает варианты вроде "Dan Da Dan Season 3" и "Dandadan 3rd Season".
 */
export function normalizeCompactSeasonTitle(title: string | null | undefined): string {
  const canonical = normalizeExactSeasonTitle(title);
  return canonical.replace(/\s+/g, '');
}

/**
 * Фонетический компактный ключ для романизации (ou/oo/oh → o, uu → u, ei → e, wo → o, без ведущего артикля "the").
 */
export function normalizePhoneticCompactSeasonTitle(title: string | null | undefined): string {
  const canonical = normalizeExactSeasonTitle(title);
  if (!canonical) return '';
  const isCjk = /[\u3040-\u30ff\u3400-\u9fff]/.test(canonical);
  if (isCjk) {
    return canonical.replace(/\s+/g, '');
  }
  return canonical
    .replace(/^the\s+/, '')
    .replace(/\s+/g, '')
    .replace(/ou|oo|oh/g, 'o')
    .replace(/uu/g, 'u')
    .replace(/ei/g, 'e')
    .replace(/wo/g, 'o')
    .replace(/tch/g, 'ch');
}

function isCjkText(value: string): boolean {
  return /[\u3040-\u30ff\u3400-\u9fff]/.test(value);
}

type SeasonPartSignature = {
  season: string | null;
  part: string | null;
  unit: string | null;
};

function extractSeasonPartSignature(variants: string[]): SeasonPartSignature {
  let season: string | null = null;
  let part: string | null = null;
  let unit: string | null = null;

  for (const raw of variants) {
    const exact = normalizeExactSeasonTitle(raw);
    if (!exact) continue;
    if (!season) {
      const m = exact.match(/(?:^|\s)s(\d{1,2})(?:\s|$)/);
      if (m) season = m[1];
    }
    if (!part) {
      const m = exact.match(/(?:^|\s)p(\d{1,2})(?:\s|$)/);
      if (m) part = m[1];
    }
    if (!unit) {
      const m = exact.match(/\b(file|vol|stage|movie|film|chapter|episode)\s+(\d{1,2})\b/);
      if (m) unit = `${m[1]}:${m[2]}`;
    }
  }

  return { season, part, unit };
}

function hasIncompatibleSeasonPartSignature(a: SeasonPartSignature, b: SeasonPartSignature): boolean {
  if (a.season && b.season && a.season !== b.season) return true;
  if (a.part && b.part && a.part !== b.part) return true;
  if (a.unit && b.unit && a.unit !== b.unit) return true;
  // Один явно указывает сезон >= 2 (или часть >= 2 / file N), а второй — нет
  if ((a.season && Number(a.season) >= 2 && !b.season) || (b.season && Number(b.season) >= 2 && !a.season)) {
    return true;
  }
  if ((a.part && Number(a.part) >= 2 && !b.part) || (b.part && Number(b.part) >= 2 && !a.part)) {
    return true;
  }
  if ((a.unit && !b.unit) || (b.unit && !a.unit)) {
    return true;
  }
  return false;
}

function collectSeasonTitleVariants(item: Pick<SeasonalRawAnime, 'title' | 'titleSecondary' | 'titleAliases'>): string[] {
  const set = new Set<string>();
  for (const raw of [item.title, item.titleSecondary, ...(item.titleAliases ?? [])]) {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) continue;
    set.add(trimmed);
    const withoutYear = trimmed.replace(/\s*\((?:19|20)\d{2}\)\s*$/g, '').trim();
    if (withoutYear && withoutYear !== trimmed) {
      set.add(withoutYear);
    }
  }
  return Array.from(set);
}

function extractSubtitleCompactKeys(variants: string[]): string[] {
  const keys = new Set<string>();
  for (const raw of variants) {
    // Разделители префикса франшизы: "Monster Strike: Mera×Death..." или "モンスターストライク メラ×デス..."
    const sepMatch = raw.match(/^[^:：\-–—]{3,40}[:：]\s*(.+)$/) || raw.match(/^[^\-–—]{3,40}\s+[\-–—]\s+(.+)$/);
    if (sepMatch?.[1]) {
      const sub = normalizeCompactSeasonTitle(sepMatch[1]);
      if (isCjkText(sub) ? sub.length >= 6 : sub.length >= 12) {
        keys.add(sub);
      }
    }
  }
  return Array.from(keys);
}

function canMergeByTitle(existing: SeasonalRawAnime, incoming: SeasonalRawAnime): boolean {
  // Никогда не склеиваем по названию два разных тайтла с разными MAL ID
  if (
    existing.malId != null &&
    incoming.malId != null &&
    existing.malId > 0 &&
    incoming.malId > 0 &&
    existing.malId !== incoming.malId
  ) {
    return false;
  }
  // Внутри одного и того же сервиса разные externalAnimeId не склеиваем по названию
  if (
    existing.service === incoming.service &&
    existing.externalAnimeId !== incoming.externalAnimeId
  ) {
    return false;
  }
  return true;
}

function mergeIntoExisting(existing: SeasonalRawAnime, incoming: SeasonalRawAnime): void {
  const incomingVariants = collectSeasonTitleVariants(incoming);

  const sources = new Set(existing.sourceServices ?? [existing.service]);
  for (const src of incoming.sourceServices ?? [incoming.service]) {
    sources.add(src);
  }
  existing.sourceServices = Array.from(sources);

  const mergedAliases = new Set([
    ...collectSeasonTitleVariants(existing),
    ...incomingVariants,
  ]);
  existing.titleAliases = Array.from(mergedAliases);

  existing.externalIds = {
    ...(existing.externalIds ?? { [existing.service]: existing.externalAnimeId }),
    ...(incoming.externalIds ?? {}),
    [incoming.service]: incoming.externalAnimeId,
  };
  if (incoming.url || incoming.urls) {
    existing.urls = {
      ...(existing.urls ?? (existing.url ? { [existing.service]: existing.url } : {})),
      ...(incoming.urls ?? {}),
      ...(incoming.url ? { [incoming.service]: incoming.url } : {}),
    };
  }

  // Дополняем недостающие метаданные из вторичного источника
  if (!existing.malId && incoming.malId) {
    existing.malId = incoming.malId;
  }
  if (!existing.coverImage && incoming.coverImage) {
    existing.coverImage = incoming.coverImage;
  }
  if (!existing.bannerImage && incoming.bannerImage) {
    existing.bannerImage = incoming.bannerImage;
  }
  if (!existing.titleSecondary && incoming.title && incoming.title !== existing.title) {
    existing.titleSecondary = incoming.title;
  }
  if ((existing.score == null || existing.score <= 0) && incoming.score != null && incoming.score > 0) {
    existing.score = incoming.score;
  }
  if ((existing.episodes == null || existing.episodes <= 0) && incoming.episodes != null && incoming.episodes > 0) {
    existing.episodes = incoming.episodes;
  }
  if (
    (existing.episodesAired == null || existing.episodesAired <= 0) &&
    incoming.episodesAired != null &&
    incoming.episodesAired > 0
  ) {
    existing.episodesAired = incoming.episodesAired;
  }
  if (!existing.airedOn && incoming.airedOn) {
    existing.airedOn = incoming.airedOn;
  }
  if (!existing.description && incoming.description) {
    existing.description = incoming.description;
  }
  if (existing.genres.length === 0 && incoming.genres.length > 0) {
    existing.genres = [...incoming.genres];
  }
  if (existing.studios.length === 0 && incoming.studios.length > 0) {
    existing.studios = [...incoming.studios];
  }

  // Объединяем связи приквелов без дубликатов (по malId или externalAnimeId)
  const seenPrequelMal = new Set(
    existing.prequels.map((p) => p.malId).filter((id): id is number => id != null && id > 0),
  );
  const seenPrequelExt = new Set(existing.prequels.map((p) => p.externalAnimeId));
  for (const prequel of incoming.prequels) {
    const dupByMal = prequel.malId != null && seenPrequelMal.has(prequel.malId);
    const dupByExt = seenPrequelExt.has(prequel.externalAnimeId);
    if (!dupByMal && !dupByExt) {
      existing.prequels.push(prequel);
      if (prequel.malId != null) seenPrequelMal.add(prequel.malId);
      seenPrequelExt.add(prequel.externalAnimeId);
    }
  }
}

/**
 * Объединяет сезонные списки аниме из всех подключённых источников с многоуровневой дедупликацией:
 * 1) `service:externalAnimeId` (дубли на стыке страниц) и `malId` (точное совпадение);
 * 2) каноническое название по всем алиасам (`title`, `titleSecondary`, `titleAliases`: ru/en/romaji/native/synonyms);
 * 3) компактный ключ без пробелов (`dan da dan s3` ↔ `dandadan s3`) и фонетическая романизация (`ou`↔`o`, `uu`↔`u`);
 * 4) подзаголовок без префикса франшизы / безопасный containment-матч между разными сервисами (с защитой от склейки разных `malId` и разных сезонов/частей).
 * При слиянии приоритет метаданных — у `primaryService`, отсутствующие поля, алиасы и связи
 * `prequels` дополняются из остальных источников, а индекс перерегистрируется.
 */
export function mergeAndDeduplicateSeasonalAnime(
  batchesBySource: Array<{ service: IntegrationServiceName; items: SeasonalRawAnime[] }>,
  primaryService: IntegrationServiceName,
): SeasonalRawAnime[] {
  const ordered = [...batchesBySource].sort((a, b) => {
    if (a.service === primaryService && b.service !== primaryService) return -1;
    if (b.service === primaryService && a.service !== primaryService) return 1;
    return (SOURCE_MERGE_PRIORITY[a.service] ?? 9) - (SOURCE_MERGE_PRIORITY[b.service] ?? 9);
  });

  const merged: SeasonalRawAnime[] = [];
  const byServiceExtId = new Map<string, SeasonalRawAnime>();
  const byMalId = new Map<number, SeasonalRawAnime>();
  const byExactTitle = new Map<string, SeasonalRawAnime[]>();
  const byCompactTitle = new Map<string, SeasonalRawAnime[]>();
  const byPhoneticTitle = new Map<string, SeasonalRawAnime[]>();
  const bySubtitleKey = new Map<string, SeasonalRawAnime[]>();
  const compactKeysByItem = new Map<SeasonalRawAnime, string[]>();
  const signatureByItem = new Map<SeasonalRawAnime, SeasonPartSignature>();

  const pushToBucket = (map: Map<string, SeasonalRawAnime[]>, key: string, target: SeasonalRawAnime) => {
    const list = map.get(key);
    if (!list) {
      map.set(key, [target]);
    } else if (!list.includes(target)) {
      list.push(target);
    }
  };

  const registerKeys = (target: SeasonalRawAnime) => {
    byServiceExtId.set(`${target.service}:${target.externalAnimeId}`, target);
    for (const [svc, extId] of Object.entries(target.externalIds ?? {})) {
      if (extId) byServiceExtId.set(`${svc}:${extId}`, target);
    }
    if (target.malId != null && Number.isFinite(target.malId) && target.malId > 0) {
      byMalId.set(target.malId, target);
    }
    const variants = collectSeasonTitleVariants(target);
    signatureByItem.set(target, extractSeasonPartSignature(variants));
    const compactSet = new Set<string>();

    for (const raw of variants) {
      const exactKey = normalizeExactSeasonTitle(raw);
      if (exactKey.length >= 3) {
        pushToBucket(byExactTitle, exactKey, target);
      }
      const compactKey = normalizeCompactSeasonTitle(raw);
      const isCjk = isCjkText(compactKey);
      if (isCjk ? compactKey.length >= 2 : compactKey.length >= 5) {
        pushToBucket(byCompactTitle, compactKey, target);
        if (isCjk ? compactKey.length >= 6 : compactKey.length >= 12) {
          compactSet.add(compactKey);
        }
      }
      const phoneticKey = normalizePhoneticCompactSeasonTitle(raw);
      if (!isCjk && phoneticKey.length >= 8) {
        pushToBucket(byPhoneticTitle, phoneticKey, target);
      }
    }

    for (const subKey of extractSubtitleCompactKeys(variants)) {
      pushToBucket(bySubtitleKey, subKey, target);
    }

    compactKeysByItem.set(target, Array.from(compactSet));
  };

  const findInBucket = (
    map: Map<string, SeasonalRawAnime[]>,
    key: string,
    incoming: SeasonalRawAnime,
    requireCompatibleSignature: boolean,
    incomingSig: SeasonPartSignature,
  ): SeasonalRawAnime | undefined => {
    const list = map.get(key);
    if (!list) return undefined;
    for (const candidate of list) {
      if (!canMergeByTitle(candidate, incoming)) continue;
      if (requireCompatibleSignature) {
        const candSig = signatureByItem.get(candidate) ?? { season: null, part: null, unit: null };
        if (hasIncompatibleSeasonPartSignature(candSig, incomingSig)) continue;
      }
      return candidate;
    }
    return undefined;
  };

  for (const batch of ordered) {
    for (const incoming of batch.items) {
      let existing: SeasonalRawAnime | undefined;

      // 1) Точный ключ сервис+ID или malId
      existing = byServiceExtId.get(`${incoming.service}:${incoming.externalAnimeId}`);
      if (!existing && incoming.malId != null && Number.isFinite(incoming.malId) && incoming.malId > 0) {
        existing = byMalId.get(incoming.malId);
      }

      const incomingVariants = collectSeasonTitleVariants(incoming);
      const incomingSig = extractSeasonPartSignature(incomingVariants);

      // 2) Точный канонический ключ названия
      if (!existing) {
        for (const raw of incomingVariants) {
          const exactKey = normalizeExactSeasonTitle(raw);
          if (exactKey.length >= 3) {
            const hit = findInBucket(byExactTitle, exactKey, incoming, false, incomingSig);
            if (hit) {
              existing = hit;
              break;
            }
          }
        }
      }

      // 3) Компактный ключ без пробелов
      if (!existing) {
        for (const raw of incomingVariants) {
          const compactKey = normalizeCompactSeasonTitle(raw);
          const isCjk = isCjkText(compactKey);
          if (isCjk ? compactKey.length >= 2 : compactKey.length >= 5) {
            const hit = findInBucket(byCompactTitle, compactKey, incoming, false, incomingSig);
            if (hit) {
              existing = hit;
              break;
            }
          }
        }
      }

      // 4) Фонетический ключ романизации (ou↔o, uu↔u, ei↔e)
      if (!existing) {
        for (const raw of incomingVariants) {
          const phoneticKey = normalizePhoneticCompactSeasonTitle(raw);
          if (!isCjkText(phoneticKey) && phoneticKey.length >= 8) {
            const hit = findInBucket(byPhoneticTitle, phoneticKey, incoming, true, incomingSig);
            if (hit) {
              existing = hit;
              break;
            }
          }
        }
      }

      // 5) Совпадение подзаголовка без префикса франшизы (например "Monster Strike: Mera×Death..." ↔ "Mera×Death...")
      if (!existing) {
        const incomingCompactLong = incomingVariants
          .map(normalizeCompactSeasonTitle)
          .filter((k) => (isCjkText(k) ? k.length >= 6 : k.length >= 12));
        const incomingSubKeys = extractSubtitleCompactKeys(incomingVariants);

        for (const key of incomingCompactLong) {
          const hit = findInBucket(bySubtitleKey, key, incoming, true, incomingSig);
          if (hit) {
            existing = hit;
            break;
          }
        }
        if (!existing) {
          for (const subKey of incomingSubKeys) {
            const hit = findInBucket(byCompactTitle, subKey, incoming, true, incomingSig);
            if (hit) {
              existing = hit;
              break;
            }
          }
        }

        // 6) Безопасный containment-матч для разных сервисов при отсутствии malId у одного из них
        if (!existing && incomingCompactLong.length > 0) {
          outer: for (const candidate of merged) {
            if (!canMergeByTitle(candidate, incoming)) continue;
            if (candidate.sourceServices?.includes(incoming.service)) continue;
            const candSig = signatureByItem.get(candidate) ?? { season: null, part: null, unit: null };
            if (hasIncompatibleSeasonPartSignature(candSig, incomingSig)) continue;
            const candKeys = compactKeysByItem.get(candidate) ?? [];
            for (const inKey of incomingCompactLong) {
              const inIsCjk = isCjkText(inKey);
              for (const candKey of candKeys) {
                if (inIsCjk !== isCjkText(candKey)) continue;
                const minLen = Math.min(inKey.length, candKey.length);
                const maxLen = Math.max(inKey.length, candKey.length);
                if (minLen < (inIsCjk ? 7 : 12)) continue;
                if (minLen / maxLen < 0.6) continue;
                if (candKey.includes(inKey) || inKey.includes(candKey)) {
                  existing = candidate;
                  break outer;
                }
              }
            }
          }
        }
      }

      if (!existing) {
        const clone: SeasonalRawAnime = {
          ...incoming,
          titleAliases: incomingVariants,
          sourceServices: incoming.sourceServices?.length
            ? [...incoming.sourceServices]
            : [incoming.service],
          externalIds: {
            ...(incoming.externalIds ?? {}),
            [incoming.service]: incoming.externalAnimeId,
          },
          urls: incoming.url
            ? { ...(incoming.urls ?? {}), [incoming.service]: incoming.url }
            : { ...(incoming.urls ?? {}) },
          genres: [...incoming.genres],
          studios: [...incoming.studios],
          prequels: [...incoming.prequels],
        };
        merged.push(clone);
        registerKeys(clone);
        continue;
      }

      mergeIntoExisting(existing, incoming);
      registerKeys(existing);
    }
  }

  return merged;
}

function buildProviderAnimeUrl(
  service: IntegrationServiceName,
  externalId: string | null | undefined,
  malId: number | null | undefined,
): string | null {
  if (service === 'shikimori') {
    const id = externalId || (malId ? String(malId) : null);
    return id ? `https://shikimori.one/animes/${encodeURIComponent(id)}` : null;
  }
  if (service === 'anilist') {
    return externalId ? `https://anilist.co/anime/${encodeURIComponent(externalId)}` : null;
  }
  if (service === 'myanimelist') {
    const id = malId ? String(malId) : externalId;
    return id ? `https://myanimelist.net/anime/${encodeURIComponent(id)}` : null;
  }
  return null;
}

export function matchSeasonalItemWithLibrary(
  item: SeasonalRawAnime,
  index: LibraryMatchIndex,
): SeasonalAnimeItem {
  const externalCandidates = [
    String(item.externalAnimeId),
    ...Object.values(item.externalIds ?? {}).map((v) => String(v)),
  ];
  let direct: LibraryMatchCandidate | null = null;
  for (const extId of externalCandidates) {
    const hit = index.byExternalId.get(extId);
    if (hit) {
      direct = hit;
      break;
    }
  }
  if (!direct && item.malId != null) {
    direct = index.byMalId.get(item.malId) ?? null;
  }

  const userEntry: SeasonalUserEntry | null = direct
    ? {
        entryId: direct.entryId,
        watchStatus: direct.watchStatus,
        watchedEpisodes: direct.watchedEpisodes,
        totalEpisodes: direct.totalEpisodes ?? item.episodes,
        personalRating: direct.personalRating,
        isContinuing: direct.watchStatus === 'watching' || direct.watchStatus === 'rewatching',
        isOnHold: direct.watchStatus === 'on_hold',
      }
    : null;

  const matchedPrequels: Array<{
    candidate: LibraryMatchCandidate;
    fallbackTitle?: string | null;
    fallbackUrl?: string | null;
  }> = [];

  for (const prequel of item.prequels) {
    const byExt = index.byExternalId.get(String(prequel.externalAnimeId));
    const byMal = prequel.malId != null ? index.byMalId.get(prequel.malId) : undefined;
    const hit = byExt ?? byMal;
    if (hit && hit !== direct) {
      matchedPrequels.push({
        candidate: hit,
        fallbackTitle: prequel.title,
        fallbackUrl: prequel.url ?? null,
      });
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
              matchedPrequels.push({ candidate });
            }
          }
        }
      }
    }
  }

  const bestPrequel = pickBestPrequelCandidate(matchedPrequels.map((m) => m.candidate));
  const bestPrequelMeta = bestPrequel
    ? matchedPrequels.find((m) => m.candidate === bestPrequel)
    : undefined;
  const prequelMatch: SeasonalPrequelMatch | null = bestPrequel
    ? {
        prequelTitle: bestPrequel.title || bestPrequelMeta?.fallbackTitle || '',
        prequelUrl:
          bestPrequelMeta?.fallbackUrl ??
          buildProviderAnimeUrl(item.service, bestPrequel.externalAnimeId, bestPrequel.malId),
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
