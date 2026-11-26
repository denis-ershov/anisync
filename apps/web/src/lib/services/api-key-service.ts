import { and, desc, eq, isNull } from 'drizzle-orm';
import {
  apiKeyScopes,
  db,
  userApiKeys,
  userSettings,
  type ApiKeyScope,
  type UserApiKey,
} from '@/lib/db';
import {
  generateApiKey,
  hashApiKey,
  isValidApiKeyFormat,
} from '@/lib/external-api/key-crypto';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('service:api-keys');

/** Максимальное количество активных ключей на одного пользователя. */
export const MAX_ACTIVE_API_KEYS_PER_USER = 20;

/** Минимальный интервал обновления last_used_at, чтобы не перегружать БД при частых запросах. */
const LAST_USED_THROTTLE_MS = 60_000;

export interface ApiKeyDto {
  id: number;
  name: string;
  keyPrefix: string;
  scopes: ApiKeyScope[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  isExpired: boolean;
}

export interface CreateApiKeyInput {
  name: string;
  scopes: ApiKeyScope[];
  expiresInDays?: number | null;
}

export interface AuthenticatedApiKey {
  keyId: number;
  userId: number;
  scopes: ApiKeyScope[];
  timezone: string;
  language: 'en' | 'ru';
}

function toDto(row: UserApiKey): ApiKeyDto {
  const now = Date.now();
  const isExpired = Boolean(row.expiresAt && row.expiresAt.getTime() <= now);
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.keyPrefix,
    scopes: row.scopes,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    isExpired,
  };
}

export class ApiKeyService {
  /** Возвращает список активных (не отозванных) API-ключей пользователя без хешей. */
  static async listForUser(userId: number): Promise<ApiKeyDto[]> {
    const rows = await db
      .select()
      .from(userApiKeys)
      .where(and(eq(userApiKeys.userId, userId), isNull(userApiKeys.revokedAt)))
      .orderBy(desc(userApiKeys.createdAt));

    return rows.map(toDto);
  }

  /** Создаёт новый API-ключ и возвращает сырой ключ ровно один раз. */
  static async createForUser(
    userId: number,
    input: CreateApiKeyInput
  ): Promise<{ key: ApiKeyDto; plainTextKey: string }> {
    const name = input.name.trim();
    if (name.length < 1 || name.length > 80) {
      throw new Error('Key name must be between 1 and 80 characters');
    }

    const allowedScopeSet = new Set<string>(apiKeyScopes);
    const uniqueScopes = Array.from(
      new Set(input.scopes.filter((s): s is ApiKeyScope => allowedScopeSet.has(s)))
    );
    if (uniqueScopes.length === 0) {
      throw new Error('At least one valid scope is required');
    }

    const activeKeys = await db
      .select({ id: userApiKeys.id })
      .from(userApiKeys)
      .where(and(eq(userApiKeys.userId, userId), isNull(userApiKeys.revokedAt)));

    if (activeKeys.length >= MAX_ACTIVE_API_KEYS_PER_USER) {
      throw new Error(`Maximum of ${MAX_ACTIVE_API_KEYS_PER_USER} active API keys reached`);
    }

    let expiresAt: Date | null = null;
    if (input.expiresInDays != null) {
      if (
        !Number.isInteger(input.expiresInDays) ||
        input.expiresInDays < 1 ||
        input.expiresInDays > 3650
      ) {
        throw new Error('expiresInDays must be an integer between 1 and 3650');
      }
      expiresAt = new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000);
    }

    const generated = generateApiKey();
    const [inserted] = await db
      .insert(userApiKeys)
      .values({
        userId,
        name,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        scopes: uniqueScopes,
        expiresAt,
      })
      .returning();

    log.info({ userId, keyId: inserted.id, scopes: uniqueScopes }, 'API key created');

    return {
      key: toDto(inserted),
      plainTextKey: generated.plainTextKey,
    };
  }

  /** Отзывает ключ, проверяя принадлежность пользователю (защита от IDOR/BOLA). */
  static async revokeForUser(userId: number, keyId: number): Promise<boolean> {
    const updated = await db
      .update(userApiKeys)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(userApiKeys.id, keyId),
          eq(userApiKeys.userId, userId),
          isNull(userApiKeys.revokedAt)
        )
      )
      .returning({ id: userApiKeys.id });

    if (updated.length > 0) {
      log.info({ userId, keyId }, 'API key revoked');
      return true;
    }
    return false;
  }

  /** Проверяет API-ключ по SHA-256 хешу и возвращает контекст владельца. */
  static async authenticate(rawKey: string): Promise<AuthenticatedApiKey | null> {
    if (!isValidApiKeyFormat(rawKey)) {
      return null;
    }

    const keyHash = hashApiKey(rawKey);
    const rows = await db
      .select({
        id: userApiKeys.id,
        userId: userApiKeys.userId,
        scopes: userApiKeys.scopes,
        expiresAt: userApiKeys.expiresAt,
        revokedAt: userApiKeys.revokedAt,
        lastUsedAt: userApiKeys.lastUsedAt,
        timezone: userSettings.timezone,
        language: userSettings.language,
      })
      .from(userApiKeys)
      .leftJoin(userSettings, eq(userSettings.userId, userApiKeys.userId))
      .where(eq(userApiKeys.keyHash, keyHash))
      .limit(1);

    const row = rows[0];
    if (!row || row.revokedAt) {
      return null;
    }

    const now = new Date();
    if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) {
      return null;
    }

    // Обновляем last_used_at не чаще раза в минуту, не блокируя ответ
    if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= LAST_USED_THROTTLE_MS) {
      void db
        .update(userApiKeys)
        .set({ lastUsedAt: now })
        .where(eq(userApiKeys.id, row.id))
        .catch((err) => {
          log.warn({ err, keyId: row.id }, 'Failed to update API key last_used_at');
        });
    }

    return {
      keyId: row.id,
      userId: row.userId,
      scopes: row.scopes,
      timezone: row.timezone ?? 'Europe/Moscow',
      language: row.language ?? 'en',
    };
  }
}
