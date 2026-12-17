import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildSyncedQueryString,
  parseBoolParam,
  parseEnumParam,
  parseMultiIntParam,
  parseMultiParam,
  parsePageSizeParam,
  parsePositiveIntParam,
  serializeMultiParam,
  toggleMultiValue,
} from '@/lib/ui/url-query';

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
  assert.equal(parsePageSizeParam('50', 25), 50);
  assert.equal(parsePageSizeParam('999', 25), 25);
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
