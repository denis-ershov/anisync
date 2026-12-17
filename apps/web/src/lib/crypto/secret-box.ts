import crypto from 'node:crypto';

import { env } from '@/lib/config';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('crypto:secret-box');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const KEY_LENGTH = 32;
const CURRENT_VERSION = 'v1';

let warnedFallbackKey = false;

function deriveKeyFromMaster(master: string, purpose: string): Buffer {
  const derived = crypto.hkdfSync(
    'sha256',
    Buffer.from(master, 'utf8'),
    Buffer.from('anisync-secret-box-salt-v1', 'utf8'),
    Buffer.from(purpose, 'utf8'),
    KEY_LENGTH
  );
  return Buffer.from(derived);
}

function getPrimaryMasterKey(): string {
  const dedicatedKey = process.env.IGDB_ENCRYPTION_KEY?.trim();
  if (!dedicatedKey && process.env.NODE_ENV === 'production' && !warnedFallbackKey) {
    warnedFallbackKey = true;
    log.warn(
      'IGDB_ENCRYPTION_KEY is not set; falling back to JWT_SECRET. Set IGDB_ENCRYPTION_KEY (and IGDB_ENCRYPTION_KEY_PREVIOUS during rotation) for independent key lifecycle.'
    );
  }
  return dedicatedKey || env.JWT_SECRET;
}

function getDecryptionCandidateMasterKeys(): string[] {
  const candidates = [
    process.env.IGDB_ENCRYPTION_KEY?.trim(),
    process.env.IGDB_ENCRYPTION_KEY_PREVIOUS?.trim(),
    env.JWT_SECRET,
  ].filter((v): v is string => Boolean(v));
  return Array.from(new Set(candidates));
}

/**
 * Шифрует пользовательский секрет с помощью AES-256-GCM и AAD-привязкой к владельцу.
 * Формат: v1:<iv_b64>:<authTag_b64>:<ciphertext_b64>
 */
export function encryptSecret(plaintext: string, aad: string, purpose = 'igdb-credentials'): string {
  const key = deriveKeyFromMaster(getPrimaryMasterKey(), purpose);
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
 * Расшифровывает секрет с проверкой GCM auth tag и AAD.
 * Поддерживает плавную ротацию ключей (IGDB_ENCRYPTION_KEY -> IGDB_ENCRYPTION_KEY_PREVIOUS -> JWT_SECRET).
 */
export function decryptSecret(payload: string, aad: string, purpose = 'igdb-credentials'): string {
  return decryptWithKeyInfo(payload, aad, purpose).value;
}

export function decryptWithKeyInfo(payload: string, aad: string, purpose = 'igdb-credentials') {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== CURRENT_VERSION) {
    throw new Error('Unsupported encrypted secret format');
  }

  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const encrypted = Buffer.from(dataB64, 'base64');

  const masters = getDecryptionCandidateMasterKeys();
  let lastError: unknown;

  for (const master of masters) {
    try {
      const key = deriveKeyFromMaster(master, purpose);
      const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(authTag);

      const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
      return { value: decrypted.toString('utf8'), needsRotation: master !== getPrimaryMasterKey() };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Failed to decrypt secret');
}
