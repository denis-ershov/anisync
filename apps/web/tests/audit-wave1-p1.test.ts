import test from 'node:test';
import assert from 'node:assert/strict';

import { resolvePostgresSsl } from '@/lib/db/ssl';
import { MediaExternalIdsService } from '@/lib/services/media-external-ids-service';
import { MovieDigitalReleaseDateService } from '@/lib/services/movie-digital-release-date-service';
import { ReleaseScheduleDateService } from '@/lib/services/release-schedule-date-service';

test('S1: resolvePostgresSsl enforces strict CA and hostname verification for verify-ca and verify-full', () => {
  assert.equal(resolvePostgresSsl('postgresql://user:pass@host:5432/db'), undefined);
  assert.equal(resolvePostgresSsl('postgresql://user:pass@host:5432/db?sslmode=disable'), false);
  assert.deepEqual(
    resolvePostgresSsl('postgresql://user:pass@host:5432/db?sslmode=require'),
    { rejectUnauthorized: false },
  );

  const verifyCa = resolvePostgresSsl('postgresql://user:pass@host:5432/db?sslmode=verify-ca');
  assert.ok(verifyCa && typeof verifyCa === 'object');
  assert.equal(verifyCa.rejectUnauthorized, true);
  assert.equal(typeof verifyCa.checkServerIdentity, 'function');

  const verifyFull = resolvePostgresSsl('postgresql://user:pass@host:5432/db?sslmode=verify-full');
  assert.ok(verifyFull && typeof verifyFull === 'object');
  assert.equal(verifyFull.rejectUnauthorized, true);
  assert.equal(verifyFull.checkServerIdentity, undefined);

  assert.throws(
    () => resolvePostgresSsl('postgresql://user:pass@host:5432/db?sslmode=bogus'),
    /Unsupported PostgreSQL sslmode/,
  );

  assert.throws(
    () =>
      resolvePostgresSsl(
        'postgresql://user:SUPER_SECRET_PASS@host:5432/db?sslmode=verify-full&sslrootcert=/nonexistent/ca.crt',
      ),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.ok(!err.message.includes('SUPER_SECRET_PASS'));
      return true;
    },
  );
});

test('D1: MovieDigitalReleaseDateService and ReleaseScheduleDateService distinguish provider errors from empty dates', async (t) => {
  const savedTmdb = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = 'test-key';
  t.after(() => {
    if (savedTmdb === undefined) delete process.env.TMDB_API_KEY;
    else process.env.TMDB_API_KEY = savedTmdb;
  });

  // Имитируем сетевой сбой внешнего API (TMDB) без обращения к реальной БД
  t.mock.method(MediaExternalIdsService, 'findOne', async () => null);
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('ECONNRESET');
  });

  const movieOutcome = await MovieDigitalReleaseDateService.resolveDisplayWithStatus(999_001);
  assert.equal(movieOutcome.status, 'error');

  const showOutcome = await ReleaseScheduleDateService.resolveShowWithStatus(999_002, 'ru');
  assert.equal(showOutcome.status, 'error');
});
