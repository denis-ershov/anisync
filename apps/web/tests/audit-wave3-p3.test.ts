import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  getProducerConnectionOptions,
  getQueueConnectionOptions,
} from '../src/lib/queue/redis';

test('R3: queue consumers keep maxRetriesPerRequest=null while web producers use bounded retries', () => {
  const fakeEnv = {
    REDIS_URL: 'redis://:secret@127.0.0.1:6379/2',
  } as Parameters<typeof getQueueConnectionOptions>[0];

  const workerOpts = getQueueConnectionOptions(fakeEnv);
  const producerOpts = getProducerConnectionOptions(fakeEnv);

  assert.equal(workerOpts.maxRetriesPerRequest, null);
  assert.equal(producerOpts.maxRetriesPerRequest, 3);
  assert.equal(producerOpts.connectTimeout, 5_000);
  assert.equal(producerOpts.db, 2);
});

test('D4: migration 0016_audit_indexes.sql is registered in Drizzle journal and contains expected DDL', () => {
  const drizzleDir = path.resolve(__dirname, '../drizzle');
  const journalPath = path.join(drizzleDir, 'meta', '_journal.json');
  const sqlPath = path.join(drizzleDir, '0016_audit_indexes.sql');

  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  const entry = journal.entries.find((e) => e.tag === '0016_audit_indexes');
  assert.ok(entry, '0016_audit_indexes must be registered in _journal.json');
  assert.equal(entry.idx, 16);

  const sql = fs.readFileSync(sqlPath, 'utf8');
  assert.match(sql, /DROP INDEX IF EXISTS "users_username_idx"/);
  assert.match(sql, /DROP INDEX IF EXISTS "users_email_idx"/);
  assert.match(sql, /DROP INDEX IF EXISTS "user_api_keys_key_hash_idx"/);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS "user_library_entries_anime_idx"/);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS "release_watchlist_tmdb_type_idx"/);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS "torrent_watchlist_due_idx"/);
});
