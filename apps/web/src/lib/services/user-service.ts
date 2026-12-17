import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { eq, or } from 'drizzle-orm';
import { buildUserAvatarUrl, type AllowedAvatarMime } from '@/lib/avatar';
import { db, userGameSettings, userSettings, userSessions, users, torrentMetadataRefreshFields, type TorrentMetadataRefreshField } from '@/lib/db';
import { env } from '@/lib/config';
import type { User, UserSettings } from '@/lib/db/schema';
import type {
  AuthUser,
  CreateUserData,
  LoginData,
  UpdateUserData,
  UpdateUserSettingsData,
} from '@/lib/types';

/** Хеширует токен сессии перед сохранением в БД (S4). */
export function hashSessionToken(rawToken: string): string {
  return `sha256:${crypto.createHash('sha256').update(rawToken).digest('hex')}`;
}

function toIsoString(value: Date | string | null | undefined) {
  if (!value) {
    return new Date().toISOString();
  }

  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toAuthUser(user: User, settings: UserSettings, igdbEnabled = false): AuthUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    displayName: user.displayName || undefined,
    role: user.role,
    bio: user.bio || undefined,
    avatarUrl: buildUserAvatarUrl(user.id, user.avatarUpdatedAt, Boolean(user.avatarData)),
    settings: {
      id: settings.id,
      userId: settings.userId,
      theme: settings.theme,
      language: settings.language,
      timezone: settings.timezone || 'Europe/Moscow',
      primaryService: settings.primaryService || undefined,
      secondaryService: settings.secondaryService || undefined,
      enabledModules: settings.enabledModules ?? ['anime'],
      notificationPreferences: settings.notificationPreferences ?? { inApp: true },
      autoRefreshTorrentMetadata: settings.autoRefreshTorrentMetadata ?? false,
      torrentMetadataRefreshFields: settings.torrentMetadataRefreshFields ?? [
        'posters',
        'ratings',
        'genres',
        'plot',
        'details',
        'episodes',
      ],
      igdbEnabled,
      createdAt: toIsoString(settings.createdAt),
      updatedAt: toIsoString(settings.updatedAt),
    },
  };
}

export class UserService {
  static async createUser(userData: CreateUserData, locale: string = 'en'): Promise<User> {
    const passwordHash = await bcrypt.hash(userData.password, 10);

    const [newUser] = await db
      .insert(users)
      .values({
        username: userData.username,
        email: userData.email,
        passwordHash,
        displayName: userData.username,
        bio: userData.bio || '',
      })
      .returning();

    if (!newUser) {
      throw new Error('Failed to create user');
    }

    await db.insert(userSettings).values({
      userId: newUser.id,
      theme: 'dark',
      language: locale as 'en' | 'ru',
    });

    return newUser;
  }

