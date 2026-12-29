import test from 'node:test';
import assert from 'node:assert/strict';

import { pickBestFanartLogo } from '@/lib/integrations/fanart/client';
import {
  buildTelegramBackdropBannerUrl,
  isAllowedBannerImageUrl,
} from '@/lib/integrations/telegram/backdrop-banner';
import {
  buildTmdbSearchQueries,
  pickBestBackdropWithMeta,
  pickBestCleanBackdrop,
  pickBestTmdbLogo,
} from '@/lib/integrations/tmdb/backdrops';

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

test('pickBestBackdropWithMeta marks textless as clean and localized fallbacks as non-clean', () => {
  const clean = pickBestBackdropWithMeta([
    { file_path: '/ru.jpg', iso_639_1: 'ru', width: 1920, height: 1080 },
    { file_path: '/clean.jpg', iso_639_1: null, width: 1920, height: 1080 },
  ]);
  assert.deepEqual(clean, {
    url: 'https://image.tmdb.org/t/p/w1280/clean.jpg',
    isClean: true,
  });

  const nonCleanRu = pickBestBackdropWithMeta([
    { file_path: '/en.jpg', iso_639_1: 'en', width: 3840, height: 2160 },
    { file_path: '/ru.jpg', iso_639_1: 'ru', width: 1920, height: 1080 },
  ]);
  assert.deepEqual(nonCleanRu, {
    url: 'https://image.tmdb.org/t/p/w1280/ru.jpg',
    isClean: false,
  });

  const nonCleanAnime = pickBestBackdropWithMeta(
    [
      { file_path: '/ru.jpg', iso_639_1: 'ru', width: 1920, height: 1080 },
      { file_path: '/ja.jpg', iso_639_1: 'ja', width: 1920, height: 1080 },
    ],
    { isAnime: true },
  );
  assert.deepEqual(nonCleanAnime, {
    url: 'https://image.tmdb.org/t/p/w1280/ja.jpg',
    isClean: false,
  });
});

test('pickBestTmdbLogo respects language priority and uses original base for SVG', () => {
  const ruLogo = pickBestTmdbLogo(
    [
      { file_path: '/en.png', iso_639_1: 'en', width: 2000, height: 500, aspect_ratio: 4 },
      { file_path: '/ru.png', iso_639_1: 'ru', width: 1500, height: 400, aspect_ratio: 3.75 },
    ],
    ['ru', 'en'],
  );
  assert.deepEqual(ruLogo, {
    url: 'https://image.tmdb.org/t/p/w500/ru.png',
    lang: 'ru',
  });

  const svgLogo = pickBestTmdbLogo(
    [{ file_path: '/ja.svg', iso_639_1: 'ja', width: 800, height: 300, aspect_ratio: 2.66 }],
    ['ja', 'en'],
  );
  assert.deepEqual(svgLogo, {
    url: 'https://image.tmdb.org/t/p/original/ja.svg',
    lang: 'ja',
  });
});

test('pickBestFanartLogo prioritizes HD group, target language, likes and upgrades http to https', () => {
  const best = pickBestFanartLogo(
    [
      [
        { url: 'http://assets.fanart.tv/fanart/movies/1/hdmovielogo/ru-low.png', lang: 'ru', likes: '2' },
        { url: 'http://assets.fanart.tv/fanart/movies/1/hdmovielogo/ru-top.png', lang: 'ru', likes: '12' },
        { url: 'https://assets.fanart.tv/fanart/movies/1/hdmovielogo/en.png', lang: 'en', likes: '99' },
      ],
      [
        { url: 'https://assets.fanart.tv/fanart/movies/1/movielogo/ru-sd.png', lang: 'ru', likes: '50' },
      ],
    ],
    ['ru', 'en'],
  );
  assert.deepEqual(best, {
    url: 'https://assets.fanart.tv/fanart/movies/1/hdmovielogo/ru-top.png',
    lang: 'ru',
  });
});

