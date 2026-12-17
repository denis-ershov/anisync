import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildMonthCalendarMatrix,
  computeBentoWeekTracks,
  computeMosaicColumnTracks,
  dedupeShortPlatformBadges,
  parseMonthParam,
  shiftMonthKey,
  shortPlatformBadge,
} from '../src/lib/games/releases-helpers';

test('parseMonthParam and shiftMonthKey handle valid, invalid, and year-boundary months', () => {
  const fallbackNow = new Date(2026, 11, 17); // 2026-12
  assert.deepEqual(parseMonthParam('2026-12', fallbackNow), {
    year: 2026,
    month: 12,
    key: '2026-12',
  });
  assert.deepEqual(parseMonthParam('invalid', fallbackNow), {
    year: 2026,
    month: 12,
    key: '2026-12',
  });
  assert.deepEqual(parseMonthParam('2026-13', fallbackNow), {
    year: 2026,
    month: 12,
    key: '2026-12',
  });

  assert.equal(shiftMonthKey('2026-12', 1), '2027-01');
  assert.equal(shiftMonthKey('2027-01', -1), '2026-12');
});

test('buildMonthCalendarMatrix aligns Monday-first weeks accurately for Dec 2026', () => {
  const { weeks, daysInMonth } = buildMonthCalendarMatrix(2026, 12);
  assert.equal(daysInMonth, 31);
  assert.equal(weeks.length, 5);
  assert.equal(weeks[0].length, 7);
  // 2026-12-01 — вторник (dow = 1), поэтому первый слот недели — 30 ноября (inMonth: false)
  assert.deepEqual(weeks[0][0], { day: 30, inMonth: false, dow: 0 });
  assert.deepEqual(weeks[0][1], { day: 1, inMonth: true, dow: 1 });
  // 2026-12-31 — четверг (dow = 3)
  assert.deepEqual(weeks[4][3], { day: 31, inMonth: true, dow: 3 });
  assert.equal(weeks[4][4].inMonth, false);
});

test('shortPlatformBadge and dedupeShortPlatformBadges normalize and deduplicate platform tags', () => {
  assert.deepEqual(shortPlatformBadge('PC (Microsoft Windows)'), { label: 'PC', tone: 'pc' });
  assert.deepEqual(shortPlatformBadge('PlayStation 5'), { label: 'PS5', tone: 'ps' });
  assert.deepEqual(shortPlatformBadge('Xbox Series X|S'), { label: 'XSX', tone: 'xbox' });
  assert.deepEqual(shortPlatformBadge('Nintendo Switch 2'), { label: 'NS2', tone: 'nintendo' });

  const badges = dedupeShortPlatformBadges(
    [
      { name: 'PC' },
      { name: 'PC (Microsoft Windows)' },
      { name: 'PS5' },
      { name: 'Xbox Series X|S' },
      { name: 'Switch 2' },
    ],
    4
  );
  assert.deepEqual(
    badges.map((b) => b.label),
    ['PC', 'PS5', 'XSX', 'NS2']
  );
});

test('computeMosaicColumnTracks and computeBentoWeekTracks collapse empty days and expand busy days', () => {
  const { weeks } = buildMonthCalendarMatrix(2026, 12);
  const countByDay = new Map<number, number>([
    [2, 1],
    [3, 7],
    [4, 1],
    [10, 2],
  ]);

  const { colMax, templateColumns } = computeMosaicColumnTracks(weeks, countByDay);
  // ПН(0)=0, ВТ(1)=0, СР(2)=1, ЧТ(3)=7, ПТ(4)=1, СБ(5)=0, ВС(6)=0
  assert.deepEqual(colMax, [0, 0, 1, 7, 1, 0, 0]);
  assert.match(templateColumns, /0\.28fr/);
  assert.match(templateColumns, /3\.4fr/);

  const week1Tracks = computeBentoWeekTracks(weeks[0], countByDay);
  assert.equal(
    week1Tracks,
    '34px 34px minmax(0, 1fr) minmax(0, 2.25fr) minmax(0, 1fr) 34px 34px'
  );
});
