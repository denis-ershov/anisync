import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import {
  parseAnimapPayload,
  parseAnimapSha256,
  verifyAnimapSha256,
} from '@/lib/integrations/animap/client';

test('parseAnimapPayload extracts v2 and v3 cross-IDs (AniList, MAL, AniDB, TVDB, TMDB TV/Movie)', () => {
  const records = parseAnimapPayload({
    version: 3,
    anime: [
      {
        anidb_id: 23,
        type: 'TV',
        tvdb_id: 76885,
        tmdb_tv_id: 30991,
        mal_ids: [1, 4037],
        episodes: [{ kind: 'regular', tmdb_tv: [{ season: 1, episode: 1 }] }],
      },
      {
        anidb_id: 28,
        type: 'Movie',
        mal_ids: [47],
        episodes: [{ kind: 'regular', tmdb_movies: [149] }],
      },
      {
        // v2-style row without top-level tmdb_tv_id, only run target show
        anidb_id: 999,
        type: 'TV',
        tvdb_id: 424536,
        mal_ids: [52991],
        episodes: [{ kind: 'regular', tmdb_tv: [{ show: 209867, season: 1, episode: 1 }] }],
      },
    ],
    entries: [
      {
        anilist_id: 1,
        type: 'TV',
        ids: { anidb: [23], mal: [1] },
        parts: [{ anidb_id: 23, kind: 'regular' }],
      },
      {
        anilist_id: 47,
        type: 'MOVIE',
        ids: { anidb: [28] }, // mal берётся fallback-ом из anime.mal_ids
      },
      {
        anilist_id: 154587,
        type: 'TV',
        ids: { anidb: [999], mal: [52991] },
      },
      {
        // Невалидный entry без anilist_id игнорируется
        type: 'TV',
        ids: { mal: [999999] },
      },
    ],
  });

  assert.equal(records.length, 3);
  assert.deepEqual(records[0], {
    anilistId: 1,
    malId: 1,
    anidbId: 23,
    tvdbId: 76885,
    tmdbTvId: 30991,
    tmdbMovieId: null,
    mediaType: 'TV',
  });
  assert.deepEqual(records[1], {
    anilistId: 47,
    malId: 47,
    anidbId: 28,
    tvdbId: null,
    tmdbTvId: null,
    tmdbMovieId: 149,
    mediaType: 'MOVIE',
  });
  assert.deepEqual(records[2], {
    anilistId: 154587,
    malId: 52991,
    anidbId: 999,
    tvdbId: 424536,
    tmdbTvId: 209867,
    tmdbMovieId: null,
    mediaType: 'TV',
  });
});

test('parseAnimapSha256 and verifyAnimapSha256 validate checksum sidecar strictly', () => {
  const sample = Buffer.from('{"version":3,"anime":[],"entries":[]}', 'utf8');
  const expected = createHash('sha256').update(sample).digest('hex');

  assert.equal(parseAnimapSha256(`${expected}  animap.json\n`), expected);
  assert.equal(parseAnimapSha256('invalid-checksum'), null);
  assert.equal(verifyAnimapSha256(sample, expected), true);
  assert.equal(verifyAnimapSha256(sample, '0'.repeat(64)), false);
});
