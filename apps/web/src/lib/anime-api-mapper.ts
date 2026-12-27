import type { Anime, IntegrationServiceName } from '@/lib/types';

type RawLibraryAnime = Record<string, unknown>;

const VALID_WATCH_STATUSES = new Set<Anime['watchStatus']>([
  'watching',
  'completed',
  'on_hold',
  'dropped',
  'planned',
  'rewatching',
  'not_interested',
]);

function normalizeWatchStatus(value: unknown): Anime['watchStatus'] {
  if (typeof value === 'string' && VALID_WATCH_STATUSES.has(value as Anime['watchStatus'])) {
    return value as Anime['watchStatus'];
  }
  return 'watching';
}

function parseReleaseYear(raw: RawLibraryAnime): number {
  const direct = Number(raw.releaseYear ?? raw.year);
  if (Number.isFinite(direct) && direct > 1900) return Math.floor(direct);
  const dateStr = String(raw.aired_on ?? raw.released_on ?? '');
  const parsed = Number.parseInt(dateStr.slice(0, 4), 10);
  if (Number.isFinite(parsed) && parsed > 1900) return parsed;
  return new Date().getFullYear();
}

/**
 * Единый адаптер для ответа `/api/user/anime` (snake_case `LibraryEntryView`)
 * и уже нормализованных объектов `Anime` (camelCase).
 */
export function mapLibraryEntryToAnime(raw: RawLibraryAnime): Anime {
  const titleRu =
    (typeof raw.titleRussian === 'string' && raw.titleRussian) ||
    (typeof raw.title === 'string' && raw.title) ||
    (typeof raw.title_en === 'string' && raw.title_en) ||
    'Untitled';

  const titleRomaji =
    (typeof raw.titleRomaji === 'string' && raw.titleRomaji) ||
    (typeof raw.title_en === 'string' && raw.title_en) ||
    (typeof raw.title === 'string' && raw.title) ||
    titleRu;

  const genresRaw = Array.isArray(raw.genres) ? raw.genres : [];
  const genres = genresRaw.map((g, idx) => {
    if (typeof g === 'string') {
      return { id: idx + 1, name: g };
    }
    const obj = (g ?? {}) as Record<string, unknown>;
    const numId = Number(obj.id);
    return {
      id: Number.isFinite(numId) ? numId : idx + 1,
      name: String(obj.russian ?? obj.name ?? ''),
    };
  });

  const studiosRaw = Array.isArray(raw.studios) ? raw.studios : [];
  const studios = studiosRaw
    .map((s) => {
      if (typeof s === 'string') return s;
      const obj = (s ?? {}) as Record<string, unknown>;
      return typeof obj.name === 'string' ? obj.name : '';
    })
    .filter(Boolean);

  const description = String(raw.description ?? raw.shortDescription ?? '');
  const nextEpisodeDate =
    typeof raw.nextEpisodeDate === 'string'
      ? raw.nextEpisodeDate
      : typeof raw.next_episode_date === 'string'
        ? raw.next_episode_date
        : null;

  const watchStatus = normalizeWatchStatus(raw.watchStatus ?? raw.watch_status);
  const numericId = Number(raw.id ?? raw.animeId ?? 0);
  const rawMalId = Number(raw.malId ?? raw.mal_id);
  const malId = Number.isFinite(rawMalId) && rawMalId > 0 ? Math.trunc(rawMalId) : null;
  const format =
    typeof raw.format === 'string' && raw.format
      ? raw.format
      : typeof raw.kind === 'string' && raw.kind
        ? raw.kind
        : null;

  return {
    id: Number.isFinite(numericId) ? numericId : 0,
    animeId: typeof raw.animeId === 'number' ? raw.animeId : undefined,
    malId,
    format,
    titleRomaji,
    titleRussian: titleRu,
    coverImage: String(raw.coverImage ?? raw.cover_image ?? ''),
    shortDescription:
      typeof raw.shortDescription === 'string' && raw.shortDescription
        ? raw.shortDescription
        : description.slice(0, 160),
    fullSynopsis:
      typeof raw.fullSynopsis === 'string' && raw.fullSynopsis
        ? raw.fullSynopsis
        : description,
    rating: Number(raw.rating ?? raw.score ?? 0) || 0,
    totalEpisodes: Number(raw.totalEpisodes ?? raw.episodes ?? 0) || 0,
    episodesAired:
      raw.episodesAired != null
        ? Number(raw.episodesAired)
        : raw.episodes_aired != null
          ? Number(raw.episodes_aired)
          : undefined,
    watchedEpisodes: Number(raw.watchedEpisodes ?? raw.watched_episodes ?? 0) || 0,
    status: String(raw.status ?? 'ongoing'),
    watchStatus,
    genres,
    releaseYear: parseReleaseYear(raw),
    nextEpisodeDate,
    isFavorite: Boolean(raw.isFavorite ?? raw.is_favorite),
    isNotInterested: Boolean(raw.isNotInterested ?? raw.is_not_interested),
    personalRating:
      raw.personalRating != null
        ? Number(raw.personalRating)
        : raw.personal_rating != null
          ? Number(raw.personal_rating)
          : null,
    userNotes: String(raw.userNotes ?? raw.user_notes ?? ''),
    userRateId:
      raw.userRateId != null
        ? String(raw.userRateId)
        : raw.user_rate_id != null
          ? String(raw.user_rate_id)
          : String(raw.id ?? ''),
    sourceService: (raw.sourceService ?? raw.source ?? undefined) as
      | IntegrationServiceName
      | undefined,
    studio: studios[0]
      ? { id: 1, name: studios[0] }
      : { id: 0, name: '' },
    outOfSync: Boolean(raw.outOfSync ?? raw.out_of_sync),
    syncState: (raw.syncState ?? raw.sync_state ?? undefined) as Anime['syncState'],
    serviceLinks: Array.isArray(raw.serviceLinks)
      ? (raw.serviceLinks as Anime['serviceLinks'])
      : undefined,
  };
}

export function mapLibraryResponseToAnimeList(payload: unknown): Anime[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { anime?: unknown }).anime)
      ? (payload as { anime: unknown[] }).anime
      : [];

  return list
    .filter((item): item is RawLibraryAnime => Boolean(item && typeof item === 'object'))
    .map(mapLibraryEntryToAnime);
}