test('buildTelegramBackdropBannerUrl builds banner URL only for clean backdrop + logo on public host and blocks SSRF hosts', () => {
  const url = buildTelegramBackdropBannerUrl(
    'https://anisync.ru',
    {
      backdropUrl: 'https://image.tmdb.org/t/p/w1280/bg.jpg',
      isCleanBackdrop: true,
      logoUrl: 'https://image.tmdb.org/t/p/w500/logo.png',
      logoLang: 'ru',
      tmdbId: 693134,
      mediaType: 'movie',
    },
    { mediaType: 'movie', tmdbId: 693134 },
  );
  assert.equal(url, 'https://anisync.ru/api/media/backdrop-banner?type=movie&tmdbId=693134');

  // Если фон уже с текстом — не накладываем лого, отдаём напрямую
  const nonClean = buildTelegramBackdropBannerUrl(
    'https://anisync.ru',
    {
      backdropUrl: 'https://image.tmdb.org/t/p/w1280/baked.jpg',
      isCleanBackdrop: false,
      logoUrl: 'https://image.tmdb.org/t/p/w500/logo.png',
      logoLang: 'ru',
      tmdbId: 693134,
      mediaType: 'movie',
    },
    { mediaType: 'movie', tmdbId: 693134 },
  );
  assert.equal(nonClean, 'https://image.tmdb.org/t/p/w1280/baked.jpg');

  // Для localhost не подставляем недоступный Telegram URL
  const local = buildTelegramBackdropBannerUrl(
    'http://localhost:3000',
    {
      backdropUrl: 'https://image.tmdb.org/t/p/w1280/bg.jpg',
      isCleanBackdrop: true,
      logoUrl: 'https://image.tmdb.org/t/p/w500/logo.png',
      logoLang: 'ru',
      tmdbId: 693134,
      mediaType: 'movie',
    },
    { mediaType: 'movie', tmdbId: 693134 },
  );
  assert.equal(local, 'https://image.tmdb.org/t/p/w1280/bg.jpg');

  assert.equal(isAllowedBannerImageUrl('https://image.tmdb.org/t/p/w1280/a.jpg'), true);
  assert.equal(isAllowedBannerImageUrl('https://assets.fanart.tv/fanart/a.png'), true);
  assert.equal(isAllowedBannerImageUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isAllowedBannerImageUrl('https://evil.example.com/a.png'), false);

  // Кастомные публичные URL для переопределений пользователя
  assert.equal(
    isAllowedBannerImageUrl('https://cdn.example.com/custom-logo.png', {
      allowCustomPublicUrl: true,
    }),
    true,
  );
  assert.equal(
    isAllowedBannerImageUrl('http://127.0.0.1/secret.png', { allowCustomPublicUrl: true }),
    false,
  );
  assert.equal(
    isAllowedBannerImageUrl('http://192.168.1.10/secret.png', { allowCustomPublicUrl: true }),
    false,
  );
  assert.equal(
    isAllowedBannerImageUrl('http://redis:6379/', { allowCustomPublicUrl: true }),
    false,
  );

  // Ссылка на баннер с watchlistId + cacheBust для ручных переопределений
  const watchlistBanner = buildTelegramBackdropBannerUrl(
    'https://anisync.ru',
    {
      backdropUrl: 'https://cdn.example.com/bg.jpg',
      isCleanBackdrop: true,
      logoUrl: 'https://cdn.example.com/logo.png',
      logoLang: 'custom',
    },
    { mediaType: 'movie', watchlistId: 42, cacheBust: 1798550000000 },
  );
  assert.equal(
    watchlistBanner,
    'https://anisync.ru/api/media/backdrop-banner?watchlistId=42&v=1798550000000',
  );
});

test('computeMediaAssetHash and extractMediaAssetHash produce deterministic 32-hex local asset paths', async () => {
  const { computeMediaAssetHash, extractMediaAssetHash, isLocalMediaAssetUrl } = await import(
    '@/lib/media/asset-cache'
  );
  const hash1 = computeMediaAssetHash('https://image.tmdb.org/t/p/w1280/abc.jpg', 'backdrop');
  const hash2 = computeMediaAssetHash('https://image.tmdb.org/t/p/w1280/abc.jpg', 'backdrop');
  const hashLogo = computeMediaAssetHash('https://image.tmdb.org/t/p/w1280/abc.jpg', 'logo');

  assert.equal(hash1, hash2);
  assert.match(hash1, /^[a-f0-9]{32}$/);
  assert.notEqual(hash1, hashLogo);

  const localPath = `/api/media/asset/${hash1}`;
  assert.equal(isLocalMediaAssetUrl(localPath), true);
  assert.equal(extractMediaAssetHash(localPath), hash1);
  assert.equal(extractMediaAssetHash('/api/media/asset/not-a-hash'), null);
});
