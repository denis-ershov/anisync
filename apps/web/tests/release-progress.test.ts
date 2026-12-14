import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { parseCatalogOptions } from '@/lib/api/releases-request';
import { parseReleaseStatuses } from '@/lib/external-api/schedule-window';
import { buildWeekSchedule, watchlistItemToCatalogItem } from '@/modules/releases/utils';
import type { ReleaseWatchlistItem } from '@/modules/releases/types';

const show: ReleaseWatchlistItem = {
  id: 8, tmdbId: 90, type: 'show', status: 'watching', title: 'Сериал', titleRu: null,
  rating: null, popularity: null, posterPath: null, genre: null, genreRu: null, year: null,
  releaseDate: null, nextEpisodeSeason: 3, nextEpisodeNumber: 1, nextEpisodeDate: '2026-12-15',
  watchedSeason: 2, watchedEpisodes: 7, addedAt: '2026-12-01',
};

test('Просмотренный сезон не подменяется сезоном следующей премьеры', () => {
  const item = watchlistItemToCatalogItem(show);
  assert.equal(item.watchedSeason, 2);
  assert.equal(item.watchedEpisodes, 7);
  assert.equal(item.nextEpisode?.season, 3);
});

test('Отложенные сериалы остаются доступны по фильтру, но исключаются из недели', () => {
  assert.deepEqual(parseReleaseStatuses('on_hold'), { ok: true, value: ['on_hold'] });
  assert.deepEqual(parseReleaseStatuses(null), { ok: true, value: ['watching', 'plan'] });
  const result = buildWeekSchedule([show, { ...show, id: 9, status: 'on_hold' }], new Date('2026-12-14T12:00Z'), 'UTC');
  assert.deepEqual(result.scheduleItems.map(row => row.id), [8]);
});

test('Каталог принимает сортировку по названию и пропускает пустые параметры', () => {
  const options = parseCatalogOptions(new NextRequest('http://localhost/api/releases/content/upcoming?sort=title&page=-2'));
  assert.equal(options.sort, 'title');
  assert.equal(options.page, undefined);
  assert.equal(options.genreId, undefined);
  assert.equal(options.pageSize, undefined);
});
