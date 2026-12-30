import assert from 'node:assert/strict';
import test from 'node:test';

import {
  mergeAnimeLicensingSources,
  sanitizeExternalStreamingUrl,
} from '../src/lib/integrations/anime-licensing';

test('sanitizeExternalStreamingUrl strips tracking params and rejects unsafe schemes', () => {
  assert.equal(
    sanitizeExternalStreamingUrl(
      'https://hd.kinopoisk.ru/film/12345/?utm_source=shikimori&utm_medium=cpm&from_block=shiki&watch=1',
    ),
    'https://hd.kinopoisk.ru/film/12345/?watch=1',
  );
  assert.equal(sanitizeExternalStreamingUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalStreamingUrl('not-a-url'), null);
  assert.equal(sanitizeExternalStreamingUrl(null), null);
});

test('mergeAnimeLicensingSources prioritizes Shikimori RU licensors, separates Kinopoisk, and orders RU streaming first', () => {
  const result = mergeAnimeLicensingSources({
    shikimori: {
      licenseNameRu: 'Звёздное дитя',
      licensors: ['DEEP', 'DEEP', 'Амедиатека'],
      externalLinks: [
        { kind: 'shiki', url: 'https://shikimori.io/animes/52034/watch' },
        { kind: 'wikipedia', url: 'https://ru.wikipedia.org/wiki/Oshi_no_Ko' },
        { kind: 'kinopoisk', url: 'https://www.kinopoisk.ru/series/5284592/?utm_source=shikimori' },
        { kind: 'crunchyroll', url: 'https://www.crunchyroll.com/series/abc' },
        { kind: 'ivi', url: 'https://www.ivi.ru/watch/oshi-no-ko?utm_medium=cpm' },
        { kind: 'kinopoisk_hd', url: 'https://hd.kinopoisk.ru/film/abc/?utm_source=shikimori' },
      ],
    },
    anilist: {
      externalLinks: [
        { site: 'Official Site', url: 'https://ichigoproduction.com/', type: 'INFO' },
        { site: 'Netflix', url: 'https://www.netflix.com/title/81684733', type: 'STREAMING' },
        { site: 'Crunchyroll', url: 'https://www.crunchyroll.com/series/dup', type: 'STREAMING' },
      ],
    },
    jikan: {
      licensors: [{ name: 'Sentai Filmworks' }],
      streaming: [
        { name: 'HIDIVE', url: 'https://www.hidive.com/tv/oshi-no-ko' },
        { name: 'Netflix', url: 'https://www.netflix.com/title/dup' },
      ],
    },
  });

  assert.equal(result.licenseNameRu, 'Звёздное дитя');
  assert.deepEqual(result.licensors, ['DEEP', 'Амедиатека']);
  assert.equal(result.kinopoiskUrl, 'https://www.kinopoisk.ru/series/5284592/');
  assert.deepEqual(
    result.streamingLinks.map((l) => [l.id, l.region, l.source, l.url]),
    [
      ['kinopoisk_hd', 'ru', 'shikimori', 'https://hd.kinopoisk.ru/film/abc/'],
      ['ivi', 'ru', 'shikimori', 'https://www.ivi.ru/watch/oshi-no-ko'],
      ['crunchyroll', 'global', 'shikimori', 'https://www.crunchyroll.com/series/abc'],
      ['netflix', 'global', 'anilist', 'https://www.netflix.com/title/81684733'],
      ['hidive', 'global', 'mal', 'https://www.hidive.com/tv/oshi-no-ko'],
    ],
  );
});

test('mergeAnimeLicensingSources falls back to Jikan licensors when Shikimori has none', () => {
  const result = mergeAnimeLicensingSources({
    shikimori: {
      licenseNameRu: null,
      licensors: [],
      externalLinks: [],
    },
    jikan: {
      licensors: [{ name: 'Crunchyroll' }, { name: 'Aniplex of America' }],
      streaming: [{ name: 'Crunchyroll', url: 'https://www.crunchyroll.com/series/xyz' }],
    },
  });

  assert.equal(result.licenseNameRu, null);
  assert.deepEqual(result.licensors, ['Crunchyroll', 'Aniplex of America']);
  assert.equal(result.kinopoiskUrl, null);
  assert.equal(result.streamingLinks.length, 1);
  assert.equal(result.streamingLinks[0]?.id, 'crunchyroll');
});
