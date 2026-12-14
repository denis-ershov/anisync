import test from 'node:test';
import assert from 'node:assert/strict';

import {
  evaluateShowContinueWatching,
  normalizeWatchedProgress,
  summarizeWatchedProgress,
  toggleEpisodeInProgress,
  toggleSeasonInProgress,
} from '@/lib/releases/show-progress';

test('toggleEpisodeInProgress and toggleSeasonInProgress toggle individual episodes and whole seasons', () => {
  let p = toggleEpisodeInProgress({}, 1, 1);
  p = toggleEpisodeInProgress(p, 1, 3);
  assert.deepEqual(p, { '1': [1, 3] });

  // Toggle whole season 1 (4 aired episodes) -> marks 1..4
  p = toggleSeasonInProgress(p, 1, 4);
  assert.deepEqual(p, { '1': [1, 2, 3, 4] });

  // Toggle whole season 1 again -> unmarks whole season
  p = toggleSeasonInProgress(p, 1, 4);
  assert.deepEqual(p, {});

  // Multi-season summary
  p = toggleSeasonInProgress({}, 1, 8);
  p = toggleEpisodeInProgress(p, 2, 1);
  p = toggleEpisodeInProgress(p, 2, 2);
  const summary = summarizeWatchedProgress(p);
  assert.equal(summary.watchedTotal, 10);
  assert.equal(summary.latestSeason, 2);
  assert.equal(summary.latestSeasonWatchedCount, 2);
});

test('normalizeWatchedProgress filters invalid seasons/episodes and deduplicates', () => {
  const normalized = normalizeWatchedProgress({
    '0': [1],
    '1': [3, 1, 3, -1, 'bad', 2],
    '2': [],
  });
  assert.deepEqual(normalized, { '1': [1, 2, 3] });
});

test('evaluateShowContinueWatching accurately includes/excludes shows using airedEpisodesTotal', () => {
  // 1st season with 8 aired episodes, user watched 3 -> include!
  const s1Partial = evaluateShowContinueWatching({
    status: 'watching',
    watchedProgress: { '1': [1, 2, 3] },
    airedEpisodesTotal: 8,
  });
  assert.equal(s1Partial.include, true);
  assert.equal(s1Partial.watched, 3);
  assert.equal(s1Partial.aired, 8);

  // 1st season fully watched -> exclude!
  const s1Done = evaluateShowContinueWatching({
    status: 'watching',
    watchedProgress: { '1': [1, 2, 3, 4, 5, 6, 7, 8] },
    airedEpisodesTotal: 8,
  });
  assert.equal(s1Done.include, false);

  // Legacy 1st season without airedEpisodesTotal and 0 watched -> exclude!
  const legacyS1 = evaluateShowContinueWatching({
    status: 'watching',
    watchedSeason: 1,
    watchedEpisodes: 0,
    airedEpisodesTotal: null,
  });
  assert.equal(legacyS1.include, false);
});