  static async getUserById(id: number): Promise<User | null> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user || null;
  }

  static async getUserWithSettings(id: number): Promise<AuthUser | null> {
    const user = await this.getUserById(id);
    if (!user) {
      return null;
    }

    const settings = await this.getUserSettings(id);
    if (!settings) {
      return null;
    }

    const [gameSetting] = await db
      .select({ enabled: userGameSettings.enabled })
      .from(userGameSettings)
      .where(eq(userGameSettings.userId, id))
      .limit(1)
      .catch(() => []);

    return toAuthUser(user, settings, Boolean(gameSetting?.enabled));
  }

  static async getUserByEmail(email: string): Promise<User | null> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user || null;
  }

  static async getUserByUsername(username: string): Promise<User | null> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user || null;
  }

  static async updateUser(id: number, userData: UpdateUserData): Promise<User | null> {
    const updateData: Partial<typeof users.$inferInsert> = {};

    if (userData.username) updateData.username = userData.username;
    if (userData.email) updateData.email = userData.email;
    if (userData.bio !== undefined) updateData.bio = userData.bio;
    if (userData.displayName !== undefined) updateData.displayName = userData.displayName;

    if (Object.keys(updateData).length === 0) {
      return this.getUserById(id);
    }

    updateData.updatedAt = new Date();

    const [updatedUser] = await db.update(users).set(updateData).where(eq(users.id, id)).returning();
    return updatedUser || null;
  }

  static async deleteUser(id: number): Promise<boolean> {
    const result = await db.delete(users).where(eq(users.id, id)).returning();
    return result.length > 0;
  }

  static async verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  static async changePassword(userId: number, currentPassword: string, nextPassword: string): Promise<boolean> {
    const user = await this.getUserById(userId);
    if (!user) {
      return false;
    }

    const isValid = await this.verifyPassword(currentPassword, user.passwordHash);
    if (!isValid) {
      return false;
    }

    const passwordHash = await bcrypt.hash(nextPassword, 10);
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          passwordHash,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId));

      await tx.delete(userSessions).where(eq(userSessions.userId, userId));
    });
    return true;
  }

  static async login(loginData: LoginData): Promise<{ user: AuthUser; token: string } | null> {
    const user = await this.getUserByEmail(loginData.email);
    if (!user) {
      return null;
    }

    const isValidPassword = await this.verifyPassword(loginData.password, user.passwordHash);
    if (!isValidPassword) {
      return null;
    }

    const settings = await this.getUserSettings(user.id);
    if (!settings) {
      return null;
    }

    const sessionToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);

    await db.insert(userSessions).values({
      id: crypto.randomUUID(),
      userId: user.id,
      token: hashSessionToken(sessionToken),
      expiresAt,
    });

    const [gameSetting] = await db
      .select({ enabled: userGameSettings.enabled })
      .from(userGameSettings)
      .where(eq(userGameSettings.userId, user.id))
      .limit(1)
      .catch(() => []);

    return {
      user: toAuthUser(user, settings, Boolean(gameSetting?.enabled)),
      token: sessionToken,
    };
  }

  static async verifySessionToken(token: string): Promise<{ userId: number } | null> {
    if (!token) {
      return null;
    }

    const tokenHash = hashSessionToken(token);
    // Dual-read: поддерживаем и новые sha256-хеши, и legacy plaintext-токены без принудительного разлогина
    const session = await db
      .select()
      .from(userSessions)
      .where(or(eq(userSessions.token, tokenHash), eq(userSessions.token, token)))
      .limit(1);
    if (session.length === 0) {
      return null;
    }

    const sessionRecord = session[0];
    if (new Date(sessionRecord.expiresAt) < new Date()) {
      await db.delete(userSessions).where(eq(userSessions.id, sessionRecord.id));
      return null;
    }

    return {
      userId: sessionRecord.userId,
    };
  }

  static async getUserSettings(userId: number): Promise<UserSettings | null> {
    const [settings] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
    return settings || null;
  }

  static async clearUserSessions(userId: number) {
    await db.delete(userSessions).where(eq(userSessions.userId, userId));
  }

  static async updateUserAvatar(
    userId: number,
    base64Data: string,
    mime: AllowedAvatarMime
  ): Promise<string | null> {
    const now = new Date();
    const [updated] = await db
      .update(users)
      .set({
        avatarData: base64Data,
        avatarMime: mime,
        avatarUpdatedAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, userId))
      .returning({ id: users.id, avatarUpdatedAt: users.avatarUpdatedAt });

    if (!updated) return null;
    return buildUserAvatarUrl(updated.id, updated.avatarUpdatedAt, true);
  }

  static async clearUserAvatar(userId: number): Promise<void> {
    await db
      .update(users)
      .set({
        avatarData: null,
        avatarMime: null,
        avatarUpdatedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
  }

  static async getUserAvatar(userId: number): Promise<{ data: Buffer; mime: string } | null> {
    const [row] = await db
      .select({
        avatarData: users.avatarData,
        avatarMime: users.avatarMime,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!row?.avatarData || !row?.avatarMime) {
      return null;
    }
    return {
      data: Buffer.from(row.avatarData, 'base64'),
      mime: row.avatarMime,
    };
  }
}

export class UserSettingsService {
  static async getUserSettings(userId: number): Promise<UserSettings | null> {
    const [settings] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
    return settings || null;
  }

  static async updateUserSettings(userId: number, settingsData: UpdateUserSettingsData): Promise<UserSettings | null> {
    const updateData: Partial<typeof userSettings.$inferInsert> = {};
    const current = await this.getUserSettings(userId);

    if (settingsData.theme) updateData.theme = settingsData.theme;
    if (settingsData.language) updateData.language = settingsData.language;
    if (settingsData.timezone !== undefined) {
      const { isValidTimeZone, DEFAULT_TIMEZONE } = await import('@/lib/timezone');
      updateData.timezone = isValidTimeZone(settingsData.timezone)
        ? settingsData.timezone
        : DEFAULT_TIMEZONE;
    }
    if (settingsData.primaryService !== undefined) updateData.primaryService = settingsData.primaryService;
    if (settingsData.secondaryService !== undefined) updateData.secondaryService = settingsData.secondaryService;
    if (settingsData.enabledModules) updateData.enabledModules = settingsData.enabledModules;
    if (settingsData.notificationPreferences) {
      updateData.notificationPreferences = {
        ...(current?.notificationPreferences ?? { inApp: true, telegram: false, email: false }),
        ...settingsData.notificationPreferences,
      };
    }
    if (settingsData.autoRefreshTorrentMetadata !== undefined) {
      updateData.autoRefreshTorrentMetadata = settingsData.autoRefreshTorrentMetadata;
    }
    if (settingsData.torrentMetadataRefreshFields !== undefined) {
      const allowed = new Set<string>(torrentMetadataRefreshFields);
      const incoming = Array.isArray(settingsData.torrentMetadataRefreshFields)
        ? settingsData.torrentMetadataRefreshFields
        : [];
      const sanitized = incoming.filter((f): f is TorrentMetadataRefreshField =>
        allowed.has(f as TorrentMetadataRefreshField)
      );
      updateData.torrentMetadataRefreshFields = Array.from(new Set(sanitized));
    }

    const nextPrimary =
      settingsData.primaryService !== undefined ? settingsData.primaryService : current?.primaryService ?? null;
    let nextSecondary =
      settingsData.secondaryService !== undefined
        ? settingsData.secondaryService
        : current?.secondaryService ?? null;

    if (nextPrimary && nextSecondary && nextPrimary === nextSecondary) {
      nextSecondary = null;
      updateData.secondaryService = null;
    }

    if (settingsData.primaryService !== undefined && current?.secondaryService === settingsData.primaryService) {
      updateData.secondaryService = null;
      nextSecondary = null;
    }

    if (Object.keys(updateData).length === 0) {
      return this.getUserSettings(userId);
    }

    // Validate connected tokens when setting primary/secondary
    if (settingsData.primaryService || settingsData.secondaryService) {
      const { IntegrationService } = await import('@/lib/services/integration-service');
      const integrations = await IntegrationService.getUserIntegrations(userId);
      const connected = new Set(
        integrations.filter((row) => Boolean(row.accessToken)).map((row) => row.serviceName)
      );

      if (nextPrimary && !connected.has(nextPrimary)) {
        throw new Error('Primary service must be a connected integration');
      }
      if (nextSecondary && !connected.has(nextSecondary)) {
        throw new Error('Secondary service must be a connected integration');
      }
    }

    updateData.updatedAt = new Date();

    const [updated] = await db
      .update(userSettings)
      .set(updateData)
      .where(eq(userSettings.userId, userId))
      .returning();

    if (updated && settingsData.notificationPreferences?.telegramChatId !== undefined) {
      try {
        const { syncTorrentTelegram } = await import('@/lib/services/torrent-facade');
        await syncTorrentTelegram(
          userId,
          updated.notificationPreferences?.telegramChatId ?? null
        );
      } catch {
        // Torrents module may be disabled / NW unreachable — settings still saved.
      }
    }

    return updated || null;
  }
}
