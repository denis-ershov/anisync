import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildSyncedQueryString,
  diffDateKeys,
  internalReturnPath,
  isValidDateKey,
  parseBoolParam,
  parseDateDayInMonth,
  parseEnumParam,
  parseMultiIntParam,
  parseMultiParam,
  parsePageSizeParam,
  parsePositiveIntParam,
  readEntryId,
  serializeMultiParam,
  toggleMultiValue,
  withQuery,
} from '@/lib/ui/url-query';
import { addDaysToDateKey, zonedDateKey } from '@/lib/timezone';

test('parseEnumParam validates allowed values and falls back cleanly', () => {
  assert.equal(parseEnumParam('show', ['all', 'movie', 'show'] as const, 'all'), 'show');
  assert.equal(parseEnumParam('invalid', ['all', 'movie', 'show'] as const, 'all'), 'all');
  assert.equal(parseEnumParam(null, ['all', 'movie', 'show'] as const, 'all'), 'all');
});

test('parsePositiveIntParam and parsePageSizeParam sanitize page and page size', () => {
  assert.equal(parsePositiveIntParam('3', 1), 3);
  assert.equal(parsePositiveIntParam('0', 1), 1);
  assert.equal(parsePositiveIntParam('-5', 1), 1);
  assert.equal(parsePositiveIntParam('abc', 1), 1);
  assert.equal(parsePageSizeParam('48', 24), 48);
  assert.equal(parsePageSizeParam('50', 24), 48);
  assert.equal(parsePageSizeParam('999', 24), 24);
});

test('parseBoolParam parses 1/true/0/false', () => {
  assert.equal(parseBoolParam('1', false), true);
  assert.equal(parseBoolParam('true', false), true);
  assert.equal(parseBoolParam('0', true), false);
  assert.equal(parseBoolParam(null, false), false);
});

test('buildSyncedQueryString strips defaults, keeps unrelated params, and updates active filters', () => {
  const qs1 = buildSyncedQueryString(
    'season=winter&year=2027',
    { q: 'frieren', filter: 'watching', hideDropped: true, view: 'frames' },
    { q: '', filter: 'all', hideDropped: false, view: 'frames' },
  );
  assert.equal(qs1, 'season=winter&year=2027&q=frieren&filter=watching&hideDropped=1');

  const qs2 = buildSyncedQueryString(
    qs1,
    { q: '', filter: 'all', hideDropped: false, view: 'list' },
    { q: '', filter: 'all', hideDropped: false, view: 'frames' },
  );
  assert.equal(qs2, 'season=winter&year=2027&view=list');
});

test('parseMultiParam, parseMultiIntParam, serializeMultiParam and toggleMultiValue handle multi-filters safely', () => {
  assert.deepEqual(parseMultiParam('watching,planned,watching,all, '), ['watching', 'planned']);
  assert.deepEqual(
    parseMultiParam('watching,invalid,dropped', ['watching', 'planned', 'dropped'] as const),
    ['watching', 'dropped'],
  );
  assert.deepEqual(parseMultiParam('all'), []);
  assert.deepEqual(parseMultiParam(null), []);

  assert.deepEqual(parseMultiIntParam('6,167,6,abc,-1,0,169'), [6, 167, 169]);
  assert.deepEqual(parseMultiIntParam('all'), []);

  assert.equal(serializeMultiParam(['pc', 'ps5', 'pc', ' ']), 'pc,ps5');
  assert.equal(serializeMultiParam([6, 167, 6]), '6,167');
  assert.equal(serializeMultiParam([]), '');

  assert.deepEqual(toggleMultiValue(['a', 'b'], 'c'), ['a', 'b', 'c']);
  assert.deepEqual(toggleMultiValue(['a', 'b'], 'a'), ['b']);
});

test('При закрытии записи сохраняются дата, фильтры и вид', () => {
  const url = withQuery('/ru/anime', { date: '2026-12-22', status: 'watching,planned', view: 'list', entry: '314' });
  const result = new URLSearchParams(buildSyncedQueryString(url.split('?')[1], { entry: null }));
  assert.deepEqual(Object.fromEntries(result), { date: '2026-12-22', status: 'watching,planned', view: 'list' });
  assert.equal(readEntryId('314'), 314);
  for (const id of ['0','-1','1.2','23bad','9007199254740992']) assert.equal(readEntryId(id), null);
});

