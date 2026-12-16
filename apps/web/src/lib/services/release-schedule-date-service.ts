import { cacheRead, cacheWrite } from '@/lib/cache/store';
import {
  MovieDigitalReleaseDateService,
  pickEarliestDigitalCandidate,
} from '@/lib/services/movie-digital-release-date-service';
import {
  findContentByImdb,
  getScheduleWindow,
  getShowScheduleEpisode,
} from '@/lib/integrations/tmdb';
import { getNextEpisodeInRange } from '@/lib/integrations/tvmaze/client';
import { createLogger } from '@/lib/observability/logger';
import type { ReleaseContentType, ReleaseScheduleSlot } from '@/lib/releases/schedule-types';
import { MediaExternalIdsService } from '@/lib/services/media-external-ids-service';

const log = createLogger('services:release-schedule-date');

const SCHEDULE_CACHE_TTL_MS = Number.parseInt(process.env.RELEASES_SCHEDULE_SLOT_TTL_MS ?? '3600000', 10);

async function resolveImdbId(tmdbId: number, type: ReleaseContentType): Promise<string | null> {
  const mediaType = type === 'movie' ? 'movie' : 'show';
  const cached = await MediaExternalIdsService.findOne({
    mediaType,
    tmdbId: String(tmdbId),
  });
  if (cached?.imdbId) {
    return cached.imdbId;
  }

  try {
    const { getContentDetail } = await import('@/lib/integrations/tmdb');
    const detail = await getContentDetail(tmdbId, type, 'en');
    return detail.imdbId ?? null;
  } catch (err) {
    log.error({ err, tmdbId, type }, 'Failed to resolve IMDb id');
    return null;
  }
}

export type ScheduleResolveOutcome =
  | { status: 'ok'; slot: ReleaseScheduleSlot | null }
  | { status: 'error'; error: unknown };

export class ReleaseScheduleDateService {
  static async resolveMovieWithStatus(
    tmdbId: number,
    now = new Date()
  ): Promise<ScheduleResolveOutcome> {
    const { from, toExclusive } = getScheduleWindow(now);
    const cacheKey = `releases:schedule:movie:v2:${tmdbId}:${from}:${toExclusive}`;
    const cachedWrap = await cacheRead<{ value: ReleaseScheduleSlot | null }>(cacheKey);
    if (cachedWrap) {
      return { status: 'ok', slot: cachedWrap.value };
    }

    const collected = await MovieDigitalReleaseDateService.collectCandidatesWithStatus(tmdbId);
    if (collected.status === 'error') {
      return { status: 'error', error: collected.error };
    }

    const aggregated = pickEarliestDigitalCandidate(collected.candidates, from, toExclusive);
    const slot: ReleaseScheduleSlot | null = aggregated
      ? { calendarDate: aggregated.date, source: aggregated.source }
      : null;

    await cacheWrite(cacheKey, { value: slot }, SCHEDULE_CACHE_TTL_MS);
    return { status: 'ok', slot };
  }

  static async resolveMovie(
    tmdbId: number,
    now = new Date()
  ): Promise<ReleaseScheduleSlot | null> {
    const res = await this.resolveMovieWithStatus(tmdbId, now);
    return res.status === 'ok' ? res.slot : null;
  }

  static async resolveShowWithStatus(
    tmdbId: number,
    lang = 'en',
    now = new Date()
  ): Promise<ScheduleResolveOutcome> {
    const { from, toExclusive } = getScheduleWindow(now);
    const cacheKey = `releases:schedule:show:${tmdbId}:${lang}:${from}:${toExclusive}`;
    const cachedWrap = await cacheRead<{ value: ReleaseScheduleSlot | null }>(cacheKey);
    if (cachedWrap) {
      return { status: 'ok', slot: cachedWrap.value };
    }

    let slot: ReleaseScheduleSlot | null = null;
    let tmdbError: unknown = null;

    try {
      const tmdbEpisode = await getShowScheduleEpisode(tmdbId, lang);
      if (tmdbEpisode?.airDate) {
        slot = {
          calendarDate: tmdbEpisode.airDate,
          season: tmdbEpisode.season,
          episode: tmdbEpisode.episode,
          source: 'tmdb',
        };
      }
    } catch (err) {
      tmdbError = err;
      log.warn({ err, tmdbId, lang }, 'Failed to fetch TMDB show schedule episode');
    }

    if (!slot) {
      const imdbId = await resolveImdbId(tmdbId, 'show');
      if (imdbId) {
        try {
          const tvmaze = await getNextEpisodeInRange(imdbId, from, toExclusive);
          if (tvmaze?.airDate) {
            slot = {
              calendarDate: tvmaze.airDate,
              instant: tvmaze.airstamp,
              season: tvmaze.season,
              episode: tvmaze.episode,
              source: 'tvmaze',
            };
          }
        } catch (err) {
          log.warn({ err, tmdbId, imdbId }, 'Failed to fetch TVmaze next episode');
        }
      }
    } else {
      // Enrich with TVmaze airstamp when possible
      const imdbId = await resolveImdbId(tmdbId, 'show');
      if (imdbId) {
        const tvmaze = await getNextEpisodeInRange(imdbId, from, toExclusive).catch(() => null);
        if (
          tvmaze?.airstamp &&
          tvmaze.season === slot.season &&
          tvmaze.episode === slot.episode
        ) {
          slot = { ...slot, instant: tvmaze.airstamp };
        } else if (
          tvmaze?.airDate &&
          Math.abs(Date.parse(tvmaze.airDate) - Date.parse(slot.calendarDate)) > 86400000
        ) {
          // Prefer TVmaze when dates diverge by >1 day
          slot = {
            calendarDate: tvmaze.airDate,
            instant: tvmaze.airstamp,
            season: tvmaze.season,
            episode: tvmaze.episode,
            source: 'tvmaze',
          };
        }
      }
    }

    // Если TMDB упал и fallback (TVmaze) не нашёл дату — считаем это временным сбоем,
    // НЕ кешируем null и НЕ затираем существующую дату в БД.
    if (tmdbError && !slot) {
      return { status: 'error', error: tmdbError };
    }

    await cacheWrite(cacheKey, { value: slot }, SCHEDULE_CACHE_TTL_MS);
    return { status: 'ok', slot };
  }

  static async resolveShow(
    tmdbId: number,
    lang = 'en',
    now = new Date()
  ): Promise<ReleaseScheduleSlot | null> {
    const res = await this.resolveShowWithStatus(tmdbId, lang, now);
    return res.status === 'ok' ? res.slot : null;
  }

  static async resolveWithStatus(
    tmdbId: number,
    type: ReleaseContentType,
    lang = 'en',
    now = new Date()
  ): Promise<ScheduleResolveOutcome> {
    if (type === 'movie') {
      return this.resolveMovieWithStatus(tmdbId, now);
    }
    return this.resolveShowWithStatus(tmdbId, lang, now);
  }

  static async resolve(
    tmdbId: number,
    type: ReleaseContentType,
    lang = 'en',
    now = new Date()
  ): Promise<ReleaseScheduleSlot | null> {
    const res = await this.resolveWithStatus(tmdbId, type, lang, now);
    return res.status === 'ok' ? res.slot : null;
  }

  /** Resolve TMDB id from IMDb (for catalog merge). */
  static async resolveTmdbFromImdb(imdbId: string, lang = 'en') {
    return findContentByImdb(imdbId, lang);
  }
}
