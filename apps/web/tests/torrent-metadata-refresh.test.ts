import test from 'node:test';
import assert from 'node:assert/strict';

import { torrentWatchlist } from '@/lib/db';
import {
  computeSeasonEpisodeProgress,
  pickNextUpcomingEpisode,
  pickTrackedSeasonNumber,
  resolveSeasonAwareShowMetadata,
} from '@/lib/integrations/tmdb/client';
import {
  STALE_TORRENT_METADATA_MS,
  DEFAULT_TORRENT_METADATA_REFRESH_FIELDS,
  normalizeRefreshFields,
  computeMetadataUpdate,
} from '@/lib/services/torrent-metadata-refresh-service';
import { getTorrentEpisodeProgress } from '@/lib/torrents/episode-progress';

function createRow(
  overrides: Partial<typeof torrentWatchlist.$inferSelect> = {}
): typeof torrentWatchlist.$inferSelect {
  return {
    id: 1,
    userId: 1,
    imdbId: 'tt0133093',
    title: 'Custom User Title',
    originalTitle: 'The Matrix Original',
    type: 'movie',
    enabled: true,
    posterUrl: 'http://old.poster/old.jpg',
    year: '1998',
    genre: 'My Custom Genre',
    plot: 'My custom plot summary',
    rating: '7.5',
    runtime: '130 min',
    targetSeason: 2,
    preferredQuality: '2160p HDR (4K)',
    preferredAudio: 'LostFilm',
    maxReleasesCount: 1,
    checkInterval: 30,
    notifyOnce: true,
    pinnedReleaseKey: 'hash123',
    pinnedReleaseAliases: null,
    pinnedReleaseTitle: 'The.Matrix.1999.UHD',
    tmdbId: 603,
    airedSeason: null,
    airedEpisodes: null,
    lastChecked: null,
    totalSeasons: 1,
    totalEpisodes: 1,
    lastNotifiedSeason: 0,
    lastNotifiedEpisode: 0,
    seasonEpisodeCount: null,
    telegramChatId: null,
    backdropUrl: null,
    logoUrl: null,
    lockedMetadataFields: [],
    digitalReleaseDate: null,
    nextEpisodeSeason: null,
    nextEpisodeNumber: null,
    nextEpisodeDate: null,
    scheduleUpdatedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

test('STALE_TORRENT_METADATA_MS defaults to 24 hours', () => {
  assert.equal(STALE_TORRENT_METADATA_MS, 86_400_000);
});

test('normalizeRefreshFields returns defaults when undefined or invalid', () => {
  assert.deepEqual(normalizeRefreshFields(undefined), DEFAULT_TORRENT_METADATA_REFRESH_FIELDS);
  assert.deepEqual(normalizeRefreshFields(null), DEFAULT_TORRENT_METADATA_REFRESH_FIELDS);
  assert.deepEqual(normalizeRefreshFields('invalid'), DEFAULT_TORRENT_METADATA_REFRESH_FIELDS);

  // Filters out unknown field strings
  assert.deepEqual(normalizeRefreshFields(['ratings', 'unknown_field', 'posters']), [
    'ratings',
    'posters',
  ]);
});

test('computeMetadataUpdate updates ONLY ratings and posters when configured', () => {
  const existingRow = createRow({
    id: 42,
    userId: 1,
    imdbId: 'tt0133093',
    title: 'Custom User Title',
    originalTitle: 'The Matrix Original',
    type: 'movie',
    enabled: true,
    posterUrl: 'http://old.poster/old.jpg',
    year: '1998',
    genre: 'My Custom Genre',
    plot: 'My custom plot summary',
    rating: '7.5',
    runtime: '130 min',
    targetSeason: 2,
    preferredQuality: '2160p HDR (4K)',
    preferredAudio: 'LostFilm',
    maxReleasesCount: 1,
    checkInterval: 30,
    notifyOnce: true,
    pinnedReleaseKey: 'hash123',
    pinnedReleaseAliases: null,
    pinnedReleaseTitle: 'The.Matrix.1999.UHD',
    tmdbId: 603,
  });

  const freshMetadata = {
    title: 'The Matrix (TMDB Official)',
    originalTitle: 'The Matrix',
    type: 'movie' as const,
    posterUrl: 'https://image.tmdb.org/t/p/w500/matrix.jpg',
    year: '1999',
    genre: 'Action, Sci-Fi',
    plot: 'A computer hacker learns from mysterious rebels about the true nature of his reality...',
    rating: '8.7',
    runtime: '136 min',
    totalSeasons: 4,
    totalEpisodes: 4,
    tmdbId: 603,
  };

  // Only ratings and posters selected
  const update = computeMetadataUpdate(existingRow, freshMetadata, ['ratings', 'posters']);

  assert.equal(update.posterUrl, 'https://image.tmdb.org/t/p/w500/matrix.jpg');
  assert.equal(update.rating, '8.7');

  // Other fields MUST NOT be present in update
  assert.equal(update.genre, undefined);
  assert.equal(update.title, undefined);
  assert.equal(update.originalTitle, undefined);
  assert.equal(update.plot, undefined);
  assert.equal(update.year, undefined);
  assert.equal(update.runtime, undefined);
  assert.equal(update.totalSeasons, undefined);
  assert.equal(update.totalEpisodes, undefined);
});

test('computeMetadataUpdate updates ONLY categories/genres when configured', () => {
  const existingRow = createRow({
    id: 10,
    userId: 2,
    imdbId: 'tt0903747',
    title: 'Во все тяжкие',
    originalTitle: 'Breaking Bad',
    type: 'tv',
    enabled: true,
    posterUrl: 'https://old.poster/bb.jpg',
    year: '2008',
    genre: 'Драма',
    plot: 'Старое описание сериала...',
    rating: '8.9',
    runtime: '47 min',
    targetSeason: 5,
    preferredQuality: '1080p',
    preferredAudio: 'Кубик в Кубе',
    maxReleasesCount: 3,
    checkInterval: 60,
    notifyOnce: false,
    pinnedReleaseKey: null,
    pinnedReleaseAliases: null,
    pinnedReleaseTitle: null,
    tmdbId: 1396,
    totalSeasons: 5,
    totalEpisodes: 62,
  });

  const freshMetadata = {
    title: 'Во все тяжкие (Новое)',
    originalTitle: 'Breaking Bad',
    type: 'tv' as const,
    posterUrl: 'https://image.tmdb.org/t/p/w500/new_bb.jpg',
    year: '2008',
    genre: 'Криминал, Драма, Триллер',
    plot: 'Школьный учитель химии...',
    rating: '9.5',
    runtime: '49 min',
    totalSeasons: 5,
    totalEpisodes: 62,
    tmdbId: 1396,
  };

  // Only genres selected
  const update = computeMetadataUpdate(existingRow, freshMetadata, ['genres']);

  assert.equal(update.genre, 'Криминал, Драма, Триллер');
  assert.equal(update.posterUrl, undefined);
  assert.equal(update.rating, undefined);
  assert.equal(update.plot, undefined);
  assert.equal(update.title, undefined);
  assert.equal(update.runtime, undefined);
});

test('computeMetadataUpdate with empty fields array makes no changes', () => {
  const existingRow = createRow({
    id: 1,
    userId: 1,
    imdbId: 'tt1234567',
    title: 'Title',
    originalTitle: 'Original',
    type: 'movie',
    enabled: true,
    posterUrl: 'http://poster',
    year: '2020',
    genre: 'Drama',
    plot: 'Plot',
    rating: '7.0',
    runtime: '100 min',
    targetSeason: null,
    preferredQuality: null,
    preferredAudio: null,
    maxReleasesCount: null,
    checkInterval: null,
    notifyOnce: false,
    pinnedReleaseKey: null,
    pinnedReleaseAliases: null,
    pinnedReleaseTitle: null,
    tmdbId: 100,
  });

  const freshMetadata = {
    title: 'New Title',
    originalTitle: 'New Original',
    type: 'movie' as const,
    posterUrl: 'http://new-poster',
    year: '2021',
    genre: 'Comedy',
    plot: 'New Plot',
    rating: '9.0',
    runtime: '120 min',
    totalSeasons: null,
    totalEpisodes: null,
    tmdbId: 100,
  };

  const update = computeMetadataUpdate(existingRow, freshMetadata, []);
  assert.deepEqual(update, {});
});

test('computeMetadataUpdate assigns tmdbId if currently missing in row', () => {
  const existingRowWithoutTmdb = createRow({
    id: 1,
    userId: 1,
    imdbId: 'tt1234567',
    title: 'Title',
    originalTitle: 'Original',
    type: 'movie',
    enabled: true,
    posterUrl: 'http://poster',
    year: '2020',
    genre: 'Drama',
    plot: 'Plot',
    rating: '7.0',
    runtime: '100 min',
    targetSeason: null,
    preferredQuality: null,
    preferredAudio: null,
    maxReleasesCount: null,
    checkInterval: null,
    notifyOnce: false,
    pinnedReleaseKey: null,
    pinnedReleaseAliases: null,
    pinnedReleaseTitle: null,
    tmdbId: null, // missing!
  });

  const update = computeMetadataUpdate(
    existingRowWithoutTmdb,
    { tmdbId: 9999, rating: '8.5' },
    ['ratings']
  );

  assert.equal(update.rating, '8.5');
  assert.equal(update.tmdbId, 9999);
});

test('Stale row filtering detects entries older than threshold', () => {
  const now = Date.now();
  const thresholdMs = 86_400_000; // 24 hours
  const staleBefore = new Date(now - thresholdMs);

  const rows = [
    { id: 1, updatedAt: new Date(now - 100_000_000) }, // Stale (> 27h)
    { id: 2, updatedAt: new Date(now - 10_000) }, // Fresh (10s)
    { id: 3, updatedAt: null }, // Stale (never updated)
  ];

  const staleRows = rows.filter((r) => !r.updatedAt || r.updatedAt < staleBefore);
  assert.deepEqual(staleRows.map((r) => r.id), [1, 3]);
});

test('Stale schedule filtering detects entries older than 12h or with missing schedule', () => {
  const now = Date.now();
  const thresholdMs = 12 * 60 * 60 * 1000; // 12 hours
  const staleBefore = new Date(now - thresholdMs);

  const rows = [
    createRow({ id: 101, scheduleUpdatedAt: new Date(now - 14 * 3600 * 1000) }), // Stale (14h)
    createRow({ id: 102, scheduleUpdatedAt: new Date(now - 2 * 3600 * 1000) }),  // Fresh (2h)
    createRow({ id: 103, scheduleUpdatedAt: null }),                            // Stale (never populated)
  ];

  const staleCandidates = rows.filter((r) => !r.scheduleUpdatedAt || r.scheduleUpdatedAt < staleBefore);
  assert.deepEqual(staleCandidates.map((r) => r.id), [101, 103]);
});

test('torrentQueryKeys produces correct hierarchical keys for candidates and watchlist', async () => {
  const { torrentQueryKeys } = await import('@/lib/torrents/query-keys');
  assert.deepEqual(torrentQueryKeys.watchlist.list(), ['torrents', 'watchlist', 'list']);
  assert.deepEqual(torrentQueryKeys.watchlist.candidates(42), ['torrents', 'watchlist', 42, 'candidates']);
});

test('normalizeRefreshFields deduplicates repeated fields', () => {
  assert.deepEqual(normalizeRefreshFields(['ratings', 'ratings', 'episodes', 'posters']), [
    'ratings',
    'episodes',
    'posters',
  ]);
});

test('computeMetadataUpdate preserves existing rating when TMDB returns 0 or null', () => {
  const existingRow = createRow({ rating: '8.4' });
  const updateZero = computeMetadataUpdate(existingRow, { rating: '0' }, ['ratings']);
  const updateNull = computeMetadataUpdate(existingRow, { rating: null }, ['ratings']);

  assert.equal(updateZero.rating, '8.4');
  assert.equal(updateNull.rating, '8.4');
});

test('computeMetadataUpdate updates airedSeason/airedEpisodes/seasonEpisodeCount only when episodes is selected', () => {
  const existingRow = createRow({
    type: 'tv',
    airedSeason: 1,
    airedEpisodes: 4,
    seasonEpisodeCount: 8,
  });

  const withoutEpisodes = computeMetadataUpdate(
    existingRow,
    { airedSeason: 2, airedEpisodes: 5, seasonEpisodeCount: 10 },
    ['ratings']
  );
  assert.equal(withoutEpisodes.airedSeason, undefined);
  assert.equal(withoutEpisodes.airedEpisodes, undefined);
  assert.equal(withoutEpisodes.seasonEpisodeCount, undefined);

  const withEpisodes = computeMetadataUpdate(
    existingRow,
    { airedSeason: 2, airedEpisodes: 5, seasonEpisodeCount: 10 },
    ['episodes']
  );
  assert.equal(withEpisodes.airedSeason, 2);
  assert.equal(withEpisodes.airedEpisodes, 5);
  assert.equal(withEpisodes.seasonEpisodeCount, 10);
});

test('computeMetadataUpdate separates titles from details (year/runtime/type)', () => {
  const existingRow = createRow({
    title: 'Старое название',
    originalTitle: 'Old Title',
    year: '2020',
    runtime: '90 min',
    type: 'movie',
  });
  const fresh = {
    title: 'Новое название',
    originalTitle: 'New Title',
    year: '2026',
    runtime: '120 min',
    type: 'tv' as const,
  };

  const onlyTitles = computeMetadataUpdate(existingRow, fresh, ['titles']);
  assert.equal(onlyTitles.title, 'Новое название');
  assert.equal(onlyTitles.originalTitle, 'New Title');
  assert.equal(onlyTitles.year, undefined);
  assert.equal(onlyTitles.runtime, undefined);
  assert.equal(onlyTitles.type, undefined);

  const onlyDetails = computeMetadataUpdate(existingRow, fresh, ['details']);
  assert.equal(onlyDetails.title, undefined);
  assert.equal(onlyDetails.originalTitle, undefined);
  assert.equal(onlyDetails.year, '2026');
  assert.equal(onlyDetails.runtime, '120 min');
  assert.equal(onlyDetails.type, 'tv');
});

test('pickTrackedSeasonNumber prioritizes targetSeason, then last_episode_to_air, then latest aired season', () => {
  const detail = {
    seasons: [
      { season_number: 0, episode_count: 2, air_date: '2024-01-01' },
      { season_number: 1, episode_count: 8, air_date: '2024-03-01' },
      { season_number: 2, episode_count: 10, air_date: '2025-05-01' },
      { season_number: 3, episode_count: 8, air_date: '2027-01-01' },
    ],
    last_episode_to_air: { season_number: 2, episode_number: 6, air_date: '2026-11-20', name: 'Ep 6' },
    next_episode_to_air: { season_number: 2, episode_number: 7, air_date: '2026-12-05', name: 'Ep 7' },
  };

  assert.equal(pickTrackedSeasonNumber(detail, 3, '2026-11-30'), 3);
  assert.equal(pickTrackedSeasonNumber(detail, null, '2026-11-30'), 2);
  assert.equal(
    pickTrackedSeasonNumber({ seasons: detail.seasons, last_episode_to_air: null, next_episode_to_air: null }, null, '2026-11-30'),
    2
  );
});

test('computeSeasonEpisodeProgress counts aired episodes accurately from season episodes list', () => {
  const detail = {
    seasons: [{ season_number: 2, episode_count: 8, air_date: '2026-10-01' }],
    last_episode_to_air: { season_number: 2, episode_number: 5, air_date: '2026-11-25', name: 'Ep 5' },
    next_episode_to_air: { season_number: 2, episode_number: 6, air_date: '2026-12-02', name: 'Ep 6' },
  };
  const seasonEpisodes = [
    { season_number: 2, episode_number: 1, air_date: '2026-10-28', name: 'E1' },
    { season_number: 2, episode_number: 2, air_date: '2026-11-04', name: 'E2' },
    { season_number: 2, episode_number: 3, air_date: '2026-11-11', name: 'E3' },
    { season_number: 2, episode_number: 4, air_date: '2026-11-18', name: 'E4' },
    { season_number: 2, episode_number: 5, air_date: '2026-11-25', name: 'E5' },
    { season_number: 2, episode_number: 6, air_date: '2026-12-02', name: 'E6' },
    { season_number: 2, episode_number: 7, air_date: '2026-12-09', name: 'E7' },
    { season_number: 2, episode_number: 8, air_date: '2026-12-16', name: 'E8' },
  ];

  const progress = computeSeasonEpisodeProgress(detail, seasonEpisodes, 2, '2026-11-30');
  assert.deepEqual(progress, { season: 2, airedEpisodes: 5, totalEpisodes: 8 });

  // Fallback without seasonEpisodes uses last_episode_to_air
  const fallbackProgress = computeSeasonEpisodeProgress(detail, null, 2, '2026-11-30');
  assert.deepEqual(fallbackProgress, { season: 2, airedEpisodes: 5, totalEpisodes: 8 });
});

test('pickNextUpcomingEpisode ignores past episodes and selects earliest episode >= today (Tulsa King S4)', () => {
  const detail = {
    next_episode_to_air: {
      season_number: 4,
      episode_number: 8,
      air_date: '2026-12-04',
      name: 'Storm Front',
    },
  };
  const s4Episodes = [
    { season_number: 4, episode_number: 4, air_date: '2026-11-06', name: 'Square One' },
    { season_number: 4, episode_number: 5, air_date: '2026-11-13', name: 'Dinosaurs' },
    { season_number: 4, episode_number: 6, air_date: '2026-11-20', name: 'Racket Club' },
    { season_number: 4, episode_number: 7, air_date: '2026-11-27', name: 'Black Diamonds' },
    { season_number: 4, episode_number: 8, air_date: '2026-12-04', name: 'Storm Front' },
    { season_number: 4, episode_number: 9, air_date: '2026-12-11', name: 'Nerved Up' },
    { season_number: 4, episode_number: 10, air_date: '2026-12-18', name: 'Exit Interview' },
  ];

  assert.deepEqual(pickNextUpcomingEpisode(detail, s4Episodes, 4, '2026-11-30'), {
    season: 4,
    episode: 8,
    airDate: '2026-12-04',
    title: 'Storm Front',
  });

  // When all episodes have already aired, returns null instead of a past episode
  assert.equal(pickNextUpcomingEpisode({ next_episode_to_air: null }, s4Episodes, 4, '2026-12-30'), null);
});

test('resolveSeasonAwareShowMetadata picks season poster, air year, and overview for targetSeason or active season', () => {
  const detailRu = {
    poster_path: '/s1-poster.jpg',
    first_air_date: '2022-11-13',
    overview: 'Общее описание сериала',
    last_episode_to_air: { season_number: 4, episode_number: 7, air_date: '2026-11-27', name: 'Ep 7' },
    next_episode_to_air: { season_number: 4, episode_number: 8, air_date: '2026-12-04', name: 'Ep 8' },
    seasons: [
      { season_number: 1, episode_count: 9, air_date: '2022-11-13', poster_path: '/s1.jpg', overview: 'Сезон 1' },
      { season_number: 4, episode_count: 10, air_date: '2026-10-16', poster_path: '/s4-ru.jpg', overview: 'Описание 4 сезона' },
    ],
  };
  const detailEn = {
    poster_path: '/s1-en.jpg',
    overview: 'Show overview EN',
    seasons: [
      { season_number: 1, episode_count: 9, air_date: '2022-11-13', poster_path: '/s1-en.jpg', overview: 'Season 1 EN' },
      { season_number: 4, episode_count: 10, air_date: '2026-10-16', poster_path: '/s4-en.jpg', overview: 'Season 4 EN' },
    ],
  };

  const s4 = resolveSeasonAwareShowMetadata(detailRu, detailEn, 4, '2026-11-30');
  assert.deepEqual(s4, {
    seasonNumber: 4,
    posterPath: '/s4-ru.jpg',
    year: 2026,
    overviewRu: 'Описание 4 сезона',
    overviewEn: 'Season 4 EN',
    seasonEpisodeCount: 10,
  });

  // Falls back to show-level overview/poster if season has empty fields
  const detailSparse = {
    ...detailRu,
    seasons: [
      { season_number: 4, episode_count: 10, air_date: '2026-10-16', poster_path: null, overview: '' },
    ],
  };
  const s4Fallback = resolveSeasonAwareShowMetadata(detailSparse, null, 4, '2026-11-30');
  assert.deepEqual(s4Fallback, {
    seasonNumber: 4,
    posterPath: '/s1-poster.jpg',
    year: 2026,
    overviewRu: 'Общее описание сериала',
    overviewEn: 'Общее описание сериала',
    seasonEpisodeCount: 10,
  });
});

test('getTorrentEpisodeProgress uses TMDB progress first, falls back to latestRelease, and returns null for movies', () => {
  assert.equal(
    getTorrentEpisodeProgress({
      type: 'movie',
      targetSeason: null,
      airedSeason: null,
      airedEpisodes: null,
      seasonEpisodeCount: null,
      latestRelease: null,
    }),
    null
  );

  assert.deepEqual(
    getTorrentEpisodeProgress({
      type: 'tv',
      targetSeason: 2,
      airedSeason: 2,
      airedEpisodes: 5,
      seasonEpisodeCount: 8,
      latestRelease: {
        title: 'Show S02E03',
        quality: '1080p',
        createdAt: null,
        currentEpisode: 3,
        totalEpisodes: 8,
      },
    }),
    {
      season: 2,
      aired: 5,
      total: 8,
      source: 'tmdb',
      isComplete: false,
      percent: 63,
    }
  );

  assert.deepEqual(
    getTorrentEpisodeProgress({
      type: 'tv',
      targetSeason: 1,
      airedSeason: null,
      airedEpisodes: null,
      seasonEpisodeCount: 10,
      latestRelease: {
        title: 'Show S01E10 of 10',
        quality: '1080p',
        createdAt: null,
        currentEpisode: 10,
        totalEpisodes: 10,
      },
    }),
    {
      season: 1,
      aired: 10,
      total: 10,
      source: 'release',
      isComplete: true,
      percent: 100,
    }
  );
});

test('computeMetadataUpdate updates backdrops/logos when enabled and never overwrites lockedMetadataFields', () => {
  const row = createRow({
    title: 'Моё ручное название',
    backdropUrl: 'https://cdn.example.com/my-backdrop.jpg',
    logoUrl: 'https://cdn.example.com/my-logo.png',
    lockedMetadataFields: ['titles', 'logos'],
  });

  const update = computeMetadataUpdate(
    row,
    {
      title: 'TMDB Title',
      originalTitle: 'TMDB Original',
      backdropUrl: '/api/media/asset/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      logoUrl: '/api/media/asset/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      rating: '8.9',
    },
    ['titles', 'backdrops', 'logos', 'ratings']
  );

  // titles и logos заблокированы вручную — не должны перезаписаться
  assert.equal(update.title, undefined);
  assert.equal(update.originalTitle, undefined);
  assert.equal(update.logoUrl, undefined);

  // backdrops и ratings не заблокированы — обновляются штатно
  assert.equal(update.backdropUrl, '/api/media/asset/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  assert.equal(update.rating, '8.9');
});
