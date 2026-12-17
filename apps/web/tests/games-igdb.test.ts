import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { decryptSecret, encryptSecret } from '../src/lib/crypto/secret-box';
import { buildIgdbImageUrl } from '../src/lib/integrations/igdb/client';

test('IGDB secret-box encrypts and decrypts with per-user AAD binding', () => {
  const secret = 'twitch-super-secret-value-12345';
  const encrypted = encryptSecret(secret, 'igdb:user:42');

  assert.ok(encrypted.startsWith('v1:'));
  assert.notEqual(encrypted, secret);
  assert.equal(encrypted.includes(secret), false);

  // Владелец 42 может расшифровать
  assert.equal(decryptSecret(encrypted, 'igdb:user:42'), secret);

  // Пользователь 99 не может расшифровать чужой шифротекст (AAD mismatch)
  assert.throws(() => decryptSecret(encrypted, 'igdb:user:99'));

  // Повреждённый шифротекст отклоняется GCM auth tag
  const tampered = `${encrypted.slice(0, -2)}AA`;
  assert.throws(() => decryptSecret(tampered, 'igdb:user:42'));
});

test('buildIgdbImageUrl builds canonical HTTPS IGDB CDN URLs', () => {
  assert.equal(buildIgdbImageUrl(null), null);
  assert.equal(buildIgdbImageUrl('   '), null);
  assert.equal(
    buildIgdbImageUrl('co9gam', 't_cover_big_2x'),
    'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co9gam.jpg'
  );
  assert.equal(
    buildIgdbImageUrl('ar3abc', 't_1080p'),
    'https://images.igdb.com/igdb/image/upload/t_1080p/ar3abc.jpg'
  );
});

test('migration 0017_games_igdb.sql is registered in Drizzle journal', () => {
  const drizzleDir = path.resolve(__dirname, '../drizzle');
  const journalPath = path.join(drizzleDir, 'meta', '_journal.json');
  const sqlPath = path.join(drizzleDir, '0017_games_igdb.sql');

  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  const entry = journal.entries.find((e) => e.tag === '0017_games_igdb');
  assert.ok(entry, '0017_games_igdb must be registered in _journal.json');
  assert.equal(entry.idx, 17);

  const sql = fs.readFileSync(sqlPath, 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS "user_game_settings"/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS "game_library_entries"/);
  assert.match(sql, /game_library_entries_user_igdb_idx/);
});