test('После входа сохраняются только локальные адреса разделов', () => {
  for (const path of ['//example.org', 'https://example.org', '/\\example.org', '/ru/login', '/register', '/ru/..//example.org']) {
    assert.equal(internalReturnPath(path), '/');
  }
  assert.equal(internalReturnPath('/ru/anime?entry=314#week'), '/ru/anime?entry=314#week');
});

test('isValidDateKey, diffDateKeys and parseDateDayInMonth validate real calendar dates across month/year/leap boundaries', () => {
  assert.equal(isValidDateKey('2026-12-22'), true);
  assert.equal(isValidDateKey('2028-02-29'), true); // leap year
  assert.equal(isValidDateKey('2026-02-29'), false); // non-leap year
  assert.equal(isValidDateKey('2026-04-31'), false);
  assert.equal(isValidDateKey('2026-13-01'), false);
  assert.equal(isValidDateKey('2026-00-10'), false);
  assert.equal(isValidDateKey('2026-12-32'), false);
  assert.equal(isValidDateKey('invalid'), false);
  assert.equal(isValidDateKey(null), false);

  // Переход через границу года (2026-12-30 -> 2027-01-02)
  assert.equal(diffDateKeys('2027-01-02', '2026-12-30'), 3);
  assert.equal(diffDateKeys('2026-12-29', '2026-12-30'), -1);
  assert.equal(diffDateKeys('2026-02-29', '2026-02-28'), null);

  assert.equal(parseDateDayInMonth('2026-12-22', '2026-12'), 22);
  assert.equal(parseDateDayInMonth('2026-11-22', '2026-12'), null);
  assert.equal(parseDateDayInMonth('2026-02-29', '2026-02'), null);
});

test('zonedDateKey and diffDateKeys remain consistent across different profile timezones', () => {
  // 2026-12-18 22:30 UTC: в Лос-Анджелесе ещё 18 дек, в Москве и Токио уже 19 дек
  const instant = new Date('2026-12-18T22:30:00Z');
  const laKey = zonedDateKey(instant, 'America/Los_Angeles');
  const mskKey = zonedDateKey(instant, 'Europe/Moscow');
  const tokyoKey = zonedDateKey(instant, 'Asia/Tokyo');

  assert.equal(laKey, '2026-12-18');
  assert.equal(mskKey, '2026-12-19');
  assert.equal(tokyoKey, '2026-12-19');

  assert.equal(diffDateKeys('2026-12-22', laKey), 4);
  assert.equal(diffDateKeys('2026-12-22', mskKey), 3);
  assert.equal(addDaysToDateKey('2026-12-30', 3), '2027-01-02');
});

test('buildSyncedQueryString preserves unknown params and CSV filters while removing modal params', () => {
  const qs = buildSyncedQueryString(
    'utm_source=tg&date=2026-12-22&genres=Action,Drama&entry=314&custom=keep',
    { entry: null, view: 'portraits' },
    { view: 'frames' },
  );
  const parsed = Object.fromEntries(new URLSearchParams(qs));
  assert.deepEqual(parsed, {
    utm_source: 'tg',
    date: '2026-12-22',
    genres: 'Action,Drama',
    custom: 'keep',
    view: 'portraits',
  });
});

test('changing date or opening another modal never stacks modal query parameters', () => {
  const modalClear = {
    entry: null,
    game: null,
    tab: null,
    selected: null,
    seasonItem: null,
    torrent: null,
    panel: null,
  };

  // Открыли фильм, затем выбрали другую дату -> selected очищается, остаётся только новая дата и вид
  const afterDateClick = buildSyncedQueryString(
    'selected=movie:550&view=list&date=2026-12-18',
    { ...modalClear, date: '2026-12-22', event: null },
  );
  assert.deepEqual(Object.fromEntries(new URLSearchParams(afterDateClick)), {
    view: 'list',
    date: '2026-12-22',
  });

  // Открыли игру с вкладкой gallery поверх открытой записи аниме -> entry и tab сбрасываются
  const afterOpenGame = buildSyncedQueryString(
    'date=2026-12-22&entry=314&tab=gallery',
    { ...modalClear, game: '119133' },
  );
  assert.deepEqual(Object.fromEntries(new URLSearchParams(afterOpenGame)), {
    date: '2026-12-22',
    game: '119133',
  });
});
