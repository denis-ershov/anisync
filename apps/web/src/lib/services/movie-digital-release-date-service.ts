import { cacheRead, cacheWrite } from '@/lib/cache/store';
import {
  isDigitalAvailabilityEntry,
  toDateOnly,
  type TmdbMovieReleaseDates,
} from '@/lib/integrations/tmdb/digital-release-dates';
import {
  getMovieDigitalReleaseDatesByTmdb,
  isTraktEnabled,
} from '@/lib/integrations/trakt/client';
import {
  getMovieReleaseDateByTmdb,
  isWatchmodeEnabled,
} from '@/lib/integrations/watchmode/client';
import { createLogger } from '@/lib/observability/logger';
import {
  pickEarliestDigitalCandidate,
  type AggregatedMovieDigitalRelease,
  type DigitalReleaseCandidate,
} from '@/lib/services/movie-digital-release-pick';

export type {
  AggregatedMovieDigitalRelease,
  DigitalReleaseCandidate,
  DigitalReleaseSource,
} from '@/lib/services/movie-digital-release-pick';
export { pickEarliestDigitalCandidate } from '@/lib/services/movie-digital-release-pick';

const log = createLogger('services:movie-digital-release-date');

const CANDIDATES_CACHE_TTL_MS = Number.parseInt(
  process.env.TMDB_RELEASE_DATES_CACHE_TTL_MS ?? '3600000',
  10,
);

function tmdbCandidatesFromPayload(payload: TmdbMovieReleaseDates): DigitalReleaseCandidate[] {
  const candidates: DigitalReleaseCandidate[] = [];

  for (const region of payload.results) {
    for (const entry of region.release_dates ?? []) {
      if (!isDigitalAvailabilityEntry(entry)) {
        continue;
      }

      const date = toDateOnly(entry.release_date);
      if (!date) {
        continue;
      }

      candidates.push({
        date,
        source: 'tmdb',
        region: region.iso_3166_1,
        label: entry.note ?? null,
      });
    }
  }

  return candidates;
}

async function fetchTmdbReleaseDatesPayload(tmdbId: number): Promise<TmdbMovieReleaseDates | null> {
  const { fetchMovieReleaseDatesPayload } = await import('@/lib/integrations/tmdb/client');
  return fetchMovieReleaseDatesPayload(tmdbId, { throwOnError: true });
}

async function loadTmdbCandidates(
  tmdbId: number,
): Promise<{ ok: boolean; candidates: DigitalReleaseCandidate[]; error?: unknown }> {
  try {
    const payload = await fetchTmdbReleaseDatesPayload(tmdbId);
    if (!payload) {
      return { ok: true, candidates: [] };
    }
    return { ok: true, candidates: tmdbCandidatesFromPayload(payload) };
  } catch (err) {
    log.error({ err, tmdbId }, 'Failed to load TMDB release dates for aggregation');
    return { ok: false, candidates: [], error: err };
  }
}

export type MovieDigitalResolveResult =
  | { status: 'ok'; date: string | null; result: AggregatedMovieDigitalRelease | null }
  | { status: 'error'; error: unknown };

export class MovieDigitalReleaseDateService {
  /** Собирает digital candidates из TMDB + Watchmode + Trakt (US). */
  static async collectCandidatesWithStatus(tmdbId: number): Promise<
    | { status: 'ok'; candidates: DigitalReleaseCandidate[] }
    | { status: 'error'; error: unknown }
  > {
    const cacheKey = `movie:digital:candidates:v3:${tmdbId}`;
    const cached = await cacheRead<{ value: DigitalReleaseCandidate[] }>(cacheKey);
    if (cached) {
      return { status: 'ok', candidates: cached.value };
    }

    const [tmdbResult, watchmodeDate, traktDates] = await Promise.all([
      loadTmdbCandidates(tmdbId),
      isWatchmodeEnabled()
        ? getMovieReleaseDateByTmdb(tmdbId).catch(() => null)
        : Promise.resolve(null),
      isTraktEnabled()
        ? getMovieDigitalReleaseDatesByTmdb(tmdbId).catch(() => [])
        : Promise.resolve([]),
    ]);

    const candidates: DigitalReleaseCandidate[] = [...tmdbResult.candidates];

    if (watchmodeDate) {
      candidates.push({
        date: watchmodeDate.slice(0, 10),
        source: 'watchmode',
        region: 'US',
        label: 'watchmode',
      });
    }

    for (const date of traktDates) {
      candidates.push({
        date,
        source: 'trakt',
        region: 'US',
        label: 'trakt',
      });
    }

    // Если основной источник (TMDB) упал и альтернативные источники не дали ни одного кандидата —
    // считаем это временным сбоем, НЕ кешируем пустой список и НЕ стираем сохранённую дату в БД.
    if (!tmdbResult.ok && candidates.length === 0) {
      return { status: 'error', error: tmdbResult.error ?? new Error('TMDB unavailable') };
    }

    await cacheWrite(cacheKey, { value: candidates }, CANDIDATES_CACHE_TTL_MS);
    return { status: 'ok', candidates };
  }

  static async collectCandidates(tmdbId: number): Promise<DigitalReleaseCandidate[]> {
    const res = await this.collectCandidatesWithStatus(tmdbId);
    return res.status === 'ok' ? res.candidates : [];
  }

  /** Earliest digital среди всех источников (без окна), с явным разделением ok/error. */
  static async resolveDisplayWithStatus(tmdbId: number): Promise<MovieDigitalResolveResult> {
    const collected = await this.collectCandidatesWithStatus(tmdbId);
    if (collected.status === 'error') {
      return collected;
    }
    const result = pickEarliestDigitalCandidate(collected.candidates);
    return { status: 'ok', date: result?.date ?? null, result };
  }

  /** Earliest digital среди всех источников (без окна). */
  static async resolveDisplay(tmdbId: number): Promise<string | null> {
    const res = await this.resolveDisplayWithStatus(tmdbId);
    return res.status === 'ok' ? res.date : null;
  }

  /** Earliest digital в окне [from, toExclusive) среди всех источников. */
  static async resolveInWindow(
    tmdbId: number,
    from: string,
    toExclusive: string,
  ): Promise<AggregatedMovieDigitalRelease | null> {
    return this.resolve(tmdbId, from, toExclusive);
  }

  static async resolve(
    tmdbId: number,
    from?: string,
    toExclusive?: string,
  ): Promise<AggregatedMovieDigitalRelease | null> {
    const candidates = await this.collectCandidates(tmdbId);
    return pickEarliestDigitalCandidate(candidates, from, toExclusive);
  }
}
