import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  AVATAR_MAX_BYTES,
  buildUserAvatarUrl,
  detectAvatarMimeFromMagicBytes,
} from '../src/lib/avatar';
import {
  getGameWeekDayOffset,
  isGameEligibleForWeekRelease,
  mapGameStatusToProfileFilter,
} from '../src/lib/games/week-profile-helpers';

test('detectAvatarMimeFromMagicBytes accepts valid PNG, JPEG, and WebP headers', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  const webp = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);

  assert.equal(detectAvatarMimeFromMagicBytes(png), 'image/png');
  assert.equal(detectAvatarMimeFromMagicBytes(jpeg), 'image/jpeg');
  assert.equal(detectAvatarMimeFromMagicBytes(webp), 'image/webp');
  assert.equal(AVATAR_MAX_BYTES, 256 * 1024);
});

test('detectAvatarMimeFromMagicBytes rejects SVG, HTML, short, and unknown buffers', () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const html = Buffer.from('<!DOCTYPE html><html><body>xss</body></html>');
  const shortBuf = Buffer.from([0x89, 0x50, 0x4e]);
  const riffAvi = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x41, 0x56, 0x49, 0x20,
  ]);

  assert.equal(detectAvatarMimeFromMagicBytes(svg), null);
  assert.equal(detectAvatarMimeFromMagicBytes(html), null);
  assert.equal(detectAvatarMimeFromMagicBytes(shortBuf), null);
  assert.equal(detectAvatarMimeFromMagicBytes(riffAvi), null);
});

test('buildUserAvatarUrl builds cache-busted URL only when avatar exists', () => {
  assert.equal(buildUserAvatarUrl(7, null, false), null);
  assert.equal(buildUserAvatarUrl(7, new Date('2026-12-17T10:00:00.000Z'), false), null);

  const ts = new Date('2026-12-17T10:00:00.000Z');
  assert.equal(
    buildUserAvatarUrl(7, ts, true),
    `/api/user/avatar/7?v=${ts.getTime()}`,
  );
  assert.equal(buildUserAvatarUrl(7, null, true), null);
});

test('0019_user_avatar migration exists and is registered in drizzle journal', () => {
  const drizzleDir = path.join(process.cwd(), 'drizzle');
  const sqlPath = path.join(drizzleDir, '0019_user_avatar.sql');
  const journalPath = path.join(drizzleDir, 'meta', '_journal.json');

  assert.ok(fs.existsSync(sqlPath), '0019_user_avatar.sql should exist');
  const sqlContent = fs.readFileSync(sqlPath, 'utf8');
  assert.match(sqlContent, /avatar_data/);
  assert.match(sqlContent, /avatar_mime/);
  assert.match(sqlContent, /avatar_updated_at/);

  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
    entries: Array<{ tag: string }>;
  };
  assert.ok(
    journal.entries.some((entry) => entry.tag === '0019_user_avatar'),
    '0019_user_avatar should be registered in _journal.json',
  );
});

test('getGameWeekDayOffset matches exact YYYY-MM-DD dates within 0..6 days only', () => {
  const today = new Date(2026, 11, 17); // 2026-12-17 local

  assert.equal(getGameWeekDayOffset('2026-12-17', today), 0);
  assert.equal(getGameWeekDayOffset('2026-12-20', today), 3);
  assert.equal(getGameWeekDayOffset('2026-12-23', today), 6);

  assert.equal(getGameWeekDayOffset('2026-12-16', today), null);
  assert.equal(getGameWeekDayOffset('2026-12-24', today), null);
  assert.equal(getGameWeekDayOffset('2026-12', today), null);
  assert.equal(getGameWeekDayOffset('TBA', today), null);
  assert.equal(getGameWeekDayOffset(null, today), null);
});

test('isGameEligibleForWeekRelease and mapGameStatusToProfileFilter map game statuses', () => {
  assert.equal(isGameEligibleForWeekRelease('plan'), true);
  assert.equal(isGameEligibleForWeekRelease('playing'), true);
  assert.equal(isGameEligibleForWeekRelease('on_hold'), true);
  assert.equal(isGameEligibleForWeekRelease('completed'), false);
  assert.equal(isGameEligibleForWeekRelease('dropped'), false);

  assert.equal(mapGameStatusToProfileFilter('playing'), 'watching');
  assert.equal(mapGameStatusToProfileFilter('plan'), 'planned');
  assert.equal(mapGameStatusToProfileFilter('completed'), 'completed');
  assert.equal(mapGameStatusToProfileFilter('on_hold'), 'on_hold');
  assert.equal(mapGameStatusToProfileFilter('dropped'), 'dropped');
});
