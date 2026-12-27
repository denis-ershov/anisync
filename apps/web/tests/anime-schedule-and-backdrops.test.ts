import test from 'node:test';
import assert from 'node:assert/strict';

import { formatFuzzyDate, isExactIsoDateString } from '../src/lib/integrations/provider-utils';
import {
  belongsToCatchingUp,
  belongsToScheduleDay,
  getAiredEarlierTodayInstant,
  getScheduleReleaseDateKey,
} from '../src/lib/integrations/schedule-day';
import { isWithinScheduleImportWindow } from '../src/lib/integrations/library-schedule-import';
import { pickBestTaizenArtworkBackdrop } from '../src/lib/integrations/taizen/client';
import { computeTmdbTitleMatchScore } from '../src/lib/integrations/tmdb/backdrops';

test('formatFuzzyDate preserves real precision and never synthesizes 01-01', () => {
  assert.equal(formatFuzzyDate({ year: 2027, month: null, day: null }), '2027');
  assert.equal(formatFuzzyDate({ year: 2027, month: 4, day: null }), '2027-04');
  assert.equal(formatFuzzyDate({ year: 2027, month: 1, day: 5 }), '2027-01-05');
  assert.equal(formatFuzzyDate({ year: null, month: 1, day: 1 }), null);
});

test('incomplete airedOn dates ("2027", "2027-01") and synthetic anons 2027-01-01 never match Jan 1 schedule slot', () => {
  const now = new Date('2026-12-27T11:00:00Z'); // 14:00 MSK; dayIndex 5 = 2027-01-01
  assert.equal(isExactIsoDateString('2027'), false);
  assert.equal(isExactIsoDateString('2027-01'), false);
  assert.equal(isExactIsoDateString('2027-01-01'), true);

  for (const airedOn of ['2027', '2027-01']) {
    const entry = {
      watchStatus: 'planned' as const,
      airedOn,
      nextEpisodeDate: null,
      status: 'anons',
      episodesAired: 0,
    };
    assert.equal(getScheduleReleaseDateKey(entry, { timeZone: 'Europe/Moscow' }), null);
    assert.equal(belongsToScheduleDay(entry, 5, now, { timeZone: 'Europe/Moscow' }), false);
    assert.equal(isWithinScheduleImportWindow(entry, now), false);
  }

  // Legacy DB artifact: AniList anons saved as 2027-01-01 without nextEpisodeDate
  const legacyArtifact = {
    watchStatus: 'planned' as const,
    airedOn: '2027-01-01',
    nextEpisodeDate: null,
    status: 'anons',
    episodesAired: 0,
  };
  assert.equal(belongsToScheduleDay(legacyArtifact, 5, now, { timeZone: 'Europe/Moscow' }), false);

  // Genuine Jan 1 release WITH nextEpisodeDate still appears on Jan 1
  const genuineJan1 = {
    watchStatus: 'planned' as const,
    airedOn: '2027-01-01',
    nextEpisodeDate: '2027-01-01T15:00:00Z',
    status: 'anons',
    episodesAired: 0,
  };
  assert.equal(belongsToScheduleDay(genuineJan1, 5, now, { timeZone: 'Europe/Moscow' }), true);
});

test('anime aired earlier today stays visible on Today even after provider shifts nextEpisodeDate by +7 days', () => {
  // Now: 2026-12-27 14:00 MSK (11:00Z). Episode aired at 10:30 MSK (07:30Z), provider shifted next to 2027-01-03 10:30 MSK.
  const now = new Date('2026-12-27T11:00:00Z');
  const ongoingAiredToday = {
    watchStatus: 'watching' as const,
    nextEpisodeDate: '2027-01-03T07:30:00Z',
    airedOn: '2026-10-04',
    episodesAired: 12,
    status: 'ongoing',
  };

  const earlier = getAiredEarlierTodayInstant(ongoingAiredToday, now, { timeZone: 'Europe/Moscow' });
  assert.ok(earlier);
  assert.equal(earlier.toISOString(), '2026-12-27T07:30:00.000Z');
  assert.equal(belongsToScheduleDay(ongoingAiredToday, 0, now, { timeZone: 'Europe/Moscow' }), true);
  assert.equal(belongsToCatchingUp(ongoingAiredToday, now, { timeZone: 'Europe/Moscow' }), false);

  // Premiere in exactly 7 days (0 episodes aired, status anons) must NOT appear on Today
  const premiereIn7Days = {
    watchStatus: 'planned' as const,
    nextEpisodeDate: '2027-01-03T07:30:00Z',
    airedOn: '2027-01-03',
    episodesAired: 0,
    status: 'anons',
  };
  assert.equal(getAiredEarlierTodayInstant(premiereIn7Days, now, { timeZone: 'Europe/Moscow' }), null);
  assert.equal(belongsToScheduleDay(premiereIn7Days, 0, now, { timeZone: 'Europe/Moscow' }), false);
});

test('pickBestTaizenArtworkBackdrop prefers textless 4K background and computeTmdbTitleMatchScore rejects wrong titles', () => {
  const best = pickBestTaizenArtworkBackdrop([
    { id: 1, type: 'CLEARLOGO', url: 'https://taizen.moe/i/art/1', lang: 'en', likes: 99 },
    { id: 2, type: 'SHOWBACKGROUND', url: 'https://taizen.moe/i/art/2', lang: 'en', likes: 10 },
    { id: 3, type: 'SHOW4KBACKGROUND', url: 'https://taizen.moe/i/art/3', lang: null, likes: 1 },
  ]);
  assert.equal(best, 'https://taizen.moe/i/art/3');

  assert.ok(computeTmdbTitleMatchScore('Sousou no Frieren', ['Frieren: Beyond Journey\'s End', 'Sousou no Frieren']) >= 0.9);
  assert.ok(computeTmdbTitleMatchScore('Sousou no Frieren', ['One Piece', 'Naruto']) < 0.45);
});
