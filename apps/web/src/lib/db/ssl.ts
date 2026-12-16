import { readFileSync } from 'node:fs';
import type { ConnectionOptions } from 'node:tls';

export type PostgresSslOption = boolean | ConnectionOptions | undefined;

function extractQueryParam(connectionString: string, key: string): string | null {
  try {
    return new URL(connectionString).searchParams.get(key);
  } catch {
    const queryIndex = connectionString.indexOf('?');
    if (queryIndex === -1) return null;
    const params = new URLSearchParams(connectionString.slice(queryIndex + 1));
    return params.get(key);
  }
}

function loadCaCertificate(connectionString: string): string | undefined {
  const inlineCa = process.env.DATABASE_SSL_CA?.trim();
  if (inlineCa) {
    return inlineCa.replace(/\\n/g, '\n');
  }

  const certPath =
    extractQueryParam(connectionString, 'sslrootcert')?.trim() ||
    process.env.PGSSLROOTCERT?.trim() ||
    null;
  if (!certPath) return undefined;

  try {
    return readFileSync(certPath, 'utf8');
  } catch {
    throw new Error(`Failed to read PostgreSQL SSL root certificate from ${certPath}`);
  }
}

/**
 * Единый разбор режима SSL для postgres-js по семантике libpq:
 * - disable: без TLS
 * - require: шифрование без проверки CA (совместимо с self-signed облачных БД)
 * - verify-ca: обязательная проверка цепочки CA, без проверки hostname
 * - verify-full: обязательная проверка цепочки CA и имени сервера (SNI/hostname)
 */
export function resolvePostgresSsl(connectionString: string): PostgresSslOption {
  const rawMode = (
    extractQueryParam(connectionString, 'sslmode') ||
    process.env.PGSSLMODE ||
    ''
  )
    .trim()
    .toLowerCase();

  if (!rawMode || rawMode === 'allow' || rawMode === 'prefer') {
    return undefined;
  }

  if (rawMode === 'disable') {
    return false;
  }

  if (rawMode === 'require') {
    return { rejectUnauthorized: false };
  }

  if (rawMode === 'verify-ca') {
    const ca = loadCaCertificate(connectionString);
    return {
      rejectUnauthorized: true,
      checkServerIdentity: () => undefined,
      ...(ca ? { ca } : {}),
    };
  }

  if (rawMode === 'verify-full') {
    const ca = loadCaCertificate(connectionString);
    return {
      rejectUnauthorized: true,
      ...(ca ? { ca } : {}),
    };
  }

  throw new Error(`Unsupported PostgreSQL sslmode: "${rawMode}"`);
}
