import { and, desc, eq, inArray } from 'drizzle-orm';

import { env } from '@/lib/config';
import { decryptSecret, encryptSecret } from '@/lib/crypto/secret-box';
import {
  db,
  gameLibraryEntries,
  userGameSettings,
  type GameLibraryStatus,
} from '@/lib/db';
import type {
  GameCatalogCardDto,
  GameCatalogSort,
  GameDetailDto,
  GameLibraryEntryDto,
  GamePlatformRef,
  IgdbConnectionStatusDto,
} from '@/lib/games/types';
import {
  getIgdbGameDetails,
  IgdbApiError,
  invalidateIgdbTokenCache,
  listIgdbGames,
  verifyIgdbCredentials,
  type IgdbCredentials,
} from '@/lib/integrations/igdb/client';

function aadForUser(userId: number): string {
  return `igdb:user:${userId}`;
}

export function hasServerIgdbCredentials(): boolean {
  return Boolean(env.IGDB_CLIENT_ID && env.IGDB_CLIENT_SECRET);
}

function mapLibraryRow(row: typeof gameLibraryEntries.$inferSelect): GameLibraryEntryDto {
  return {
    id: row.id,
    igdbId: row.igdbId,
    slug: row.slug ?? null,
    title: row.title,
    coverUrl: row.coverUrl ?? null,
    backdropUrl: row.backdropUrl ?? null,
    releaseYear: row.releaseYear ?? null,
    firstReleaseDate: row.firstReleaseDate ?? null,
    genres: Array.isArray(row.genres) ? row.genres : [],
    platforms: Array.isArray(row.platforms) ? row.platforms : [],
    igdbRating: row.igdbRating != null ? Number(row.igdbRating) : null,
    status: row.status,
    platformId: row.platformId ?? null,
    platformName: row.platformName ?? null,
    personalRating: row.personalRating ?? null,
    hoursPlayed: row.hoursPlayed != null ? Number(row.hoursPlayed) : null,
    notes: row.notes ?? null,
    addedAt: row.addedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class GameService {
  static async getConnectionStatus(userId: number): Promise<IgdbConnectionStatusDto> {
    const [row] = await db
      .select()
      .from(userGameSettings)
      .where(eq(userGameSettings.userId, userId))
      .limit(1);

    const serverAvailable = hasServerIgdbCredentials();
    if (!row) {
      return {
        enabled: false,
        useServerCredentials: false,
        hasCustomCredentials: false,
        serverCredentialsAvailable: serverAvailable,
        verifiedAt: null,
        lastError: null,
      };
    }

    return {
      enabled: row.enabled,
      useServerCredentials: row.useServerCredentials,
      hasCustomCredentials: Boolean(row.clientIdEnc && row.clientSecretEnc),
      serverCredentialsAvailable: serverAvailable,
      verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
      lastError: row.lastError ?? null,
    };
  }

  static async isEnabledForUser(userId: number): Promise<boolean> {
    const [row] = await db
      .select({ enabled: userGameSettings.enabled })
      .from(userGameSettings)
      .where(eq(userGameSettings.userId, userId))
      .limit(1);
    return Boolean(row?.enabled);
  }

  static async resolveUserCredentials(userId: number): Promise<IgdbCredentials | null> {
    const [row] = await db
      .select()
      .from(userGameSettings)
      .where(eq(userGameSettings.userId, userId))
      .limit(1);

    if (!row || !row.enabled) {
      return null;
    }

    if (row.useServerCredentials) {
      if (!env.IGDB_CLIENT_ID || !env.IGDB_CLIENT_SECRET) {
        return null;
      }
      return {
        clientId: env.IGDB_CLIENT_ID,
        clientSecret: env.IGDB_CLIENT_SECRET,
        cacheScope: 'server',
      };
    }

    if (!row.clientIdEnc || !row.clientSecretEnc) {
      return null;
    }

    const aad = aadForUser(userId);
    const clientId = decryptSecret(row.clientIdEnc, aad);
    const clientSecret = decryptSecret(row.clientSecretEnc, aad);
    return {
      clientId,
      clientSecret,
      cacheScope: `u${userId}v${row.keyVersion}`,
    };
  }

  /**
   * Проверяет и сохраняет подключение IGDB.
   * При ошибке проверки прежние рабочие реквизиты НЕ затираются.
   */
  static async connect(
    userId: number,
    input: {
      useServerCredentials?: boolean;
      clientId?: string;
      clientSecret?: string;
    }
  ): Promise<IgdbConnectionStatusDto> {
    const now = new Date();
    const [existing] = await db
      .select()
      .from(userGameSettings)
      .where(eq(userGameSettings.userId, userId))
      .limit(1);

    if (input.useServerCredentials) {
      if (!env.IGDB_CLIENT_ID || !env.IGDB_CLIENT_SECRET) {
        throw new IgdbApiError('Серверные ключи IGDB не настроены администратором', 400, 'AUTH_INVALID');
      }

      const creds: IgdbCredentials = {
        clientId: env.IGDB_CLIENT_ID,
        clientSecret: env.IGDB_CLIENT_SECRET,
        cacheScope: 'server',
      };
      await verifyIgdbCredentials(creds);

      if (existing) {
        await db
          .update(userGameSettings)
          .set({
            enabled: true,
            useServerCredentials: true,
            verifiedAt: now,
            lastError: null,
            updatedAt: now,
          })
          .where(eq(userGameSettings.userId, userId));
      } else {
        await db.insert(userGameSettings).values({
          userId,
          enabled: true,
          useServerCredentials: true,
          verifiedAt: now,
          lastError: null,
        });
      }

      return this.getConnectionStatus(userId);
    }

    const clientId = input.clientId?.trim() || '';
    const clientSecret = input.clientSecret?.trim() || '';
    if (!clientId || !clientSecret) {
      throw new IgdbApiError('Укажите Client ID и Client Secret из Twitch Developer Console', 400, 'AUTH_INVALID');
    }

    const nextVersion = (existing?.keyVersion ?? 0) + 1;
    const creds: IgdbCredentials = {
      clientId,
      clientSecret,
      cacheScope: `u${userId}v${nextVersion}`,
    };

    // Проверяем реальный доступ к Twitch OAuth + IGDB API до сохранения в БД
    await verifyIgdbCredentials(creds);

    const aad = aadForUser(userId);
    const clientIdEnc = encryptSecret(clientId, aad);
    const clientSecretEnc = encryptSecret(clientSecret, aad);

    if (existing) {
      await db
        .update(userGameSettings)
        .set({
          enabled: true,
          useServerCredentials: false,
          clientIdEnc,
          clientSecretEnc,
          keyVersion: nextVersion,
          verifiedAt: now,
          lastError: null,
          updatedAt: now,
        })
        .where(eq(userGameSettings.userId, userId));
    } else {
      await db.insert(userGameSettings).values({
        userId,
        enabled: true,
        useServerCredentials: false,
        clientIdEnc,
        clientSecretEnc,
        keyVersion: nextVersion,
        verifiedAt: now,
        lastError: null,
      });
    }

    return this.getConnectionStatus(userId);
  }

  /**
   * Отключает интеграцию и удаляет сохранённые реквизиты.
   * Личная библиотека game_library_entries при этом сохраняется у владельца.
   */
  static async disconnect(userId: number): Promise<IgdbConnectionStatusDto> {
    const existingCreds = await this.resolveUserCredentials(userId).catch(() => null);
    if (existingCreds && !existingCreds.cacheScope.startsWith('server')) {
      invalidateIgdbTokenCache(existingCreds);
    }

    await db
      .update(userGameSettings)
      .set({
        enabled: false,
        useServerCredentials: false,
        clientIdEnc: null,
        clientSecretEnc: null,
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(userGameSettings.userId, userId));

    return this.getConnectionStatus(userId);
  }

  static async listCatalog(
    userId: number,
    params: {
      q?: string;
      platform?: number | null;
      genre?: number | null;
      sort?: GameCatalogSort;
      page?: number;
      pageSize?: number;
    }
  ): Promise<GameCatalogCardDto[]> {
    const creds = await this.resolveUserCredentials(userId);
    if (!creds) {
      throw new IgdbApiError('Интеграция IGDB не подключена', 403, 'AUTH_INVALID');
    }

    const cards = await listIgdbGames(creds, params);
    if (cards.length === 0) {
      return [];
    }

    const igdbIds = cards.map((c) => c.igdbId);
    const saved = await db
      .select()
      .from(gameLibraryEntries)
      .where(and(eq(gameLibraryEntries.userId, userId), inArray(gameLibraryEntries.igdbId, igdbIds)));
    const savedMap = new Map(saved.map((row) => [row.igdbId, mapLibraryRow(row)]));

    return cards.map((card) => ({
      ...card,
      libraryEntry: savedMap.get(card.igdbId) ?? null,
    }));
  }

  static async getGameDetail(
    userId: number,
    igdbId: number,
    locale: 'ru' | 'en' = 'ru'
  ): Promise<GameDetailDto | null> {
    const creds = await this.resolveUserCredentials(userId);
    if (!creds) {
      throw new IgdbApiError('Интеграция IGDB не подключена', 403, 'AUTH_INVALID');
    }

    const [detail, savedRows] = await Promise.all([
      getIgdbGameDetails(creds, igdbId, locale),
      db
        .select()
        .from(gameLibraryEntries)
        .where(and(eq(gameLibraryEntries.userId, userId), eq(gameLibraryEntries.igdbId, igdbId)))
        .limit(1),
    ]);

    if (!detail) {
      return null;
    }

    return {
      ...detail,
      libraryEntry: savedRows[0] ? mapLibraryRow(savedRows[0]) : null,
    };
  }

  static async listLibrary(
    userId: number,
    filter?: { status?: GameLibraryStatus | 'all' }
  ): Promise<{
    items: GameLibraryEntryDto[];
    counts: Record<GameLibraryStatus | 'all', number>;
  }> {
    const rows = await db
      .select()
      .from(gameLibraryEntries)
      .where(eq(gameLibraryEntries.userId, userId))
      .orderBy(desc(gameLibraryEntries.updatedAt));

    const allDtos = rows.map(mapLibraryRow);
    const counts: Record<GameLibraryStatus | 'all', number> = {
      all: allDtos.length,
      plan: 0,
      playing: 0,
      completed: 0,
      on_hold: 0,
      dropped: 0,
    };

    for (const item of allDtos) {
      counts[item.status] += 1;
    }

    const items =
      filter?.status && filter.status !== 'all'
        ? allDtos.filter((item) => item.status === filter.status)
        : allDtos;

    return { items, counts };
  }

  static async upsertLibraryEntry(
    userId: number,
    igdbId: number,
    input: {
      status: GameLibraryStatus;
      platformId?: number | null;
      platformName?: string | null;
      personalRating?: number | null;
      hoursPlayed?: number | null;
      notes?: string | null;
      meta?: {
        slug?: string | null;
        title?: string;
        coverUrl?: string | null;
        backdropUrl?: string | null;
        releaseYear?: number | null;
        firstReleaseDate?: string | null;
        genres?: string[];
        platforms?: GamePlatformRef[];
        igdbRating?: number | null;
      };
    }
  ): Promise<GameLibraryEntryDto> {
    const [existing] = await db
      .select()
      .from(gameLibraryEntries)
      .where(and(eq(gameLibraryEntries.userId, userId), eq(gameLibraryEntries.igdbId, igdbId)))
      .limit(1);

    const now = new Date();
    const cleanRating =
      input.personalRating == null
        ? null
        : Math.max(1, Math.min(10, Math.round(input.personalRating)));
    const cleanHours =
      input.hoursPlayed == null
        ? null
        : Math.max(0, Math.min(99999, Math.round(input.hoursPlayed * 10) / 10));
    const cleanNotes = input.notes != null ? input.notes.trim().slice(0, 2000) || null : null;

    if (existing) {
      const [updated] = await db
        .update(gameLibraryEntries)
        .set({
          status: input.status,
          platformId: input.platformId !== undefined ? input.platformId : existing.platformId,
          platformName: input.platformName !== undefined ? input.platformName : existing.platformName,
          personalRating: input.personalRating !== undefined ? cleanRating : existing.personalRating,
          hoursPlayed: input.hoursPlayed !== undefined ? cleanHours : existing.hoursPlayed,
          notes: input.notes !== undefined ? cleanNotes : existing.notes,
          title: input.meta?.title || existing.title,
          slug: input.meta?.slug !== undefined ? input.meta.slug : existing.slug,
          coverUrl: input.meta?.coverUrl !== undefined ? input.meta.coverUrl : existing.coverUrl,
          backdropUrl: input.meta?.backdropUrl !== undefined ? input.meta.backdropUrl : existing.backdropUrl,
          releaseYear: input.meta?.releaseYear !== undefined ? input.meta.releaseYear : existing.releaseYear,
          firstReleaseDate:
            input.meta?.firstReleaseDate !== undefined ? input.meta.firstReleaseDate : existing.firstReleaseDate,
          genres: input.meta?.genres !== undefined ? input.meta.genres : existing.genres,
          platforms: input.meta?.platforms !== undefined ? input.meta.platforms : existing.platforms,
          igdbRating: input.meta?.igdbRating !== undefined ? input.meta.igdbRating : existing.igdbRating,
          updatedAt: now,
        })
        .where(and(eq(gameLibraryEntries.userId, userId), eq(gameLibraryEntries.igdbId, igdbId)))
        .returning();

      return mapLibraryRow(updated);
    }

    const title = input.meta?.title?.trim() || `Game #${igdbId}`;
    const [inserted] = await db
      .insert(gameLibraryEntries)
      .values({
        userId,
        igdbId,
        slug: input.meta?.slug ?? null,
        title,
        coverUrl: input.meta?.coverUrl ?? null,
        backdropUrl: input.meta?.backdropUrl ?? null,
        releaseYear: input.meta?.releaseYear ?? null,
        firstReleaseDate: input.meta?.firstReleaseDate ?? null,
        genres: input.meta?.genres ?? [],
        platforms: input.meta?.platforms ?? [],
        igdbRating: input.meta?.igdbRating ?? null,
        status: input.status,
        platformId: input.platformId ?? null,
        platformName: input.platformName ?? null,
        personalRating: cleanRating,
        hoursPlayed: cleanHours,
        notes: cleanNotes,
        addedAt: now,
        updatedAt: now,
      })
      .returning();

    return mapLibraryRow(inserted);
  }

  static async deleteLibraryEntry(userId: number, igdbId: number): Promise<boolean> {
    const deleted = await db
      .delete(gameLibraryEntries)
      .where(and(eq(gameLibraryEntries.userId, userId), eq(gameLibraryEntries.igdbId, igdbId)))
      .returning({ id: gameLibraryEntries.id });
    return deleted.length > 0;
  }
}
