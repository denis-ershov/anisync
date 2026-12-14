import test from 'node:test';
import assert from 'node:assert/strict';

import { buildTmdbSearchQueries, pickBestCleanBackdrop } from '@/lib/integrations/tmdb/backdrops';

test('pickBestCleanBackdrop prefers textless HD backdrops with highest weighted score', () => {
  const result = pickBestCleanBackdrop([
    {
      file_path: '/with-en-text.jpg',
      iso_639_1: 'en',
      width: 3840,
      height: 2160,
      vote_average: 9.5,
      vote_count: 50,
    },
    {
      file_path: '/clean-sd.jpg',
      iso_639_1: null,
      width: 780,
      height: 439,
      vote_average: 9.0,
      vote_count: 30,
    },
    {
      file_path: '/clean-hd-best.jpg',
      iso_639_1: null,
      width: 1920,
      height: 1080,
      vote_average: 8.2,
      vote_count: 15,
    },
    {
      file_path: '/clean-hd-low.jpg',
      iso_639_1: null,
      width: 1920,
      height: 1080,
      vote_average: 5.0,
      vote_count: 2,
    },
  ]);

  assert.equal(result, 'https://image.tmdb.org/t/p/w1280/clean-hd-best.jpg');
});

test('pickBestCleanBackdrop falls back to non-textless backdrop when no textless exists', () => {
  const result = pickBestCleanBackdrop([
    {
      file_path: '/fallback.jpg',
      iso_639_1: 'ru',
      width: 1920,
      height: 1080,
      vote_average: 7.0,
      vote_count: 5,
    },
  ]);

  assert.equal(result, 'https://image.tmdb.org/t/p/w1280/fallback.jpg');
  assert.equal(pickBestCleanBackdrop([]), null);
});

test('buildTmdbSearchQueries strips season suffixes and adds prefix before colon', () => {
  const queries = buildTmdbSearchQueries([
    'Dandadan 3rd Season',
    'Frieren: Beyond Journey’s End Season 2',
  ]);
  assert.equal(queries[0], 'Dandadan');
  assert.ok(queries.includes('Dandadan 3rd Season'));
  assert.ok(queries.includes('Frieren: Beyond Journey’s End'));
  assert.ok(queries.includes('Frieren'));
});
