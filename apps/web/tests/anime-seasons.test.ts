import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildLibraryMatchIndex,
  getCurrentAnimeSeason,
  getNextAnimeSeason,
  getPrevAnimeSeason,
  matchSeasonalItemWithLibrary,
  mergeAndDeduplicateSeasonalAnime,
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
      entryId: 712,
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
  assert.equal(continuing.userEntry?.entryId, 712);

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
  assert.equal(droppedSeq.prequelMatch?.prequelUrl, 'https://shikimori.one/animes/10');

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

test('mergeAndDeduplicateSeasonalAnime merges by malId/title, preserves primary metadata, and unions prequels', () => {
  const shikiItems = [
    makeRawAnime({
      externalAnimeId: '50000',
      malId: 50000,
      service: 'shikimori',
      title: 'Поднятие уровня 2',
      titleSecondary: 'Solo Leveling Season 2',
      coverImage: 'https://shiki/cover.jpg',
      episodes: null,
      prequels: [],
    }),
  ];
  const anilistItems = [
    makeRawAnime({
      externalAnimeId: '176496',
      malId: 50000,
      service: 'anilist',
      title: 'Solo Leveling Season 2',
      titleSecondary: null,
      coverImage: 'https://al/cover.jpg',
      episodes: 13,
      prequels: [{ externalAnimeId: '151807', malId: 52299, title: 'Solo Leveling', relationKind: 'PREQUEL' }],
    }),
    makeRawAnime({
      externalAnimeId: '199999',
      malId: 60000,
      service: 'anilist',
      title: 'AniList Exclusive Announcement',
      titleSecondary: null,
    }),
  ];

  const merged = mergeAndDeduplicateSeasonalAnime(
    [
      { service: 'anilist', items: anilistItems },
      { service: 'shikimori', items: shikiItems },
    ],
    'shikimori',
  );

  assert.equal(merged.length, 2);
  const first = merged[0];
  assert.equal(first.title, 'Поднятие уровня 2'); // primaryService title kept
  assert.equal(first.episodes, 13); // missing episodes enriched from AniList
  assert.deepEqual(first.sourceServices, ['shikimori', 'anilist']);
  assert.equal(first.prequels.length, 1);
  assert.equal(first.prequels[0].malId, 52299);
});

test('mergeAndDeduplicateSeasonalAnime deduplicates across spacing, season formats, roman numerals, and native aliases when malId is missing', () => {
  const shikiItems = [
    makeRawAnime({
      externalAnimeId: '61001',
      malId: 61001,
      service: 'shikimori',
      title: 'Дандадан 3',
      titleSecondary: 'Dandadan 3rd Season',
      titleAliases: ['Дандадан 3', 'Dandadan 3rd Season', 'ダンダダン 第3期'],
    }),
    makeRawAnime({
      externalAnimeId: '61002',
      malId: 61002,
      service: 'shikimori',
      title: 'Повелитель тайн: Безликий',
      titleSecondary: 'Guimi Zhi Zhu: Wu Mian Ren Pian',
      titleAliases: ['Повелитель тайн: Безликий', 'Guimi Zhi Zhu: Wu Mian Ren Pian', '诡秘之主'],
    }),
    makeRawAnime({
      externalAnimeId: '61003',
      malId: 61003,
      service: 'shikimori',
      title: 'Оверлорд IV',
      titleSecondary: 'Overlord IV',
      titleAliases: ['Оверлорд IV', 'Overlord IV'],
    }),
  ];

  const anilistItems = [
    makeRawAnime({
      externalAnimeId: '185001',
      malId: null, // часто отсутствует у анонсов будущего сезона на AniList
      service: 'anilist',
      title: 'DAN DA DAN Season 3',
      titleSecondary: null,
      titleAliases: ['DAN DA DAN Season 3', 'ダンダダン 第3期'],
      bannerImage: 'https://al/dandadan-banner.jpg',
    }),
    makeRawAnime({
      externalAnimeId: '185002',
      malId: null,
      service: 'anilist',
      title: 'Lord of Mysteries: Faceless',
      titleSecondary: null,
      titleAliases: ['Lord of Mysteries: Faceless', '诡秘之主'],
    }),
    makeRawAnime({
      externalAnimeId: '185003',
      malId: null,
      service: 'anilist',
      title: 'Overlord Season 4',
      titleSecondary: null,
      titleAliases: ['Overlord Season 4'],
    }),
  ];

  const merged = mergeAndDeduplicateSeasonalAnime(
    [
      { service: 'shikimori', items: shikiItems },
      { service: 'anilist', items: anilistItems },
    ],
    'shikimori',
  );

  assert.equal(merged.length, 3);
  assert.deepEqual(merged[0].sourceServices, ['shikimori', 'anilist']);
  assert.equal(merged[0].bannerImage, 'https://al/dandadan-banner.jpg');
  assert.deepEqual(merged[1].sourceServices, ['shikimori', 'anilist']);
  assert.deepEqual(merged[2].sourceServices, ['shikimori', 'anilist']);
});

