import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { eq } from 'drizzle-orm';

import { resetMemoryRateLimits } from '../src/lib/api/rate-limit';
import { decryptSecret, encryptSecret } from '../src/lib/crypto/secret-box';
import { db, gameLibraryEntries, testConnection, userGameSettings, users } from '../src/lib/db';
import {
  localizeGameGenre,
  localizeGameLanguage,
  localizeGameMode,
  localizeGamePerspective,
  localizeGameRegion,
  localizeGameTheme,
} from '../src/lib/games/dictionaries';
import {
  buildIgdbImageUrl,
  buildLanguageBreakdown,
  enforceIgdbRateLimit,
  IgdbApiError,
  mapReleaseDatesByPlatform,
  normalizePlatformName,
  pickBestArtworkBackdrop,
  stripSteamHtml,
} from '../src/lib/integrations/igdb/client';
import { GameService } from '../src/lib/services/game-service';

test('IGDB secret-box encrypts and decrypts with per-user AAD binding and key rotation', () => {
  const prevKey = process.env.IGDB_ENCRYPTION_KEY;
  const prevOldKey = process.env.IGDB_ENCRYPTION_KEY_PREVIOUS;

  try {
    process.env.IGDB_ENCRYPTION_KEY = 'primary-key-v1-at-least-16-chars';
    delete process.env.IGDB_ENCRYPTION_KEY_PREVIOUS;

    const secret = 'twitch-super-secret-value-12345';
    const encrypted = encryptSecret(secret, 'igdb:user:42');

    assert.ok(encrypted.startsWith('v1:'));
    assert.notEqual(encrypted, secret);
    assert.equal(encrypted.includes(secret), false);

    assert.equal(decryptSecret(encrypted, 'igdb:user:42'), secret);
    assert.throws(() => decryptSecret(encrypted, 'igdb:user:99'));

    const tampered = `${encrypted.slice(0, -2)}AA`;
    assert.throws(() => decryptSecret(tampered, 'igdb:user:42'));

    // Ротация ключа: новый основной ключ + старый в IGDB_ENCRYPTION_KEY_PREVIOUS
    process.env.IGDB_ENCRYPTION_KEY_PREVIOUS = 'primary-key-v1-at-least-16-chars';
    process.env.IGDB_ENCRYPTION_KEY = 'primary-key-v2-at-least-16-chars';
    assert.equal(decryptSecret(encrypted, 'igdb:user:42'), secret);

    const reEncrypted = encryptSecret(secret, 'igdb:user:42');
    assert.equal(decryptSecret(reEncrypted, 'igdb:user:42'), secret);
  } finally {
    if (prevKey === undefined) delete process.env.IGDB_ENCRYPTION_KEY;
    else process.env.IGDB_ENCRYPTION_KEY = prevKey;
    if (prevOldKey === undefined) delete process.env.IGDB_ENCRYPTION_KEY_PREVIOUS;
    else process.env.IGDB_ENCRYPTION_KEY_PREVIOUS = prevOldKey;
  }
});

