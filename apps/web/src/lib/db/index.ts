import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '@/lib/config';
import * as schema from './schema';
import { resolvePostgresSsl } from './ssl';

const connectionString = env.DATABASE_URL;

const globalForDb = globalThis as unknown as {
  _postgresClient?: postgres.Sql;
};

const client =
  globalForDb._postgresClient ??
  postgres(connectionString, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 30,
    // Coolify / PgBouncer (часто :6432) в transaction mode не любят prepared statements.
    prepare: false,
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
