import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { decryptSecret, encryptSecret } from '../src/lib/crypto/secret-box';
import {
  buildIgdbImageUrl,
  buildLanguageBreakdown,
  mapReleaseDatesByPlatform,
  normalizePlatformName,
  stripSteamHtml,
} from '../src/lib/integrations/igdb/client';

test('IGDB secret-box encrypts and decrypts with per-user AAD binding', () => {
  const secret = 'twitch-super-secret-value-12345';
  const encrypted = encryptSecret(secret, 'igdb:user:42');

  assert.ok(encrypted.startsWith('v1:'));
  assert.notEqual(encrypted, secret);
  assert.equal(encrypted.includes(secret), false);

  assert.equal(decryptSecret(encrypted, 'igdb:user:42'), secret);
  assert.throws(() => decryptSecret(encrypted, 'igdb:user:99'));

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

test('normalizePlatformName and stripSteamHtml clean provider metadata', () => {
  assert.equal(normalizePlatformName('PC (Microsoft Windows)'), 'PC');
  assert.equal(normalizePlatformName('PlayStation 5'), 'PS5');
  assert.equal(normalizePlatformName('Nintendo Switch 2'), 'Switch 2');
  assert.equal(
    stripSteamHtml('<strong>OS:</strong> Windows 10<br><li>Storage: 55 GB</li>'),
    'OS: Windows 10\nStorage: 55 GB'
  );
  assert.equal(stripSteamHtml(null), null);
});

test('buildLanguageBreakdown classifies Russian support and groups audio/subtitles', () => {
  const full = buildLanguageBreakdown(
    [
      { language: { name: 'English' }, language_support_type: { name: 'Audio' } },
      { language: { name: 'Russian' }, language_support_type: { name: 'Audio' } },
      { language: { name: 'Russian' }, language_support_type: { name: 'Subtitles' } },
      { language: { name: 'French' }, language_support_type: { name: 'Interface' } },
    ],
    'English, Russian, French'
  );
  assert.equal(full.russianSupport, 'audio_and_text');
  assert.deepEqual(full.languages.audio, ['English', 'Russian']);
  assert.deepEqual(full.languages.subtitles, ['Russian']);
  assert.deepEqual(full.languages.interface, ['French']);
  assert.equal(full.languages.steamLanguagesText, 'English, Russian, French');

  const textOnly = buildLanguageBreakdown(
    [{ language: { name: 'Russian' }, language_support_type: { name: 'Subtitles' } }],
    null
  );
  assert.equal(textOnly.russianSupport, 'text');

  const none = buildLanguageBreakdown(
    [{ language: { name: 'English' }, language_support_type: { name: 'Audio' } }],
    null
  );
  assert.equal(none.russianSupport, null);
});

test('mapReleaseDatesByPlatform keeps earliest date per normalized platform sorted chronologically', () => {
  const mapped = mapReleaseDatesByPlatform([
    { date: 1745452800, human: 'Apr 24, 2025', platform: { name: 'PC (Microsoft Windows)' } },
    { date: 1746057600, human: 'May 01, 2025', platform: { name: 'PC (Microsoft Windows)' } },
    { date: 1740009600, human: 'Feb 20, 2025', platform: { name: 'PlayStation 5' } },
  ]);

  assert.equal(mapped.length, 2);
  assert.equal(mapped[0].platformName, 'PS5');
  assert.equal(mapped[0].date, '2025-02-20');
  assert.equal(mapped[1].platformName, 'PC');
  assert.equal(mapped[1].date, '2025-04-24');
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

test('Docker and env templates expose Games/IGDB configuration variables', () => {
  const repoRoot = path.resolve(__dirname, '../../..');
  const envExample = fs.readFileSync(path.join(repoRoot, '.env.example'), 'utf8');
  const compose = fs.readFileSync(path.join(repoRoot, 'docker-compose.yml'), 'utf8');
  const dockerfile = fs.readFileSync(path.join(repoRoot, 'apps/web/Dockerfile'), 'utf8');

  for (const key of [
    'IGDB_CLIENT_ID',
    'IGDB_CLIENT_SECRET',
    'IGDB_ENCRYPTION_KEY',
    'GAMES_MODULE_ENABLED',
    'NEXT_PUBLIC_GAMES_MODULE_ENABLED',
  ]) {
    assert.match(envExample, new RegExp(`^${key}=`, 'm'), `.env.example missing ${key}`);
    assert.match(compose, new RegExp(key), `docker-compose.yml missing ${key}`);
  }
  assert.match(dockerfile, /ARG NEXT_PUBLIC_GAMES_MODULE_ENABLED/);
  assert.match(dockerfile, /ENV NEXT_PUBLIC_GAMES_MODULE_ENABLED=/);
});