test('enforceIgdbRateLimit strictly rejects requests beyond 4 req/s when wait budget expires', async () => {
  resetMemoryRateLimits();
  const scope = `test-scope-${Date.now()}`;

  // Первые 4 запроса проходят в рамках лимита 4 req/s
  for (let i = 0; i < 4; i += 1) {
    await enforceIgdbRateLimit(scope, { maxWaitMs: 50, limitPerSecond: 4 });
  }

  // 5-й запрос с коротким бюджетом ожидания обязан отклоняться с 429 RATE_LIMITED, а не пропускаться
  await assert.rejects(
    () => enforceIgdbRateLimit(scope, { maxWaitMs: 60, limitPerSecond: 4 }),
    (err: unknown) => err instanceof IgdbApiError && err.status === 429 && err.code === 'RATE_LIMITED'
  );
  resetMemoryRateLimits();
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

test('pickBestArtworkBackdrop skips alpha logos and prefers wide opaque artwork or screenshot fallback', () => {
  const withWideArt = pickBestArtworkBackdrop(
    [
      { image_id: 'logo_alpha', width: 1200, height: 600, alpha_channel: true },
      { image_id: 'portrait_art', width: 800, height: 1200, alpha_channel: false },
      { image_id: 'wide_key_art', width: 1920, height: 1080, alpha_channel: false },
    ],
    [{ image_id: 'shot_1', width: 1920, height: 1080 }]
  );
  assert.equal(
    withWideArt,
    'https://images.igdb.com/igdb/image/upload/t_1080p/wide_key_art.jpg'
  );

  const logoOnlyFallback = pickBestArtworkBackdrop(
    [{ image_id: 'logo_alpha', width: 1200, height: 600, alpha_channel: true }],
    [{ image_id: 'shot_1', width: 1920, height: 1080 }]
  );
  assert.equal(
    logoOnlyFallback,
    'https://images.igdb.com/igdb/image/upload/t_1080p/shot_1.jpg'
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

test('IGDB dictionaries translate reference labels for ru locale and preserve en', () => {
  assert.equal(localizeGameGenre('Role-playing (RPG)', 'ru'), 'RPG');
  assert.equal(localizeGameGenre('Adventure', 'ru'), 'Приключения');
  assert.equal(localizeGameGenre('Adventure', 'en'), 'Adventure');
  assert.equal(localizeGameTheme('Open world', 'ru'), 'Открытый мир');
  assert.equal(localizeGameMode('Single player', 'ru'), 'Один игрок');
  assert.equal(localizeGamePerspective('Third person', 'ru'), 'От третьего лица');
  assert.equal(localizeGameLanguage('Russian', 'ru'), 'Русский');
  assert.equal(localizeGameRegion('Worldwide', 'ru'), 'Весь мир');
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
});

test('mapReleaseDatesByPlatform preserves region and date precision without fabricating exact days', () => {
  const mapped = mapReleaseDatesByPlatform([
    { date: 1745452800, human: 'Apr 24, 2025', category: 0, region: 8, platform: { name: 'PC (Microsoft Windows)' } },
    { date: 1767139200, human: 'Q4 2025', category: 6, region: 1, platform: { name: 'PlayStation 5' } },
    { date: 1740009600, human: 'Feb 20, 2025', category: 0, region: 5, platform: { name: 'PlayStation 5' } },
  ]);

  assert.equal(mapped.length, 3);
  assert.equal(mapped[0].platformName, 'PS5');
  assert.equal(mapped[0].region, 'Japan');
  assert.equal(mapped[0].precision, 'day');
  assert.equal(mapped[0].date, '2025-02-20');

  assert.equal(mapped[1].platformName, 'PC');
  assert.equal(mapped[1].region, 'Worldwide');
  assert.equal(mapped[1].precision, 'day');

  assert.equal(mapped[2].platformName, 'PS5');
  assert.equal(mapped[2].region, 'Europe');
  assert.equal(mapped[2].precision, 'quarter');
  assert.equal(mapped[2].date, null);
  assert.equal(mapped[2].human, 'Q4 2025');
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

test('GameService integration: concurrent upsert, user isolation, disable/re-enable access control, pagination', async (t) => {
  const dbReady = await testConnection().catch(() => false);
  if (!dbReady) {
    t.skip('PostgreSQL is not reachable in this environment');
    return;
  }

  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  let userAId: number | null = null;
  let userBId: number | null = null;

  try {
    const [userA] = await db
      .insert(users)
      .values({
        username: `igdb_test_a_${suffix}`,
        email: `igdb_test_a_${suffix}@example.com`,
        passwordHash: 'test-hash',
      })
      .returning({ id: users.id });
    const [userB] = await db
      .insert(users)
      .values({
        username: `igdb_test_b_${suffix}`,
        email: `igdb_test_b_${suffix}@example.com`,
        passwordHash: 'test-hash',
      })
      .returning({ id: users.id });
    userAId = userA.id;
    userBId = userB.id;

    // Включаем IGDB для обоих пользователей напрямую в user_game_settings
    await db.insert(userGameSettings).values([
      { userId: userAId, enabled: true, useServerCredentials: false },
      { userId: userBId, enabled: true, useServerCredentials: false },
    ]);

    // 1. Шесть параллельных сохранений одной и той же игры -> 6/6 успешно, 0 ошибок 23505, 1 запись в БД
    const concurrentResults = await Promise.all(
      Array.from({ length: 6 }, (_, idx) =>
        GameService.upsertLibraryEntry(userAId!, 999001, {
          status: idx % 2 === 0 ? 'plan' : 'playing',
          platformId: 6,
          platformName: 'PC',
          personalRating: 9,
          hoursPlayed: 12.5,
          meta: {
            title: 'Expedition 33 Test',
            genres: ['Role-playing (RPG)', 'Adventure'],
            igdbRating: 92,
            releaseYear: 2025,
          },
        })
      )
    );
    assert.equal(concurrentResults.length, 6);
    const listAfterConcurrent = await GameService.listLibrary(userAId);
    assert.equal(listAfterConcurrent.counts.all, 1);
    assert.equal(listAfterConcurrent.items.length, 1);
    assert.equal(listAfterConcurrent.items[0].title, 'Expedition 33 Test');
    assert.deepEqual(listAfterConcurrent.facets.platforms, ['PC']);
    assert.deepEqual(listAfterConcurrent.facets.genres, ['Adventure', 'Role-playing (RPG)']);

    // 2. Изоляция пользователей: B не видит и не может удалить игру A
    const listB = await GameService.listLibrary(userBId);
    assert.equal(listB.counts.all, 0);
    const deletedByB = await GameService.deleteLibraryEntry(userBId, 999001);
    assert.equal(deletedByB, false);

    // 3. Отключение IGDB закрывает все операции библиотеки с 403 IGDB_DISABLED
    await GameService.disconnect(userAId);
    for (const op of [
      () => GameService.listLibrary(userAId!),
      () => GameService.getLibraryCounts(userAId!),
      () => GameService.upsertLibraryEntry(userAId!, 999001, { status: 'completed' }),
      () => GameService.deleteLibraryEntry(userAId!, 999001),
    ]) {
      await assert.rejects(
        op,
        (err: unknown) => err instanceof IgdbApiError && err.status === 403 && err.code === 'IGDB_DISABLED'
      );
    }

    // 4. Повторное включение восстанавливает доступ к сохранённой библиотеке
    await db
      .update(userGameSettings)
      .set({ enabled: true })
      .where(eq(userGameSettings.userId, userAId));

    const restored = await GameService.listLibrary(userAId, {
      q: 'Expedition',
      platform: 'PC',
      genre: 'Adventure',
      page: 1,
      pageSize: 6,
    });
    assert.equal(restored.items.length, 1);
    assert.equal(restored.hasMore, false);

    // Статус и избранное независимы, у каждого пользователя один голос.
    await GameService.upsertLibraryEntry(userAId, 999001, { status: 'playing', favorite: true });
    await GameService.upsertLibraryEntry(userAId, 999001, { status: 'completed' });
    const second = await GameService.upsertLibraryEntry(userBId, 999001, { status: 'plan', personalRating: 7 });
    assert.equal(second.favorite, false);
    assert.deepEqual(second.community, { average: 8, count: 2 });
    assert.equal((await GameService.listLibrary(userBId, { favorites: true })).items.length, 0);
    const favorites = await GameService.listLibrary(userAId, { favorites: true });
    assert.equal(favorites.counts.favorites, 1);
    assert.equal(favorites.items[0].status, 'completed');
    await GameService.upsertLibraryEntry(userBId, 999001, { status: 'plan', personalRating: null });
    assert.deepEqual((await GameService.communityRatings([999001])).get(999001), { average: 9, count: 1 });

    const sameTime = new Date();
    await db.insert(gameLibraryEntries).values(Array.from({ length: 55 }, (_, i) => ({
      userId: userA.id, igdbId: 888000 + i, status: 'plan' as const, title: 'Pagination',
      updatedAt: sameTime, igdbRating: 80, releaseYear: 2025,
    })));
    for (const sort of ['updated', 'personal', 'year', 'rating'] as const) {
      const ids = new Set<number>();
      for (let page = 1; page <= 3; page++) {
        const batch = await GameService.listLibrary(userAId, { sort, page, pageSize: 24, q: 'Pagination' });
        assert.equal(batch.hasMore, page < 3);
        assert.equal(batch.items.length, page === 3 ? 7 : 24);
        for (const game of batch.items) ids.add(game.igdbId);
      }
      assert.equal(ids.size, 55);
    }
  } finally {
    if (userAId) await db.delete(users).where(eq(users.id, userAId)).catch(() => undefined);
    if (userBId) await db.delete(users).where(eq(users.id, userBId)).catch(() => undefined);
  }
});
