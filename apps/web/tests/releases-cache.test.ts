import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildUpcomingCacheKey,
  UPCOMING_PRECOMPUTE_COMBOS,
} from '../src/lib/integrations/tmdb/cache-keys';
import {
  hasCyrillic,
  resolveTmdbRussianLocalization,
} from '../src/lib/integrations/tmdb/client';
import {
  buildLocalizedMetadataPatch,
  ReleaseWatchlistRefreshService,
  WATCHLIST_SCHEDULE_STALE_MS,
} from '../src/lib/services/release-watchlist-refresh-service';

test('buildUpcomingCacheKey encodes catalog filters', () => {
  assert.equal(
    buildUpcomingCacheKey('en', {
      page: 1,
      pageSize: 25,
      type: 'all',
      sort: 'popularity',
      genreId: null,
    }),
    'tmdb:upcoming:v3:en:all:popularity:0:1:25:default'
  );
  assert.equal(
    buildUpcomingCacheKey('ru', {
      page: 2,
      pageSize: 50,
      type: 'movie',
      sort: 'releaseDate',
      genreId: 28,
      from: '2026-08-01',
      toExclusive: '2026-10-01',
    }),
    'tmdb:upcoming:v3:ru:movie:releaseDate:28:2:50:2026-08-01:2026-10-01'
  );
  assert.equal(
    buildUpcomingCacheKey('ru', {
      page: 1,
      pageSize: 25,
      type: 'all',
      sort: 'popularity',
      genreIds: [35, 28, 35],
    }),
    'tmdb:upcoming:v3:ru:all:popularity:28,35:1:25:default'
  );
});

test('precompute combos cover both locales and core filters', () => {
  const langs = new Set(UPCOMING_PRECOMPUTE_COMBOS.map((combo) => combo.lang));
  assert.equal(langs.has('en'), true);
  assert.equal(langs.has('ru'), true);
  assert.ok(UPCOMING_PRECOMPUTE_COMBOS.length >= 6);
});

test('isScheduleStale treats missing timestamps as stale', () => {
  const now = Date.now();
  assert.equal(ReleaseWatchlistRefreshService.isScheduleStale(null, now), true);
  assert.equal(
    ReleaseWatchlistRefreshService.isScheduleStale(new Date(now - WATCHLIST_SCHEDULE_STALE_MS - 1), now),
    true
  );
  assert.equal(
    ReleaseWatchlistRefreshService.isScheduleStale(new Date(now - 60_000), now),
    false
  );
});

test('resolveTmdbRussianLocalization resolves RU title and overview from translations and alternative_titles', () => {
  assert.equal(hasCyrillic('Солдат-призрак'), true);
  assert.equal(hasCyrillic('Ghost Soldier'), false);

  // Случай 1: ru-RU вернул английское название и пустое описание, но в translations есть ru-UA/ru-RU
  const fromTranslations = resolveTmdbRussianLocalization(
    {
      title: 'Ghost Soldier',
      overview: '',
      translations: {
        translations: [
          {
            iso_639_1: 'ru',
            iso_3166_1: 'UA',
            data: { title: 'Солдат-призрак', overview: 'Бывший боец защищает свой город.' },
          },
          {
            iso_639_1: 'en',
            iso_3166_1: 'US',
            data: { title: 'Ghost Soldier', overview: 'A former soldier protects his town.' },
          },
        ],
      },
    },
    { title: 'Ghost Soldier', overview: 'A former soldier protects his town.' },
    'movie',
  );
  assert.equal(fromTranslations.titleRu, 'Солдат-призрак');
  assert.equal(fromTranslations.overviewRu, 'Бывший боец защищает свой город.');

  // Случай 2: в translations нет названия, но оно есть в alternative_titles (RU)
  const fromAlt = resolveTmdbRussianLocalization(
    {
      title: 'Ghost Soldier',
      overview: 'Описание фильма на русском',
      alternative_titles: {
        titles: [
          { iso_3166_1: 'US', title: 'Ghost Soldier Alt' },
          { iso_3166_1: 'RU', title: 'Призрачный солдат' },
        ],
      },
    },
    { title: 'Ghost Soldier', overview: 'English overview' },
    'movie',
  );
  assert.equal(fromAlt.titleRu, 'Призрачный солдат');
  assert.equal(fromAlt.overviewRu, 'Описание фильма на русском');
});

test('buildLocalizedMetadataPatch updates English titleRu to Russian and never downgrades existing Russian title', () => {
  const upgraded = buildLocalizedMetadataPatch(
    { titleRu: 'Ghost Soldier', genreRu: 'боевик', rating: 8.5, posterPath: '/p.jpg', year: 2026 },
    { titleRu: 'Призрачный солдат', genreRu: 'боевик, триллер', rating: 9.0, posterPath: '/new.jpg', year: 2026 },
  );
  assert.equal(upgraded.titleRu, 'Призрачный солдат');
  assert.equal(upgraded.genreRu, 'боевик, триллер');
  assert.equal(upgraded.rating, 9.0);
  assert.equal(upgraded.posterPath, undefined); // существующий постер сохраняется

  const noDowngrade = buildLocalizedMetadataPatch(
    { titleRu: 'Призрачный солдат', genreRu: 'боевик, триллер', rating: 9.0, posterPath: '/p.jpg', year: 2026 },
    { titleRu: 'Ghost Soldier', genreRu: 'боевик, триллер', rating: 9.0, posterPath: '/p.jpg', year: 2026 },
  );
  assert.equal(noDowngrade.titleRu, undefined);
});
