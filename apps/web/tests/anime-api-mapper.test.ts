import test from 'node:test';
import assert from 'node:assert/strict';

import { mapLibraryEntryToAnime, mapLibraryResponseToAnimeList } from '@/lib/anime-api-mapper';

test('mapLibraryEntryToAnime maps snake_case API response to camelCase Anime safely', () => {
  const anime = mapLibraryEntryToAnime({
    id: 42,
    animeId: 1001,
    title: 'Дандадан',
    title_en: 'Dandadan',
    cover_image: 'https://example.com/poster.jpg',
    watched_episodes: 5,
    episodes: 12,
    episodes_aired: 8,
    watch_status: 'watching',
    score: 8.7,
    personal_rating: 9,
    next_episode_date: '2026-12-18T18:00:00Z',
    aired_on: '2024-10-04',
    genres: [{ id: 1, russian: 'Экшен', name: 'Action' }],
    studios: [{ id: 2, name: 'Science SARU' }],
  });

  assert.equal(anime.id, 42);
  assert.equal(anime.titleRussian, 'Дандадан');
  assert.equal(anime.titleRomaji, 'Dandadan');
  assert.equal(anime.coverImage, 'https://example.com/poster.jpg');
  assert.equal(anime.watchedEpisodes, 5);
  assert.equal(anime.totalEpisodes, 12);
  assert.equal(anime.episodesAired, 8);
  assert.equal(anime.watchStatus, 'watching');
  assert.equal(anime.rating, 8.7);
  assert.equal(anime.personalRating, 9);
  assert.equal(anime.releaseYear, 2024);
  assert.equal(anime.genres[0]?.name, 'Экшен');
  assert.equal(anime.studio.name, 'Science SARU');
});

test('mapLibraryResponseToAnimeList handles empty/partial payloads without undefined titles', () => {
  const list = mapLibraryResponseToAnimeList({ anime: [{}] });
  assert.equal(list.length, 1);
  assert.equal(list[0]?.titleRussian, 'Untitled');
  assert.equal(list[0]?.titleRomaji, 'Untitled');
});
