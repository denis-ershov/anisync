import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '@/lib/config';
import * as schema from './schema';
import { resolvePostgresSsl } from './ssl';

const connectionString = env.DATABASE_URL;

function parseBoundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function isPgBouncerPooler(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    return parsed.port === '6432' || parsed.searchParams.get('pgbouncer') === 'true';
  } catch {
    return false;
  }
}

const poolMax = parseBoundedInt(process.env.DATABASE_POOL_MAX, 10, 2, 30);
const statementTimeoutMs = parseBoundedInt(process.env.DATABASE_STATEMENT_TIMEOUT_MS, 30_000, 1_000, 300_000);

const globalForDb = globalThis as unknown as {
  _postgresClient?: postgres.Sql;
};

const client =
  globalForDb._postgresClient ??
  postgres(connectionString, {
    max: poolMax,
    idle_timeout: 20,
    connect_timeout: 30,
    // Coolify / PgBouncer (часто :6432) в transaction mode не любят prepared statements и startup parameters.
    prepare: false,
    ...(isPgBouncerPooler(connectionString)
      ? {}
      : {
          connection: {
            statement_timeout: statementTimeoutMs,
          },
        }),
    ssl: resolvePostgresSsl(connectionString),
    onnotice: () => {},
    transform: {
      undefined: null,
    },
  });

if (process.env.NODE_ENV !== 'production') {
  globalForDb._postgresClient = client;
}

export const db = drizzle(client, { schema });
export * from './schema';

export const closeConnection = async () => {
  await client.end();
};

export const testConnection = async () => {
  try {
    await client`SELECT 1`;
    return true;
  } catch {
    return false;
  }
};
