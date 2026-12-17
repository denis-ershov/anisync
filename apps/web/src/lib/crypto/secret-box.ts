import crypto from 'node:crypto';

import { env } from '@/lib/config';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('crypto:secret-box');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const KEY_LENGTH = 32;
const CURRENT_VERSION = 'v1';

let warnedFallbackKey = false;

function deriveKey(purpose: string): Buffer {
  const dedicatedKey = process.env.IGDB_ENCRYPTION_KEY?.trim();
  if (!dedicatedKey && process.env.NODE_ENV === 'production' && !warnedFallbackKey) {
    warnedFallbackKey = true;
    log.warn(
      'IGDB_ENCRYPTION_KEY is not set; falling back to JWT_SECRET. Set a dedicated IGDB_ENCRYPTION_KEY so rotating JWT_SECRET does not invalidate encrypted IGDB credentials.'
    );
  }
  const master = dedicatedKey || env.JWT_SECRET;
  const derived = crypto.hkdfSync(
    'sha256',
    Buffer.from(master, 'utf8'),
    Buffer.from('anisync-secret-box-salt-v1', 'utf8'),
    Buffer.from(purpose, 'utf8'),
    KEY_LENGTH
  );
  return Buffer.from(derived);
}

/**
 * Шифрует пользовательский секрет с помощью AES-256-GCM и AAD-привязкой к владельцу.
 * Формат: v1:<iv_b64>:<authTag_b64>:<ciphertext_b64>
 */
export function encryptSecret(plaintext: string, aad: string, purpose = 'igdb-credentials'): string {
  const key = deriveKey(purpose);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    CURRENT_VERSION,
    iv.toString('base64'),
    authTag.toString('base64'),
    encrypted.toString('base64'),
  ].join(':');
}

/**
 * Расшифровывает секрет, проверяя тег аутентификации и AAD (привязку к userId).
 */
export function decryptSecret(payload: string, aad: string, purpose = 'igdb-credentials'): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== CURRENT_VERSION) {
    throw new Error('Unsupported encrypted secret format');
  }

  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const encrypted = Buffer.from(dataB64, 'base64');

  const key = deriveKey(purpose);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}
