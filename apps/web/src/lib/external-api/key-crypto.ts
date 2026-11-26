import { createHash, randomBytes } from 'node:crypto';

/** Префикс всех персональных ключей внешнего API AniSync. */
export const API_KEY_PREFIX = 'as_live_';

/** Длина отображаемого префикса ключа (as_live_ + 8 hex-символов). */
const VISIBLE_PREFIX_LENGTH = API_KEY_PREFIX.length + 8;

/** Ожидаемый формат ключа: as_live_ + 64 hex-символа (256 бит энтропии). */
const API_KEY_REGEX = /^as_live_[0-9a-f]{64}$/;

export interface GeneratedApiKey {
  plainTextKey: string;
  keyPrefix: string;
  keyHash: string;
}

/** Хеширует сырой API-ключ через SHA-256 для безопасного хранения в БД. */
export function hashApiKey(rawKey: string): string {
  return createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

/** Проверяет синтаксический формат ключа до обращения к БД. */
export function isValidApiKeyFormat(rawKey: string): boolean {
  return API_KEY_REGEX.test(rawKey);
}

/** Генерирует криптостойкий персональный API-ключ и его производные для БД. */
export function generateApiKey(): GeneratedApiKey {
  const secretHex = randomBytes(32).toString('hex');
  const plainTextKey = `${API_KEY_PREFIX}${secretHex}`;
  return {
    plainTextKey,
    keyPrefix: plainTextKey.slice(0, VISIBLE_PREFIX_LENGTH),
    keyHash: hashApiKey(plainTextKey),
  };
}
