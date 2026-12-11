import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getAnimeEpisodeProgressMeta,
  getAnimeEpisodeWatchState,
  resolveAiredEpisodesCount,
} from '@/lib/anime-episodes';
import { filterSearchMultiResults } from '@/lib/integrations/tmdb/client';

test('resolveAiredEpisodesCount uses episodesAired when positive and clamps to totalEpisodes', () => {
  assert.equal(resolveAiredEpisodesCount({ episodesAired: 7, totalEpisodes: 12, status: 'ongoing' }), 7);
  assert.equal(resolveAiredEpisodesCount({ episodesAired: 15, totalEpisodes: 12, status: 'ongoing' }), 12);
  assert.equal(resolveAiredEpisodesCount({ episodesAired: 24, totalEpisodes: 0, status: 'ongoing' }), 24);
});

test('resolveAiredEpisodesCount falls back to totalEpisodes for finished anime and 0 for ongoing with 0 aired', () => {
  assert.equal(resolveAiredEpisodesCount({ episodesAired: 0, totalEpisodes: 12, status: 'released' }), 12);
  assert.equal(resolveAiredEpisodesCount({ episodesAired: null, totalEpisodes: 24, status: 'FINISHED' }), 24);
  assert.equal(resolveAiredEpisodesCount({ episodesAired: 0, totalEpisodes: 12, status: 'ongoing' }), 0);
  assert.equal(resolveAiredEpisodesCount({ episodesAired: 0, totalEpisodes: 0, status: 'anons' }), null);
});

test('getAnimeEpisodeWatchState calculates unwatchedAired and aheadOfAired (threshold >= 2)', () => {
  assert.deepEqual(getAnimeEpisodeWatchState(5, 8), { unwatchedAired: 3, aheadOfAired: false });
  assert.deepEqual(getAnimeEpisodeWatchState(8, 8), { unwatchedAired: 0, aheadOfAired: false });
  assert.deepEqual(getAnimeEpisodeWatchState(9, 8), { unwatchedAired: 0, aheadOfAired: false });
  assert.deepEqual(getAnimeEpisodeWatchState(10, 8), { unwatchedAired: 0, aheadOfAired: true });
  assert.deepEqual(getAnimeEpisodeWatchState(4, null), { unwatchedAired: 0, aheadOfAired: false });
});

test('filterSearchMultiResults keeps movies and shows of ALL genres (including animation/documentary) and drops person results', () => {
  const results = [
    { id: 1, media_type: 'movie', title: 'Zootopia', genre_ids: [16, 35] }, // Animation (excluded in discover catalog, must be kept in search!)
    { id: 2, media_type: 'tv', name: 'Planet Earth', genre_ids: [99] }, // Documentary
    { id: 3, media_type: 'movie', title: 'The Matrix', genre_ids: [28, 878] },
    { id: 4, media_type: 'person', name: 'Keanu Reeves' },
  ];

  const filtered = filterSearchMultiResults(results);
  assert.deepEqual(
    filtered.map((item) => item.id),
    [1, 2, 3],
  );
});

test('getAnimeEpisodeProgressMeta classifies all semantic states accurately', () => {
  assert.equal(
    getAnimeEpisodeProgressMeta({ watchedEpisodes: 12, totalEpisodes: 12, episodesAired: 12, status: 'released' }).state,
    'completed',
  );
  assert.equal(
    getAnimeEpisodeProgressMeta({ watchedEpisodes: 9, totalEpisodes: 12, episodesAired: 7, status: 'ongoing' }).state,
    'ahead',
  );
  assert.equal(
    getAnimeEpisodeProgressMeta({ watchedEpisodes: 8, totalEpisodes: 12, episodesAired: 7, status: 'ongoing' }).state,
    'caught_up',
  );
  assert.equal(
    getAnimeEpisodeProgressMeta({ watchedEpisodes: 10, totalEpisodes: 12, episodesAired: 12, status: 'released' }).state,
    'finale_ready',
  );
  assert.equal(
    getAnimeEpisodeProgressMeta({ watchedEpisodes: 9, totalEpisodes: 12, episodesAired: 11, status: 'ongoing' }).state,
    'penultimate',
  );
  assert.equal(
    getAnimeEpisodeProgressMeta({ watchedEpisodes: 5, totalEpisodes: 12, episodesAired: 8, status: 'ongoing' }).state,
    'binge_behind',
  );
  assert.equal(
    getAnimeEpisodeProgressMeta({ watchedEpisodes: 7, totalEpisodes: 12, episodesAired: 8, status: 'ongoing' }).state,
    'one_ready',
  );
  assert.equal(
    getAnimeEpisodeProgressMeta({ watchedEpisodes: 8, totalEpisodes: 12, episodesAired: 8, status: 'ongoing' }).state,
    'caught_up',
  );
  assert.equal(
    getAnimeEpisodeProgressMeta({ watchedEpisodes: 0, totalEpisodes: 12, episodesAired: 0, status: 'ongoing' }).state,
    'not_aired',
  );
});
