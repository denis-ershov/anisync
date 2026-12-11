import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildLibraryMatchIndex,
  getCurrentAnimeSeason,
  getNextAnimeSeason,
  getPrevAnimeSeason,
  matchSeasonalItemWithLibrary,
  normalizeFranchiseBaseTitle,
  parseAnimeSeasonParams,
  type SeasonalRawAnime,
} from '@/lib/anime-seasons';

function makeRawAnime(overrides: Partial<SeasonalRawAnime> = {}): SeasonalRawAnime {
  return {
    externalAnimeId: '50000',
    malId: 50000,
    service: 'shikimori',
    title: 'Sample Anime Season 2',
    titleSecondary: 'Sample Anime 2nd Season',
    coverImage: null,
    kind: 'tv',
    status: 'anons',
    score: 8.2,
    episodes: 12,
    episodesAired: 0,
    airedOn: '2027-01-10',
    url: 'https://shikimori.one/animes/50000',
    genres: ['Action'],
    studios: ['MAPPA'],
    description: null,
    prequels: [],
    ...overrides,
  };
}

test('season date helpers compute current, next, and previous anime seasons across year boundary', () => {
  const dec2026 = new Date('2026-12-11T12:00:00Z');
  assert.deepEqual(getCurrentAnimeSeason(dec2026), { season: 'fall', year: 2026 });
  assert.deepEqual(getNextAnimeSeason({ season: 'fall', year: 2026 }), { season: 'winter', year: 2027 });
  assert.deepEqual(getPrevAnimeSeason({ season: 'winter', year: 2027 }), { season: 'fall', year: 2026 });
  assert.deepEqual(parseAnimeSeasonParams('winter', '2027'), { season: 'winter', year: 2027 });
  assert.deepEqual(
    parseAnimeSeasonParams('invalid', '9999', { season: 'winter', year: 2027 }),
    { season: 'winter', year: 2027 },
  );
});

test('normalizeFranchiseBaseTitle strips common sequel markers', () => {
  assert.equal(normalizeFranchiseBaseTitle('Solo Leveling Season 2'), 'solo leveling');
  assert.equal(normalizeFranchiseBaseTitle('Re:Zero 3rd Season'), 're zero');
  assert.equal(normalizeFranchiseBaseTitle('Поднятие уровня в одиночку 2 сезон'), 'поднятие уровня в одиночку');
});

test('matchSeasonalItemWithLibrary marks direct continuing and on_hold entries', () => {
  const index = buildLibraryMatchIndex([
    {
      externalAnimeId: '100',
      malId: 100,
      title: 'Ongoing Show',
      watchStatus: 'watching',
      watchedEpisodes: 11,
      totalEpisodes: 24,
      personalRating: 9,
    },
    {
      externalAnimeId: '200',
      malId: 200,
      title: 'Paused Show',
      watchStatus: 'on_hold',
      watchedEpisodes: 4,
      totalEpisodes: 12,
      personalRating: 7,
    },
  ]);

  const continuing = matchSeasonalItemWithLibrary(
    makeRawAnime({ externalAnimeId: '100', malId: 100, title: 'Ongoing Show' }),
    index,
  );
  assert.equal(continuing.userEntry?.isContinuing, true);
  assert.equal(continuing.userEntry?.personalRating, 9);

  const onHold = matchSeasonalItemWithLibrary(
    makeRawAnime({ externalAnimeId: '200', malId: 200, title: 'Paused Show' }),
    index,
  );
  assert.equal(onHold.userEntry?.isOnHold, true);
  assert.equal(onHold.userEntry?.watchedEpisodes, 4);
});

test('matchSeasonalItemWithLibrary detects dropped, unfinished, and completed prequels with personal ratings', () => {
  const index = buildLibraryMatchIndex([
    {
      externalAnimeId: '10',
      malId: 10,
      title: 'Dropped S1',
      watchStatus: 'dropped',
      watchedEpisodes: 3,
      totalEpisodes: 12,
      personalRating: 4,
    },
    {
      externalAnimeId: '20',
      malId: 20,
      title: 'Unfinished S1',
      watchStatus: 'on_hold',
      watchedEpisodes: 6,
      totalEpisodes: 12,
      personalRating: 6,
    },
    {
      externalAnimeId: '30',
      malId: 30,
      title: 'Great S1',
      watchStatus: 'completed',
      watchedEpisodes: 12,
      totalEpisodes: 12,
      personalRating: 9,
    },
  ]);

  const droppedSeq = matchSeasonalItemWithLibrary(
    makeRawAnime({
      externalAnimeId: '11',
      malId: 11,
      title: 'Dropped S2',
      prequels: [{ externalAnimeId: '10', malId: 10, title: 'Dropped S1', relationKind: 'prequel' }],
    }),
    index,
  );
  assert.equal(droppedSeq.isSequel, true);
  assert.equal(droppedSeq.prequelMatch?.state, 'dropped');
  assert.equal(droppedSeq.prequelMatch?.personalRating, 4);

  const unfinishedSeq = matchSeasonalItemWithLibrary(
    makeRawAnime({
      externalAnimeId: '21',
      malId: 21,
      title: 'Unfinished S2',
      prequels: [{ externalAnimeId: '20', malId: 20, title: 'Unfinished S1', relationKind: 'prequel' }],
    }),
    index,
  );
  assert.equal(unfinishedSeq.prequelMatch?.state, 'unfinished');
  assert.equal(unfinishedSeq.prequelMatch?.watchedEpisodes, 6);
  assert.equal(unfinishedSeq.prequelMatch?.personalRating, 6);

  const completedSeq = matchSeasonalItemWithLibrary(
    makeRawAnime({
      externalAnimeId: '31',
      malId: 31,
      title: 'Great S2',
      prequels: [{ externalAnimeId: '30', malId: 30, title: 'Great S1', relationKind: 'prequel' }],
    }),
    index,
  );
  assert.equal(completedSeq.prequelMatch?.state, 'completed');
  assert.equal(completedSeq.prequelMatch?.personalRating, 9);
});
