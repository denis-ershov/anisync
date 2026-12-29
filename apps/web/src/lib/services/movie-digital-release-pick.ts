import { inDateRange } from '@/lib/integrations/tmdb/digital-release-dates';
import type { ReleaseScheduleSource } from '@/lib/releases/schedule-types';

export type DigitalReleaseSource = ReleaseScheduleSource | 'watchmode';

export type DigitalReleaseCandidate = {
  date: string;
  source: DigitalReleaseSource;
  region?: string;
  label?: string | null;
};

export type AggregatedMovieDigitalRelease = {
  date: string;
  source: DigitalReleaseSource;
  candidates: DigitalReleaseCandidate[];
};

function sortCandidatesByDate(candidates: DigitalReleaseCandidate[]): DigitalReleaseCandidate[] {
  return [...candidates].sort((a, b) => a.date.localeCompare(b.date));
}

function earliestCandidate(
  candidates: DigitalReleaseCandidate[],
): DigitalReleaseCandidate | null {
  if (candidates.length === 0) {
    return null;
  }

  // Строгий приоритет подтверждённых digital-источников (TMDB type 4/6 SVOD, Trakt digital)
  // над нетипизированными источниками (например watchmode release_date = кинотеатральная дата).
  const typedDigital = candidates.filter((c) => c.source === 'tmdb' || c.source === 'trakt');
  const pool = typedDigital.length > 0 ? typedDigital : candidates;

  // Приоритет US региона
  const usCandidates = pool.filter((c) => c.region === 'US');
  if (usCandidates.length > 0) {
    return sortCandidatesByDate(usCandidates)[0] ?? null;
  }

  return sortCandidatesByDate(pool)[0] ?? null;
}

export function pickEarliestDigitalCandidate(
  candidates: DigitalReleaseCandidate[],
  from?: string,
  toExclusive?: string,
): AggregatedMovieDigitalRelease | null {
  const winner = earliestCandidate(candidates);
  if (!winner) {
    return null;
  }

  if (from && toExclusive) {
    if (!inDateRange(winner.date, from, toExclusive)) {
      return null;
    }
  }

  return { date: winner.date, source: winner.source, candidates };
}

