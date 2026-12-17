import { and, desc, eq, ilike, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm';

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
  GameReleaseItemDto,
  GameReleasesMonthResponseDto,
  IgdbConnectionStatusDto,
} from '@/lib/games/types';
import {
  getIgdbGameDetails,
  IgdbApiError,
  invalidateIgdbTokenCache,
  listIgdbGames,
  listIgdbMonthlyReleases,
  listIgdbSpotlightGames,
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
    favorite: row.favorite,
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
      useServerCredentials: serverAvailable || row.useServerCredentials,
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

  static async assertEnabledForUser(userId: number): Promise<void> {
    const enabled = await this.isEnabledForUser(userId);
    if (!enabled) {
      throw new IgdbApiError('Интеграция IGDB отключена', 403, 'IGDB_DISABLED');
    }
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

    if (hasServerIgdbCredentials() || row.useServerCredentials) {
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

    if (hasServerIgdbCredentials() || input.useServerCredentials) {
      if (!env.IGDB_CLIENT_ID || !env.IGDB_CLIENT_SECRET) {
        throw new IgdbApiError('Серверные ключи IGDB не настроены администратором', 400, 'AUTH_INVALID');
      }

      const creds: IgdbCredentials = {
        clientId: env.IGDB_CLIENT_ID,
        clientSecret: env.IGDB_CLIENT_SECRET,
        cacheScope: 'server',
      };
      await verifyIgdbCredentials(creds);

      const connection = { enabled: true, useServerCredentials: true, verifiedAt: now, lastError: null, updatedAt: now };
      await db.insert(userGameSettings).values({ userId, ...connection })
        .onConflictDoUpdate({ target: userGameSettings.userId, set: connection });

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
      platforms?: number[];
      genre?: number | null;
      genres?: number[];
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
    const ratings = await this.communityRatings(igdbIds);
    const savedMap = new Map(saved.map((row) => [row.igdbId, mapLibraryRow(row)]));

    return cards.map((card) => ({
      ...card,
      community: ratings.get(card.igdbId) ?? null,
      libraryEntry: savedMap.get(card.igdbId) ?? null,
    }));
  }

  static async listSpotlight(userId: number): Promise<GameCatalogCardDto[]> {
    const creds = await this.resolveUserCredentials(userId);
    if (!creds) {
      throw new IgdbApiError('Интеграция IGDB не подключена', 403, 'AUTH_INVALID');
    }

    const cards = await listIgdbSpotlightGames(creds);
    if (cards.length === 0) {
      return [];
    }

    const igdbIds = cards.map((c) => c.igdbId);
    const [saved, ratings] = await Promise.all([
      db
        .select()
        .from(gameLibraryEntries)
        .where(and(eq(gameLibraryEntries.userId, userId), inArray(gameLibraryEntries.igdbId, igdbIds))),
      this.communityRatings(igdbIds),
    ]);
    const savedMap = new Map(saved.map((row) => [row.igdbId, mapLibraryRow(row)]));

    return cards.map((card) => ({
      ...card,
      community: ratings.get(card.igdbId) ?? null,
      libraryEntry: savedMap.get(card.igdbId) ?? null,
    }));
  }

  /**
   * Календарь релизов игр за выбранный месяц (`year`, `month` 1..12).
   * Гарантированно включает игры из библиотеки пользователя, выходящие в этом месяце.
   */
  static async listMonthlyReleases(
    userId: number,
    params: { year: number; month: number }
  ): Promise<GameReleasesMonthResponseDto> {
    const creds = await this.resolveUserCredentials(userId);
    if (!creds) {
      throw new IgdbApiError('Интеграция IGDB не подключена', 403, 'AUTH_INVALID');
    }

    const year = Math.max(1980, Math.min(2035, Math.floor(params.year)));
    const month = Math.max(1, Math.min(12, Math.floor(params.month)));
    const mm = String(month).padStart(2, '0');
    const monthPrefix = `${year}-${mm}-`;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

    const [igdbItems, monthLibraryRows] = await Promise.all([
      listIgdbMonthlyReleases(creds, { year, month }),
      db
        .select()
        .from(gameLibraryEntries)
        .where(
          and(
            eq(gameLibraryEntries.userId, userId),
            ilike(gameLibraryEntries.firstReleaseDate, `${monthPrefix}%`)
          )
        ),
    ]);

    const igdbIds = Array.from(
      new Set([...igdbItems.map((i) => i.igdbId), ...monthLibraryRows.map((r) => r.igdbId)])
    );

    const [matchedLibraryRows, ratingsMap] = await Promise.all([
      igdbIds.length > 0
        ? db
            .select()
            .from(gameLibraryEntries)
            .where(
              and(
                eq(gameLibraryEntries.userId, userId),
                inArray(gameLibraryEntries.igdbId, igdbIds)
              )
            )
        : Promise.resolve([]),
      this.communityRatings(igdbIds),
    ]);

    const libByIgdbId = new Map<number, GameLibraryEntryDto>();
    for (const row of matchedLibraryRows) {
      libByIgdbId.set(row.igdbId, {
        ...mapLibraryRow(row),
        community: ratingsMap.get(row.igdbId) ?? null,
      });
    }

    const resultById = new Map<number, GameReleaseItemDto>();
    for (const item of igdbItems) {
      resultById.set(item.igdbId, {
        ...item,
        community: ratingsMap.get(item.igdbId) ?? null,
        libraryEntry: libByIgdbId.get(item.igdbId) ?? null,
      });
    }

    for (const row of monthLibraryRows) {
      if (resultById.has(row.igdbId) || !row.firstReleaseDate) continue;
      const day = Number(row.firstReleaseDate.slice(8, 10));
      if (!Number.isInteger(day) || day < 1 || day > daysInMonth) continue;
      const mappedLib = libByIgdbId.get(row.igdbId) ?? mapLibraryRow(row);
      resultById.set(row.igdbId, {
        igdbId: row.igdbId,
        slug: row.slug ?? null,
        title: row.title,
        summary: null,
        coverUrl: row.coverUrl ?? null,
        backdropUrl: row.backdropUrl ?? null,
        releaseYear: row.releaseYear ?? year,
        firstReleaseDate: row.firstReleaseDate,
        genres: Array.isArray(row.genres) ? row.genres : [],
        platforms: Array.isArray(row.platforms) ? row.platforms : [],
        igdbRating: row.igdbRating != null ? Number(row.igdbRating) : null,
        igdbRatingCount: null,
        community: ratingsMap.get(row.igdbId) ?? null,
        libraryEntry: mappedLib,
        releaseDate: row.firstReleaseDate,
        releaseDay: day,
        isPort: false,
        portPlatforms: [],
        studio: null,
        hypes: null,
        featured: false,
      });
    }

    const items = Array.from(resultById.values()).sort((a, b) => {
      if (a.releaseDay !== b.releaseDay) return a.releaseDay - b.releaseDay;
      const scoreA = (a.hypes ?? 0) * 3 + (a.igdbRatingCount ?? 0) * 2 + (a.igdbRating ?? 0);
      const scoreB = (b.hypes ?? 0) * 3 + (b.igdbRatingCount ?? 0) * 2 + (b.igdbRating ?? 0);
      return scoreB - scoreA;
    });

    const heroCandidate =
      items
        .filter((item) => Boolean(item.backdropUrl))
        .sort((a, b) => {
          const sa = (a.hypes ?? 0) * 3 + (a.igdbRatingCount ?? 0) * 2 + (a.igdbRating ?? 0);
          const sb = (b.hypes ?? 0) * 3 + (b.igdbRatingCount ?? 0) * 2 + (b.igdbRating ?? 0);
          return sb - sa;
        })[0] ?? items[0] ?? null;

    return {
      month: `${year}-${mm}`,
      year,
      monthNumber: month,
      items,
      heroGameId: heroCandidate?.igdbId ?? null,
    };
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
      community: (await this.communityRatings([igdbId])).get(igdbId) ?? null,
      libraryEntry: savedRows[0] ? mapLibraryRow(savedRows[0]) : null,
    };
  }

  // Только агрегат по игре. Данные владельцев остаются за пределами общего кеша.
  static async communityRatings(ids: number[]) {
    const table = gameLibraryEntries;
    const rows = ids.length ? await db.select({
      id: table.igdbId,
      average: sql<number>`round(avg(${table.personalRating}), 1)::float8`,
      count: sql<number>`count(*)::int`,
    }).from(table)
      .where(and(inArray(table.igdbId, ids), sql`${table.personalRating} between 1 and 10`))
      .groupBy(table.igdbId) : [];
    return new Map(rows.map(({ id, average, count }) => [id, { average, count }]));
  }

  static async getLibraryCounts(userId: number): Promise<Record<GameLibraryStatus | 'all' | 'favorites', number>> {
    await this.assertEnabledForUser(userId);

    const rows = await db
      .select({
        status: gameLibraryEntries.status,
        count: sql<number>`count(*)::int`,
        favorites: sql<number>`count(*) filter (where ${gameLibraryEntries.favorite})::int`,
      })
      .from(gameLibraryEntries)
      .where(eq(gameLibraryEntries.userId, userId))
      .groupBy(gameLibraryEntries.status);

    const counts: Record<GameLibraryStatus | 'all' | 'favorites', number> = {
      all: 0,
      favorites: 0,
      plan: 0,
      playing: 0,
      completed: 0,
      on_hold: 0,
      dropped: 0,
    };

    for (const row of rows) {
      const c = Number(row.count ?? 0);
      if (row.status in counts) {
        counts[row.status as GameLibraryStatus] = c;
      }
      counts.all += c;
      counts.favorites += Number(row.favorites);
    }

    return counts;
  }

  static async listLibrary(
    userId: number,
    filter?: {
      favorites?: boolean;
      status?: GameLibraryStatus | 'all';
      statuses?: GameLibraryStatus[];
      q?: string;
      platform?: string;
      platforms?: string[];
      genre?: string;
      genres?: string[];
      sort?: 'updated' | 'rating' | 'personal' | 'year';
      page?: number;
      pageSize?: number;
    }
  ): Promise<{
    items: GameLibraryEntryDto[];
    counts: Record<GameLibraryStatus | 'all' | 'favorites', number>;
    facets: { platforms: string[]; genres: string[] };
    page: number;
    pageSize: number;
    hasMore: boolean;
  }> {
    await this.assertEnabledForUser(userId);

    const page = Math.max(1, Math.min(1000000, Math.floor(filter?.page ?? 1)));
    const pageSize = Math.max(6, Math.min(200, Math.floor(filter?.pageSize ?? 24)));
    const offset = (page - 1) * pageSize;

    const conditions: SQL[] = [eq(gameLibraryEntries.userId, userId)];
    if (filter?.favorites) conditions.push(eq(gameLibraryEntries.favorite, true));

    const statusList = Array.from(
      new Set([
        ...(filter?.statuses ?? []),
        ...(filter?.status && filter.status !== 'all' ? [filter.status] : []),
      ])
    );
    if (statusList.length === 1) {
      conditions.push(eq(gameLibraryEntries.status, statusList[0]));
    } else if (statusList.length > 1) {
      conditions.push(inArray(gameLibraryEntries.status, statusList));
    }

    if (filter?.q && filter.q.trim()) {
      conditions.push(ilike(gameLibraryEntries.title, `%${filter.q.trim()}%`));
    }

    const platformList = Array.from(
      new Set([
        ...(filter?.platforms ?? []),
        ...(filter?.platform && filter.platform !== 'all' ? [filter.platform] : []),
      ])
    ).filter(Boolean);
    if (platformList.length === 1) {
      conditions.push(eq(gameLibraryEntries.platformName, platformList[0]));
    } else if (platformList.length > 1) {
      conditions.push(inArray(gameLibraryEntries.platformName, platformList));
    }

    const genreList = Array.from(
      new Set([
        ...(filter?.genres ?? []),
        ...(filter?.genre && filter.genre !== 'all' ? [filter.genre] : []),
      ])
    ).filter(Boolean);
    if (genreList.length === 1) {
      conditions.push(
        sql`${gameLibraryEntries.genres} @> ${JSON.stringify([genreList[0]])}::jsonb`
      );
    } else if (genreList.length > 1) {
      const genreOr = or(
        ...genreList.map(
          (g) => sql`${gameLibraryEntries.genres} @> ${JSON.stringify([g])}::jsonb`
        )
      );
      if (genreOr) conditions.push(genreOr);
    }

    const orderByClause =
      filter?.sort === 'rating'
        ? [sql`${gameLibraryEntries.igdbRating} DESC NULLS LAST`, desc(gameLibraryEntries.updatedAt)]
        : filter?.sort === 'personal'
          ? [sql`${gameLibraryEntries.personalRating} DESC NULLS LAST`, desc(gameLibraryEntries.updatedAt)]
          : filter?.sort === 'year'
            ? [sql`${gameLibraryEntries.releaseYear} DESC NULLS LAST`, desc(gameLibraryEntries.updatedAt)]
            : [desc(gameLibraryEntries.updatedAt)];

    const [rows, counts, platformFacetRows, genreFacetRows] = await Promise.all([
      db
        .select()
        .from(gameLibraryEntries)
        .where(and(...conditions))
        .orderBy(...orderByClause, desc(gameLibraryEntries.id))
        .limit(pageSize + 1)
        .offset(offset),
      this.getLibraryCounts(userId),
      db.execute(
        sql`SELECT DISTINCT platform_name AS name FROM game_library_entries WHERE user_id = ${userId} AND platform_name IS NOT NULL ORDER BY name ASC`
      ),
      db.execute(
        sql`SELECT DISTINCT g AS name FROM game_library_entries, jsonb_array_elements_text(genres) AS g WHERE user_id = ${userId} ORDER BY name ASC`
      ),
    ]);

    const hasMore = page < 1000000 && rows.length > pageSize;
    const slicedRows = hasMore ? rows.slice(0, pageSize) : rows;

    const extractNames = (res: unknown): string[] => {
      const list = Array.isArray(res) ? res : ((res as { rows?: unknown[] })?.rows ?? []);
      return list
        .map((r) => (r && typeof r === 'object' ? String((r as { name?: unknown }).name ?? '') : ''))
        .filter(Boolean);
    };

    const ratings = await this.communityRatings(slicedRows.map((row) => row.igdbId));
    return {
      items: slicedRows.map((row) => ({ ...mapLibraryRow(row), community: ratings.get(row.igdbId) ?? null })),
      counts,
      facets: {
        platforms: extractNames(platformFacetRows),
        genres: extractNames(genreFacetRows),
      },
      page,
      pageSize,
      hasMore,
    };
  }

  static async upsertLibraryEntry(
    userId: number,
    igdbId: number,
    input: {
      status: GameLibraryStatus;
      platformId?: number | null;
      platformName?: string | null;
      favorite?: boolean;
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
    await this.assertEnabledForUser(userId);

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

    const insertTitle = input.meta?.title?.trim() || `Game #${igdbId}`;
    const conflictSet: Record<string, unknown> = {
      status: input.status,
      updatedAt: now,
    };

    if (input.favorite !== undefined) conflictSet.favorite = input.favorite;
    if (input.platformId !== undefined) conflictSet.platformId = input.platformId;
    if (input.platformName !== undefined) conflictSet.platformName = input.platformName;
    if (input.personalRating !== undefined) conflictSet.personalRating = cleanRating;
    if (input.hoursPlayed !== undefined) conflictSet.hoursPlayed = cleanHours;
    if (input.notes !== undefined) conflictSet.notes = cleanNotes;

    if (input.meta?.title?.trim()) conflictSet.title = input.meta.title.trim();
    if (input.meta?.slug !== undefined) conflictSet.slug = input.meta.slug;
    if (input.meta?.coverUrl !== undefined) conflictSet.coverUrl = input.meta.coverUrl;
    if (input.meta?.backdropUrl !== undefined) conflictSet.backdropUrl = input.meta.backdropUrl;
    if (input.meta?.releaseYear !== undefined) conflictSet.releaseYear = input.meta.releaseYear;
    if (input.meta?.firstReleaseDate !== undefined) {
      conflictSet.firstReleaseDate = input.meta.firstReleaseDate;
    }
    if (input.meta?.genres !== undefined) conflictSet.genres = input.meta.genres;
    if (input.meta?.platforms !== undefined) conflictSet.platforms = input.meta.platforms;
    if (input.meta?.igdbRating !== undefined) conflictSet.igdbRating = input.meta.igdbRating;

    // Атомарный INSERT ... ON CONFLICT DO UPDATE (исключает race condition 23505 при параллельных запросах)
    const [saved] = await db
      .insert(gameLibraryEntries)
      .values({
        userId,
        igdbId,
        slug: input.meta?.slug ?? null,
        title: insertTitle,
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
        favorite: input.favorite ?? false,
        personalRating: cleanRating,
        hoursPlayed: cleanHours,
        notes: cleanNotes,
        addedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [gameLibraryEntries.userId, gameLibraryEntries.igdbId],
        set: conflictSet as Partial<typeof gameLibraryEntries.$inferInsert>,
      })
      .returning();

    return { ...mapLibraryRow(saved), community: (await this.communityRatings([igdbId])).get(igdbId) ?? null };
  }

  static async deleteLibraryEntry(userId: number, igdbId: number): Promise<boolean> {
    await this.assertEnabledForUser(userId);

    const deleted = await db
      .delete(gameLibraryEntries)
      .where(and(eq(gameLibraryEntries.userId, userId), eq(gameLibraryEntries.igdbId, igdbId)))
      .returning({ id: gameLibraryEntries.id });
    return deleted.length > 0;
  }

  /**
   * Выборка игр пользователя для страницы «Моя неделя»:
   * - все игры в статусе playing (для блока «Продолжить» и релизов недели)
   * - игры в статусах plan / on_hold с известной датой релиза (для календаря недели)
   */
  static async listWeekEntries(userId: number): Promise<GameLibraryEntryDto[]> {
    await this.assertEnabledForUser(userId);

    const rows = await db
      .select()
      .from(gameLibraryEntries)
      .where(
        and(
          eq(gameLibraryEntries.userId, userId),
          or(
            eq(gameLibraryEntries.status, 'playing'),
            and(
              inArray(gameLibraryEntries.status, ['plan', 'on_hold']),
              isNotNull(gameLibraryEntries.firstReleaseDate),
            ),
          ),
        ),
      )
      .orderBy(desc(gameLibraryEntries.updatedAt))
      .limit(150);

    return rows.map(mapLibraryRow);
  }

  /**
   * Сводная статистика игровой библиотеки для страницы профиля.
   * Возвращает null, если модуль игр или интеграция IGDB выключены для пользователя.
   */
  static async getProfileGameStats(userId: number): Promise<{
    total: number;
    completed: number;
    playing: number;
    plan: number;
    onHold: number;
    dropped: number;
    favorites: number;
    totalHoursPlayed: number;
    meanScore: number | null;
  } | null> {
    const enabled = await this.isEnabledForUser(userId);
    if (!enabled) return null;

    const [row] = await db
      .select({
        total: sql<number>`count(*)::int`,
        completed: sql<number>`count(*) filter (where ${gameLibraryEntries.status} = 'completed')::int`,
        playing: sql<number>`count(*) filter (where ${gameLibraryEntries.status} = 'playing')::int`,
        plan: sql<number>`count(*) filter (where ${gameLibraryEntries.status} = 'plan')::int`,
        onHold: sql<number>`count(*) filter (where ${gameLibraryEntries.status} = 'on_hold')::int`,
        dropped: sql<number>`count(*) filter (where ${gameLibraryEntries.status} = 'dropped')::int`,
        favorites: sql<number>`count(*) filter (where ${gameLibraryEntries.favorite} = true)::int`,
        totalHoursPlayed: sql<number>`coalesce(sum(${gameLibraryEntries.hoursPlayed}), 0)::float`,
        meanScore: sql<number | null>`avg(${gameLibraryEntries.personalRating})::float`,
      })
      .from(gameLibraryEntries)
      .where(eq(gameLibraryEntries.userId, userId));

    const totalHoursRaw = Number(row?.totalHoursPlayed ?? 0);
    const meanScoreRaw = row?.meanScore != null ? Number(row.meanScore) : null;

    return {
      total: Number(row?.total ?? 0),
      completed: Number(row?.completed ?? 0),
      playing: Number(row?.playing ?? 0),
      plan: Number(row?.plan ?? 0),
      onHold: Number(row?.onHold ?? 0),
      dropped: Number(row?.dropped ?? 0),
      favorites: Number(row?.favorites ?? 0),
      totalHoursPlayed: Math.round(totalHoursRaw * 10) / 10,
      meanScore: meanScoreRaw != null ? Math.round(meanScoreRaw * 10) / 10 : null,
    };
  }
}