test('mergeAndDeduplicateSeasonalAnime merges franchise-prefixed titles, phonetic romaji, and preserves distinct malIds/seasons', () => {
  const shikiItems = [
    makeRawAnime({
      externalAnimeId: '61035',
      malId: 61035,
      service: 'shikimori',
      title: 'Парень, которым она увлечена, на самом деле не парень',
      titleSecondary: 'Kininatteru Hito ga Otoko ja Nakatta',
      titleAliases: [
        'Парень, которым она увлечена, на самом деле не парень',
        'Kininatteru Hito ga Otoko ja Nakatta',
        "The Guy She Was Interested in Wasn't a Guy at All",
        '気になってる人が男じゃなかった',
      ],
      url: 'https://shikimori.io/animes/61035-kininatteru-hito-ga-otoko-ja-nakatta',
    }),
    makeRawAnime({
      externalAnimeId: '65078',
      malId: 65078,
      service: 'shikimori',
      title: 'Удар монстра: Мера×Смерть',
      titleSecondary: 'Monster Strike: Mera×Death - Shinigami to Boku no Ijou na Koi',
      titleAliases: [
        'Monster Strike: Mera×Death - Shinigami to Boku no Ijou na Koi',
        'モンスターストライク メラ×デス 死神と僕の異常な恋',
      ],
    }),
    makeRawAnime({
      externalAnimeId: '70001',
      malId: 70001,
      service: 'shikimori',
      title: 'Patlabor EZY File 1',
      titleSecondary: null,
      titleAliases: ['Kidou Keisatsu Patlabor EZY File 1'],
    }),
    makeRawAnime({
      externalAnimeId: '70002',
      malId: 70002,
      service: 'shikimori',
      title: 'Distinct Show A',
      titleSecondary: 'Common Alias',
      titleAliases: ['Distinct Show A', 'Common Alias'],
    }),
  ];

  const anilistItems = [
    makeRawAnime({
      externalAnimeId: '186822',
      malId: 61035,
      service: 'anilist',
      title: "The Guy She Was Interested In Wasn't a Guy At All",
      titleSecondary: 'Ki ni Natteru Hito ga Otoko ja Nakatta',
      titleAliases: [
        "The Guy She Was Interested In Wasn't a Guy At All",
        'Ki ni Natteru Hito ga Otoko ja Nakatta',
        '気になってる人が男じゃなかった',
      ],
      url: 'https://anilist.co/anime/186822',
      episodes: 12,
    }),
    makeRawAnime({
      externalAnimeId: '217433',
      malId: null,
      service: 'anilist',
      title: 'Mera×Death: Shinigami to Boku no Ijou na Koi',
      titleSecondary: null,
      titleAliases: [
        'Mera×Death: Shinigami to Boku no Ijou na Koi',
        'メラ×デス 死神と僕の異常な恋',
      ],
      url: 'https://anilist.co/anime/217433',
    }),
    makeRawAnime({
      externalAnimeId: '212653',
      malId: null,
      service: 'anilist',
      title: 'Kidou Keisatsu Patlabor EZY File 3',
      titleSecondary: null,
      titleAliases: ['Kidou Keisatsu Patlabor EZY File 3'],
    }),
    makeRawAnime({
      externalAnimeId: '999999',
      malId: 70099, // Другой MAL ID — не должен склеиться с 70002 даже при общем алиасе
      service: 'anilist',
      title: 'Distinct Show B',
      titleSecondary: 'Common Alias',
      titleAliases: ['Distinct Show B', 'Common Alias'],
    }),
  ];

  const malItems = [
    makeRawAnime({
      externalAnimeId: '61035',
      malId: 61035,
      service: 'myanimelist',
      title: 'Kininatteru Hito ga Otoko ja Nakatta',
      titleSecondary: "The Guy She Was Interested in Wasn't a Guy at All",
      url: 'https://myanimelist.net/anime/61035',
    }),
  ];

  const merged = mergeAndDeduplicateSeasonalAnime(
    [
      { service: 'anilist', items: anilistItems },
      { service: 'myanimelist', items: malItems },
      { service: 'shikimori', items: shikiItems },
    ],
    'shikimori',
  );

  // 4 из shiki + 2 уникальных из anilist (Patlabor File 3 и Distinct Show B) = 6
  assert.equal(merged.length, 6);

  const kinioto = merged.find((i) => i.malId === 61035);
  assert.ok(kinioto);
  assert.equal(kinioto.service, 'shikimori');
  assert.equal(kinioto.title, 'Парень, которым она увлечена, на самом деле не парень');
  assert.equal(kinioto.episodes, 12);
  assert.deepEqual(kinioto.sourceServices, ['shikimori', 'myanimelist', 'anilist']);
  assert.equal(kinioto.externalIds?.anilist, '186822');
  assert.equal(kinioto.urls?.myanimelist, 'https://myanimelist.net/anime/61035');

  const mera = merged.find((i) => i.malId === 65078);
  assert.ok(mera);
  assert.deepEqual(mera.sourceServices, ['shikimori', 'anilist']);
  assert.equal(mera.externalIds?.anilist, '217433');

  // File 1 и File 3 не склеены
  assert.ok(merged.some((i) => i.externalAnimeId === '70001'));
  assert.ok(merged.some((i) => i.externalAnimeId === '212653'));

  // Разные malId не склеены несмотря на общий алиас
  assert.ok(merged.some((i) => i.malId === 70002));
  assert.ok(merged.some((i) => i.malId === 70099));
});
