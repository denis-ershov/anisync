import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import {
  animeCatalog,
  animeServiceIds,
  db,
  notifications,
  userEntryChanges,
  userLibraryEntries,
  userLists,
  watchHistory,
  type AnimeCatalog,
  type UserLibraryEntry,
} from '@/lib/db';
import type { IntegrationServiceName, ProviderAnimeDetails, ProviderLibraryEntry, ProviderUpdatePayload } from '@/lib/integrations/provider-types';
import { collectProviderServiceLinks } from '@/lib/integrations/provider-links';
import { applyLibraryFilters } from '@/lib/services/library-filters';
import {
  collectTitleKeys,
  extractYear,
  matchCatalogByTitle,
} from '@/lib/services/catalog-match';
import { resolveNextEpisodeDate } from '@/lib/services/catalog-next-episode';
import { sanitizeNextEpisodeDate } from '@/lib/integrations/library-schedule-import';
import type { LibraryEntryView, LibraryFilters } from '@/lib/services/library-types';
import { removeHtmlTags } from '@/lib/utils/text';

async function getLatestChangeStatusMap(entryIds: number[]) {
  if (!entryIds.length) {
    return new Map<number, 'pending' | 'processing' | 'synced' | 'failed' | 'local_only'>();
  }

  const changes = await db
    .select({
      libraryEntryId: userEntryChanges.libraryEntryId,
      status: userEntryChanges.status,
    })
    .from(userEntryChanges)
    .where(inArray(userEntryChanges.libraryEntryId, entryIds))
    .orderBy(desc(userEntryChanges.createdAt));

  const latestStatusMap = new Map<number, 'pending' | 'processing' | 'synced' | 'failed' | 'local_only'>();
  for (const change of changes) {
    if (!latestStatusMap.has(change.libraryEntryId)) {
      latestStatusMap.set(change.libraryEntryId, change.status);
    }
  }

  return latestStatusMap;
}

function isBlank(value: unknown): boolean {
  if (value === null || value === undefined) {
    return true;
  }
  if (typeof value === 'string') {
    return value.trim().length === 0;
  }
  if (Array.isArray(value)) {
    return value.length === 0;
  }
  return false;
}

export type CatalogMetadataMode = 'replace' | 'fill-gaps' | 'fill-gaps-next-date' | 'link-only';

function toCatalogPayload(
  details: ProviderAnimeDetails,
  existing?: AnimeCatalog | null,
  mode: Exclude<CatalogMetadataMode, 'link-only'> = 'replace'
) {
  if ((mode === 'fill-gaps' || mode === 'fill-gaps-next-date') && existing) {
    const resolvedStatus = !isBlank(existing.status) ? existing.status : details.status ?? null;
    return {
      malId: existing.malId ?? details.malId ?? null,
      titleDefault: existing.titleDefault || details.titleDefault || String(details.externalAnimeId),
      titleEnglish: !isBlank(existing.titleEnglish) ? existing.titleEnglish : details.titleEnglish ?? null,
      titleJapanese: !isBlank(existing.titleJapanese) ? existing.titleJapanese : details.titleJapanese ?? null,
      titleRussian: !isBlank(existing.titleRussian) ? existing.titleRussian : details.titleRussian ?? null,
      licenseNameRu: !isBlank(existing.licenseNameRu) ? existing.licenseNameRu : details.licenseNameRu ?? null,
      synonyms: existing.synonyms?.length ? existing.synonyms : details.synonyms || [],
      kind: !isBlank(existing.kind) ? existing.kind : details.kind ?? null,
      rating: !isBlank(existing.rating) ? existing.rating : details.rating ?? null,
      score: existing.score ?? details.score ?? null,
      status: resolvedStatus,
      episodes: existing.episodes ?? details.episodes ?? null,
      episodesAired: existing.episodesAired ?? details.episodesAired ?? null,
      duration: existing.duration ?? details.duration ?? null,
      airedOn: !isBlank(existing.airedOn) ? existing.airedOn : details.airedOn ?? null,
      releasedOn: !isBlank(existing.releasedOn) ? existing.releasedOn : details.releasedOn ?? null,
      season: !isBlank(existing.season) ? existing.season : details.season ?? null,
      url: !isBlank(existing.url) ? existing.url : details.url ?? null,
      coverImage: !isBlank(existing.coverImage) ? existing.coverImage : details.coverImage ?? null,
      nextEpisodeDate: resolveNextEpisodeDate(existing.nextEpisodeDate, details.nextEpisodeDate, mode, resolvedStatus),
      isCensored: existing.isCensored || Boolean(details.isCensored),
      genres: existing.genres?.length ? existing.genres : details.genres || [],
      studios: existing.studios?.length ? existing.studios : details.studios || [],
      description: !isBlank(existing.description) ? existing.description : details.description ?? null,
      descriptionHtml: !isBlank(existing.descriptionHtml) ? existing.descriptionHtml : details.descriptionHtml ?? null,
      updatedAt: new Date(),
    };
  }

  const resolvedStatus = details.status ?? existing?.status ?? null;
  return {
    malId: details.malId ?? existing?.malId ?? null,
    titleDefault: details.titleDefault || existing?.titleDefault || String(details.externalAnimeId),
    titleEnglish: details.titleEnglish ?? existing?.titleEnglish ?? null,
    titleJapanese: details.titleJapanese ?? existing?.titleJapanese ?? null,
    titleRussian: details.titleRussian ?? existing?.titleRussian ?? null,
    licenseNameRu: details.licenseNameRu ?? existing?.licenseNameRu ?? null,
    synonyms: details.synonyms?.length ? details.synonyms : existing?.synonyms || [],
    kind: details.kind ?? existing?.kind ?? null,
    rating: details.rating ?? existing?.rating ?? null,
    score: details.score ?? existing?.score ?? null,
    status: resolvedStatus,
    episodes: details.episodes ?? existing?.episodes ?? null,
    episodesAired: details.episodesAired ?? existing?.episodesAired ?? null,
    duration: details.duration ?? existing?.duration ?? null,
    airedOn: details.airedOn ?? existing?.airedOn ?? null,
    releasedOn: details.releasedOn ?? existing?.releasedOn ?? null,
    season: details.season ?? existing?.season ?? null,
    url: details.url ?? existing?.url ?? null,
    coverImage: details.coverImage ?? existing?.coverImage ?? null,
    nextEpisodeDate: resolveNextEpisodeDate(existing?.nextEpisodeDate, details.nextEpisodeDate, mode, resolvedStatus),
    isCensored: details.isCensored !== undefined ? Boolean(details.isCensored) : Boolean(existing?.isCensored),
    genres: details.genres?.length ? details.genres : existing?.genres || [],
    studios: details.studios?.length ? details.studios : existing?.studios || [],
    description: details.description ?? existing?.description ?? null,
    descriptionHtml: details.descriptionHtml ?? existing?.descriptionHtml ?? null,
    updatedAt: new Date(),
  };
}

async function findCatalogByServiceId(serviceName: IntegrationServiceName, externalAnimeId: string) {
  const [record] = await db
    .select({
      anime: animeCatalog,
    })
    .from(animeServiceIds)
    .innerJoin(animeCatalog, eq(animeServiceIds.animeId, animeCatalog.id))
    .where(and(eq(animeServiceIds.serviceName, serviceName), eq(animeServiceIds.externalAnimeId, externalAnimeId)));

  return record?.anime || null;
}

async function findCatalogByTitleFallback(details: ProviderAnimeDetails): Promise<AnimeCatalog | null> {
  const keys = collectTitleKeys(details);
  if (!keys.size) {
    return null;
  }

  const year = extractYear(details);
  const primaryKey = [...keys][0];
  const likePattern = `%${primaryKey.split(' ').slice(0, 4).join('%')}%`;

  let candidates: AnimeCatalog[] = [];

  if (year) {
    candidates = await db
      .select()
      .from(animeCatalog)
      .where(
        or(
          ilike(animeCatalog.airedOn, `${year}%`),
          ilike(animeCatalog.releasedOn, `${year}%`),
          ilike(animeCatalog.season, `%${year}%`),
          ilike(animeCatalog.titleDefault, likePattern)
        )!
      )
      .limit(400);
  } else {
    candidates = await db
      .select()
      .from(animeCatalog)
      .where(
        or(
          ilike(animeCatalog.titleDefault, likePattern),
          ilike(animeCatalog.titleEnglish, likePattern),
          ilike(animeCatalog.titleJapanese, likePattern),
          ilike(animeCatalog.titleRussian, likePattern)
        )!
      )
      .limit(200);
  }

  return matchCatalogByTitle(details, candidates);
}

async function ensureServiceId(animeId: number, serviceName: IntegrationServiceName, externalAnimeId: string) {
  const [existing] = await db
    .select()
    .from(animeServiceIds)
    .where(and(eq(animeServiceIds.serviceName, serviceName), eq(animeServiceIds.externalAnimeId, externalAnimeId)));

  if (existing) {
    if (existing.animeId !== animeId) {
      return existing;
    }
    return existing;
  }

  const [created] = await db
    .insert(animeServiceIds)
    .values({
      animeId,
      serviceName,
      externalAnimeId,
    })
    .onConflictDoNothing()
    .returning();

  if (created) {
    return created;
  }

  const [again] = await db
    .select()
    .from(animeServiceIds)
    .where(and(eq(animeServiceIds.serviceName, serviceName), eq(animeServiceIds.externalAnimeId, externalAnimeId)));

  return again || null;
}

export class LibraryService {
  static async upsertCatalogEntry(
    serviceName: IntegrationServiceName,
    details: ProviderAnimeDetails,
    options?: { onExisting?: CatalogMetadataMode }
  ): Promise<AnimeCatalog> {
    const onExisting: CatalogMetadataMode = options?.onExisting ?? 'replace';
    let catalogEntry: AnimeCatalog | null = null;

    if (details.malId) {
      const [byMalId] = await db.select().from(animeCatalog).where(eq(animeCatalog.malId, details.malId)).limit(1);
      catalogEntry = byMalId || null;
    }

    if (!catalogEntry) {
      catalogEntry = await findCatalogByServiceId(serviceName, details.externalAnimeId);
    }

    if (!catalogEntry && !details.malId) {
      catalogEntry = await findCatalogByTitleFallback(details);
    }

    if (catalogEntry) {
      if (onExisting === 'link-only') {
        const nextMalId = catalogEntry.malId ?? details.malId ?? null;
        const [updated] = await db
          .update(animeCatalog)
          .set({
            malId: nextMalId,
            updatedAt: new Date(),
          })
          .where(eq(animeCatalog.id, catalogEntry.id))
          .returning();
        await ensureServiceId(updated.id, serviceName, details.externalAnimeId);
        return updated;
      }

      const [updated] = await db
        .update(animeCatalog)
        .set(toCatalogPayload(details, catalogEntry, onExisting))
        .where(eq(animeCatalog.id, catalogEntry.id))
        .returning();
      await ensureServiceId(updated.id, serviceName, details.externalAnimeId);
      return updated;
    }

    const [created] = await db
      .insert(animeCatalog)
      .values({
        ...toCatalogPayload(details, null, 'replace'),
        createdAt: new Date(),
      })
      .returning();

    await ensureServiceId(created.id, serviceName, details.externalAnimeId);
    return created;
  }

  /**
   * Привязка ID провайдера к каталогу.
   * Для уже существующих строк — по умолчанию только ID (+ пустые поля), без перезаписи обложки/описания primary.
   */
  static async linkProviderCatalogEntries(
    serviceName: IntegrationServiceName,
    entries: ProviderLibraryEntry[],
    options?: { onExisting?: CatalogMetadataMode }
  ): Promise<Array<{ animeId: number; entry: ProviderLibraryEntry; created: boolean }>> {
    const onExisting: CatalogMetadataMode = options?.onExisting ?? 'fill-gaps';
    const linked: Array<{ animeId: number; entry: ProviderLibraryEntry; created: boolean }> = [];

    for (const entry of entries) {
      let existed = false;
      if (entry.malId) {
        const [byMal] = await db.select({ id: animeCatalog.id }).from(animeCatalog).where(eq(animeCatalog.malId, entry.malId)).limit(1);
        existed = Boolean(byMal);
      }
      if (!existed) {
        const byService = await findCatalogByServiceId(serviceName, entry.externalAnimeId);
        existed = Boolean(byService);
      }

      const catalog = await this.upsertCatalogEntry(serviceName, entry, {
        onExisting: existed ? onExisting : 'replace',
      });
      linked.push({ animeId: catalog.id, entry, created: !existed });
    }
    return linked;
  }

  static async ensureServiceIdForAnime(
    animeId: number,
    serviceName: IntegrationServiceName,
    externalAnimeId: string
  ) {
    return ensureServiceId(animeId, serviceName, externalAnimeId);
  }

  static async getMaxLibrarySyncedAt(userId: number): Promise<Date | null> {
    const [row] = await db
      .select({
        maxSyncedAt: sql<Date | null>`max(${userLibraryEntries.lastSyncedAt})`,
      })
      .from(userLibraryEntries)
      .where(eq(userLibraryEntries.userId, userId));

    const value = row?.maxSyncedAt;
    if (!value) {
      return null;
    }
    return value instanceof Date ? value : new Date(value);
  }

  static async getAnimeIdsForUserLibrary(userId: number): Promise<number[]> {
    const rows = await db
      .select({ animeId: userLibraryEntries.animeId })
      .from(userLibraryEntries)
      .where(eq(userLibraryEntries.userId, userId));
    return rows.map((row) => row.animeId);
  }

  static async listServiceIdsForAnime(animeIds: number[]) {
    if (!animeIds.length) {
      return [];
    }
    return db.select().from(animeServiceIds).where(inArray(animeServiceIds.animeId, animeIds));
  }

  private static async attachServiceLinks<
    T extends {
      animeId: number;
      malId: number | null;
      url?: string | null;
      sourceService: IntegrationServiceName;
    },
  >(entries: T[]): Promise<Array<T & { serviceLinks: ReturnType<typeof collectProviderServiceLinks> }>> {
    if (!entries.length) {
      return [];
    }

    const animeIds = Array.from(new Set(entries.map((entry) => entry.animeId)));
    const rows = await this.listServiceIdsForAnime(animeIds);
    const byAnimeId = new Map<number, Array<{ serviceName: string; externalAnimeId: string }>>();

    for (const row of rows) {
      const list = byAnimeId.get(row.animeId) || [];
      list.push({ serviceName: row.serviceName, externalAnimeId: row.externalAnimeId });
      byAnimeId.set(row.animeId, list);
    }

    return entries.map((entry) => ({
      ...entry,
      serviceLinks: collectProviderServiceLinks({
        serviceIds: byAnimeId.get(entry.animeId) || [],
        malId: entry.malId,
        catalogUrl: entry.url,
        sourceService: entry.sourceService,
      }),
    }));
  }

  static async upsertLibraryEntry(
    userId: number,
    serviceName: IntegrationServiceName,
    entry: ProviderLibraryEntry,
    options?: {
      onExistingCatalog?: CatalogMetadataMode;
      /** replace — перезаписать локальную запись; keep — не трогать статус/серии (только gap-insert). */
      onExistingLibrary?: 'replace' | 'keep';
      /** Не затирать локальные правки с outOfSync (default true). */
      preserveOutOfSync?: boolean;
    }
  ) {
    const catalogEntry = await this.upsertCatalogEntry(serviceName, entry, {
      onExisting: options?.onExistingCatalog ?? 'replace',
    });
    const [existing] = await db
      .select()
      .from(userLibraryEntries)
      .where(and(eq(userLibraryEntries.userId, userId), eq(userLibraryEntries.animeId, catalogEntry.id)))
      .limit(1);

    if (existing && options?.onExistingLibrary === 'keep') {
      return existing;
    }
    if (existing && options?.preserveOutOfSync !== false && existing.outOfSync) {
      return existing;
    }

    const payload = {
      sourceService: serviceName,
      sourceEntryId: entry.externalEntryId,
      watchStatus: entry.watchStatus,
      watchedEpisodes: entry.watchedEpisodes,
      totalEpisodesSnapshot: entry.episodes ?? null,
      personalRating: entry.personalRating ?? null,
      notes: entry.notes ?? null,
      notesSyncStatus: entry.notes ? 'synced' : 'local_only',
      outOfSync: false,
      isFavorite: Boolean(entry.isFavorite),
      isNotInterested: Boolean(entry.isNotInterested),
      lastProviderUpdateAt: entry.lastProviderUpdateAt ? new Date(entry.lastProviderUpdateAt) : null,
      lastSyncedAt: new Date(),
      updatedAt: new Date(),
    } as const;

    if (existing) {
      const [updated] = await db
        .update(userLibraryEntries)
        .set(payload)
        .where(eq(userLibraryEntries.id, existing.id))
        .returning();
      return updated;
    }

    const [created] = await db
      .insert(userLibraryEntries)
      .values({
        userId,
        animeId: catalogEntry.id,
        ...payload,
        createdAt: new Date(),
      })
      .returning();

    return created;
  }

  static async getEntryByAnimeId(userId: number, animeId: number) {
    const [entry] = await db
      .select()
      .from(userLibraryEntries)
      .where(and(eq(userLibraryEntries.userId, userId), eq(userLibraryEntries.animeId, animeId)))
      .limit(1);
    return entry || null;
  }

  static async getEntryBySourceEntryId(
    userId: number,
    sourceService: IntegrationServiceName,
    sourceEntryId: string
  ) {
    const [entry] = await db
      .select()
      .from(userLibraryEntries)
      .where(
        and(
          eq(userLibraryEntries.userId, userId),
          eq(userLibraryEntries.sourceService, sourceService),
          eq(userLibraryEntries.sourceEntryId, sourceEntryId)
        )
      )
      .limit(1);
    return entry || null;
  }

  static async rebindEntrySource(
    entryId: number,
    sourceService: IntegrationServiceName,
    sourceEntryId: string | null
  ) {
    const [updated] = await db
      .update(userLibraryEntries)
      .set({
        sourceService,
        sourceEntryId,
        updatedAt: new Date(),
      })
      .where(eq(userLibraryEntries.id, entryId))
      .returning();
    return updated || null;
  }

  static async listOutOfSyncEntries(userId: number) {
    return db
      .select()
      .from(userLibraryEntries)
      .where(and(eq(userLibraryEntries.userId, userId), eq(userLibraryEntries.outOfSync, true)));
  }

  /**
   * Локальные правки, которые нужно пушить на сервисы.
   * Только явные изменения пользователя (manual_update / retry_sync), не импорт с secondary.
   */
  static async listIntentionalPendingSyncEntries(userId: number) {
    const outOfSync = await this.listOutOfSyncEntries(userId);
    if (!outOfSync.length) {
      return [];
    }

    const entryIds = outOfSync.map((row) => row.id);
    const changes = await db
      .select({
        libraryEntryId: userEntryChanges.libraryEntryId,
        changeType: userEntryChanges.changeType,
        status: userEntryChanges.status,
      })
      .from(userEntryChanges)
      .where(inArray(userEntryChanges.libraryEntryId, entryIds))
      .orderBy(desc(userEntryChanges.createdAt));

    const latestByEntry = new Map<number, { changeType: string; status: string }>();
    for (const change of changes) {
      if (!latestByEntry.has(change.libraryEntryId)) {
        latestByEntry.set(change.libraryEntryId, {
          changeType: change.changeType,
          status: change.status,
        });
      }
    }

    const intentionalTypes = new Set(['manual_update', 'retry_sync']);
    return outOfSync.filter((entry) => {
      const latest = latestByEntry.get(entry.id);
      if (!latest) {
        return false;
      }
      if (!intentionalTypes.has(latest.changeType)) {
        return false;
      }
      return latest.status === 'pending' || latest.status === 'processing' || latest.status === 'failed';
    });
  }

  static async upsertLibraryEntries(
    userId: number,
    serviceName: IntegrationServiceName,
    entries: ProviderLibraryEntry[],
    options?: {
      batchSize?: number;
      /** replace — перезаписать; keep — только insert новых (метаданные каталога всё равно обновляются). */
      onExistingLibrary?: 'replace' | 'keep';
      /** Не затирать локальные правки с outOfSync (default true). */
      preserveOutOfSync?: boolean;
    }
  ) {
    if (!entries.length) {
      return [];
    }

    const batchSize = options?.batchSize ?? 10;
    const onExistingLibrary = options?.onExistingLibrary ?? 'replace';
    const preserveOutOfSync = options?.preserveOutOfSync !== false;

    const externalAnimeIds = Array.from(new Set(entries.map((entry) => entry.externalAnimeId)));
    const malIds = Array.from(
      new Set(
        entries
          .map((entry) => entry.malId)
          .filter((malId): malId is number => typeof malId === 'number')
      )
    );
    const serviceRecords = await db
      .select({
        externalAnimeId: animeServiceIds.externalAnimeId,
        anime: animeCatalog,
      })
      .from(animeServiceIds)
      .innerJoin(animeCatalog, eq(animeServiceIds.animeId, animeCatalog.id))
      .where(and(eq(animeServiceIds.serviceName, serviceName), inArray(animeServiceIds.externalAnimeId, externalAnimeIds)));
    const catalogByExternalId = new Map(serviceRecords.map((record) => [record.externalAnimeId, record.anime]));
    const catalogByMalId = new Map<number, AnimeCatalog>();
    const catalogByTitleKey = new Map<string, AnimeCatalog[]>();

    const indexTitles = (catalogEntry: AnimeCatalog) => {
      for (const key of collectTitleKeys(catalogEntry)) {
        const list = catalogByTitleKey.get(key) || [];
        if (!list.some((item) => item.id === catalogEntry.id)) {
          list.push(catalogEntry);
          catalogByTitleKey.set(key, list);
        }
      }
    };

    if (malIds.length) {
      const catalogRecords = await db.select().from(animeCatalog).where(inArray(animeCatalog.malId, malIds));
      for (const catalogEntry of catalogRecords) {
        if (catalogEntry.malId) {
          catalogByMalId.set(catalogEntry.malId, catalogEntry);
        }
        indexTitles(catalogEntry);
      }
    }

    for (const catalogEntry of catalogByExternalId.values()) {
      indexTitles(catalogEntry);
    }

    const results: UserLibraryEntry[] = [];
    const shouldUpdateCatalog = (entry: ProviderLibraryEntry, matchedByExternalId: boolean) =>
      !matchedByExternalId || entry.watchStatus === 'watching' || entry.watchStatus === 'planned' || entry.watchStatus === 'rewatching';

    for (let index = 0; index < entries.length; index += batchSize) {
      const batch = entries.slice(index, index + batchSize);
      const libraryValues = [] as Array<{
        userId: number;
        animeId: number;
        sourceService: IntegrationServiceName;
        sourceEntryId: string;
        watchStatus: ProviderLibraryEntry['watchStatus'];
        watchedEpisodes: number;
        totalEpisodesSnapshot: number | null;
        personalRating: number | null;
        notes: string | null;
        notesSyncStatus: 'synced' | 'local_only';
        outOfSync: boolean;
        isFavorite: boolean;
        isNotInterested: boolean;
        lastProviderUpdateAt: Date | null;
        lastSyncedAt: Date;
        updatedAt: Date;
        createdAt: Date;
      }>;

      for (const entry of batch) {
        const matchedByExternalId = catalogByExternalId.has(entry.externalAnimeId);
        let catalogEntry =
          catalogByExternalId.get(entry.externalAnimeId) || (entry.malId ? catalogByMalId.get(entry.malId) : null) || null;

        if (!catalogEntry && !entry.malId) {
          const titleKeys = collectTitleKeys(entry);
          const candidateMap = new Map<number, AnimeCatalog>();
          for (const key of titleKeys) {
            for (const candidate of catalogByTitleKey.get(key) || []) {
              candidateMap.set(candidate.id, candidate);
            }
          }
          catalogEntry = matchCatalogByTitle(entry, [...candidateMap.values()]);
          if (!catalogEntry) {
            catalogEntry = await findCatalogByTitleFallback(entry);
          }
        }

        if (catalogEntry) {
          if (shouldUpdateCatalog(entry, matchedByExternalId)) {
            const [updatedCatalog] = await db
              .update(animeCatalog)
              .set(toCatalogPayload(entry, catalogEntry))
              .where(eq(animeCatalog.id, catalogEntry.id))
              .returning();
            catalogEntry = updatedCatalog || catalogEntry;
          }
          await db
            .insert(animeServiceIds)
            .values({
              animeId: catalogEntry.id,
              serviceName,
              externalAnimeId: entry.externalAnimeId,
            })
            .onConflictDoNothing();
        } else {
          const [createdCatalogEntry] = await db
            .insert(animeCatalog)
            .values({
              ...toCatalogPayload(entry),
              createdAt: new Date(),
            })
            .returning();
          await db
            .insert(animeServiceIds)
            .values({
              animeId: createdCatalogEntry.id,
              serviceName,
              externalAnimeId: entry.externalAnimeId,
            })
            .onConflictDoNothing();
          catalogEntry = createdCatalogEntry;
        }

        catalogByExternalId.set(entry.externalAnimeId, catalogEntry);
        if (entry.malId || catalogEntry.malId) {
          catalogByMalId.set(entry.malId || catalogEntry.malId!, catalogEntry);
        }
        indexTitles(catalogEntry);

        const [existing] = await db
          .select()
          .from(userLibraryEntries)
          .where(and(eq(userLibraryEntries.userId, userId), eq(userLibraryEntries.animeId, catalogEntry.id)))
          .limit(1);

        if (existing) {
          const shouldKeep =
            onExistingLibrary === 'keep' || (preserveOutOfSync && existing.outOfSync);
          if (shouldKeep) {
            results.push(existing);
            continue;
          }
        }

        libraryValues.push({
          userId,
          animeId: catalogEntry.id,
          sourceService: serviceName,
          sourceEntryId: entry.externalEntryId,
          watchStatus: entry.watchStatus,
          watchedEpisodes: entry.watchedEpisodes,
          totalEpisodesSnapshot: entry.episodes ?? null,
          personalRating: entry.personalRating ?? null,
          notes: entry.notes ?? null,
          notesSyncStatus: entry.notes ? 'synced' : 'local_only',
          outOfSync: false,
          isFavorite: Boolean(entry.isFavorite),
          isNotInterested: Boolean(entry.isNotInterested),
          lastProviderUpdateAt: entry.lastProviderUpdateAt ? new Date(entry.lastProviderUpdateAt) : null,
          lastSyncedAt: new Date(),
          updatedAt: new Date(),
          createdAt: new Date(),
        });
      }

      if (!libraryValues.length) {
        continue;
      }

      const upserted = await db
        .insert(userLibraryEntries)
        .values(libraryValues)
        .onConflictDoUpdate({
          target: [userLibraryEntries.userId, userLibraryEntries.animeId],
          set: {
            sourceService: sql`excluded.source_service`,
            sourceEntryId: sql`excluded.source_entry_id`,
            watchStatus: sql`excluded.watch_status`,
            watchedEpisodes: sql`excluded.watched_episodes`,
            totalEpisodesSnapshot: sql`excluded.total_episodes_snapshot`,
            personalRating: sql`excluded.personal_rating`,
            notes: sql`excluded.notes`,
            notesSyncStatus: sql`excluded.notes_sync_status`,
            outOfSync: sql`excluded.out_of_sync`,
            isFavorite: sql`excluded.is_favorite`,
            isNotInterested: sql`excluded.is_not_interested`,
            lastProviderUpdateAt: sql`excluded.last_provider_update_at`,
            lastSyncedAt: sql`excluded.last_synced_at`,
            updatedAt: sql`excluded.updated_at`,
          },
        })
        .returning();
      results.push(...upserted);
    }

    return results;
  }

  /**
   * Soft prune: больше не удаляем watching/planned вне keep-set.
   * Настоящие удаления — UI DELETE или membership cascade.
   */
  static async pruneLibraryToScheduleSlice(_userId: number, _keepAnimeIds: number[]) {
    return;
  }

  static async mapLibraryEntry(entry: UserLibraryEntry): Promise<LibraryEntryView | null> {
    const [record] = await db
      .select({
        entry: userLibraryEntries,
        anime: animeCatalog,
        serviceId: animeServiceIds,
      })
      .from(userLibraryEntries)
      .innerJoin(animeCatalog, eq(userLibraryEntries.animeId, animeCatalog.id))
      .leftJoin(
        animeServiceIds,
        and(eq(animeServiceIds.animeId, animeCatalog.id), eq(animeServiceIds.serviceName, entry.sourceService))
      )
      .where(eq(userLibraryEntries.id, entry.id))
      .limit(1);

    if (!record) {
      return null;
    }

    const latestChangeStatusMap = await getLatestChangeStatusMap([record.entry.id]);

    const [mapped] = await this.attachServiceLinks([
      {
        id: record.entry.id,
        animeId: record.anime.id,
        sourceService: record.entry.sourceService as IntegrationServiceName,
        sourceEntryId: record.entry.sourceEntryId,
        externalAnimeId: record.serviceId?.externalAnimeId || null,
        malId: record.anime.malId ?? null,
        title: record.anime.titleRussian || record.anime.titleDefault,
        title_en: record.anime.titleEnglish,
        title_jp: record.anime.titleJapanese,
        license_name_ru: record.anime.licenseNameRu,
        synonyms: record.anime.synonyms || [],
        kind: record.anime.kind,
        rating: record.anime.rating,
        score: record.anime.score || 0,
        status: record.anime.status,
        episodes: record.anime.episodes || 0,
        episodes_aired: record.anime.episodesAired || 0,
        duration: record.anime.duration,
        aired_on: record.anime.airedOn,
        released_on: record.anime.releasedOn,
        season: record.anime.season,
        url: record.anime.url,
        cover_image: record.anime.coverImage || '',
        next_episode_date: sanitizeNextEpisodeDate(record.anime.nextEpisodeDate, record.anime.status),
        is_censored: record.anime.isCensored,
        genres: record.anime.genres || [],
        studios: record.anime.studios || [],
        description: removeHtmlTags(record.anime.descriptionHtml || record.anime.description || ''),
        description_html: record.anime.descriptionHtml,
        watched_episodes: record.entry.watchedEpisodes,
        watch_status: record.entry.watchStatus,
        personal_rating: record.entry.personalRating ?? null,
        user_rate_id: String(record.entry.id),
        source: record.entry.sourceService as IntegrationServiceName,
        user_notes: record.entry.notes || '',
        is_favorite: record.entry.isFavorite,
        is_not_interested: record.entry.isNotInterested,
        out_of_sync: record.entry.outOfSync,
        sync_state:
          latestChangeStatusMap.get(record.entry.id) ||
          (record.entry.notesSyncStatus === 'local_only' ? 'local_only' : 'synced'),
      },
    ]);

    return mapped;
  }

  static async listUserLibrary(userId: number, filters?: LibraryFilters): Promise<LibraryEntryView[]> {
    const whereClauses = [eq(userLibraryEntries.userId, userId)];

    if (filters?.status) {
      whereClauses.push(eq(userLibraryEntries.watchStatus, filters.status as any));
    }

    if (filters?.statuses?.length) {
      whereClauses.push(inArray(userLibraryEntries.watchStatus, filters.statuses as any));
    }

    if (filters?.search) {
      const pattern = `%${filters.search}%`;
      whereClauses.push(
        or(
          ilike(animeCatalog.titleDefault, pattern),
          ilike(animeCatalog.titleEnglish, pattern),
          ilike(animeCatalog.titleJapanese, pattern),
          ilike(animeCatalog.titleRussian, pattern)
        )!
      );
    }

    const records = await db
      .select({
        entry: userLibraryEntries,
        anime: animeCatalog,
        serviceId: animeServiceIds,
      })
      .from(userLibraryEntries)
      .innerJoin(animeCatalog, eq(userLibraryEntries.animeId, animeCatalog.id))
      .leftJoin(
        animeServiceIds,
        and(eq(animeServiceIds.animeId, animeCatalog.id), eq(animeServiceIds.serviceName, userLibraryEntries.sourceService))
      )
      .where(and(...whereClauses))
      .orderBy(desc(userLibraryEntries.updatedAt));

    const latestChangeStatusMap = await getLatestChangeStatusMap(records.map((record) => record.entry.id));

    let mapped = await this.attachServiceLinks(
      records.map((record) => ({
        id: record.entry.id,
        animeId: record.anime.id,
        sourceService: record.entry.sourceService as IntegrationServiceName,
        sourceEntryId: record.entry.sourceEntryId,
        externalAnimeId: record.serviceId?.externalAnimeId || null,
        malId: record.anime.malId ?? null,
        title: record.anime.titleRussian || record.anime.titleDefault,
        title_en: record.anime.titleEnglish,
        title_jp: record.anime.titleJapanese,
        license_name_ru: record.anime.licenseNameRu,
        synonyms: record.anime.synonyms || [],
        kind: record.anime.kind,
        rating: record.anime.rating,
        score: record.anime.score || 0,
        status: record.anime.status,
        episodes: record.anime.episodes || 0,
        episodes_aired: record.anime.episodesAired || 0,
        duration: record.anime.duration,
        aired_on: record.anime.airedOn,
        released_on: record.anime.releasedOn,
        season: record.anime.season,
        url: record.anime.url,
        cover_image: record.anime.coverImage || '',
        next_episode_date: sanitizeNextEpisodeDate(record.anime.nextEpisodeDate, record.anime.status),
        is_censored: record.anime.isCensored,
        genres: record.anime.genres || [],
        studios: record.anime.studios || [],
        description: removeHtmlTags(record.anime.descriptionHtml || record.anime.description || ''),
        description_html: record.anime.descriptionHtml,
        watched_episodes: record.entry.watchedEpisodes,
        watch_status: record.entry.watchStatus,
        personal_rating: record.entry.personalRating ?? null,
        user_rate_id: String(record.entry.id),
        source: record.entry.sourceService as IntegrationServiceName,
        user_notes: record.entry.notes || '',
        is_favorite: record.entry.isFavorite,
        is_not_interested: record.entry.isNotInterested,
        out_of_sync: record.entry.outOfSync,
        sync_state:
          latestChangeStatusMap.get(record.entry.id) ||
          (record.entry.notesSyncStatus === 'local_only' ? 'local_only' : 'synced'),
      }))
    );

    return applyLibraryFilters(mapped, filters);
  }

  static async getEntryById(userId: number, entryId: number) {
    const [entry] = await db
      .select()
      .from(userLibraryEntries)
      .where(and(eq(userLibraryEntries.id, entryId), eq(userLibraryEntries.userId, userId)))
      .limit(1);

    return entry || null;
  }

  static async updateLocalEntry(
    userId: number,
    entryId: number,
    changes: ProviderUpdatePayload,
    changeType: string = 'manual_update'
  ) {
    const entry = await this.getEntryById(userId, entryId);
    if (!entry) {
      return null;
    }

    const [updated] = await db
      .update(userLibraryEntries)
      .set({
        watchStatus: changes.watchStatus ?? entry.watchStatus,
        watchedEpisodes: changes.watchedEpisodes ?? entry.watchedEpisodes,
        personalRating: changes.personalRating === undefined ? entry.personalRating : changes.personalRating,
        notes: changes.notes === undefined ? entry.notes : changes.notes,
        notesSyncStatus: changes.notes === undefined ? entry.notesSyncStatus : 'pending',
        isFavorite: changes.isFavorite === undefined ? entry.isFavorite : Boolean(changes.isFavorite),
        isNotInterested: changes.isNotInterested === undefined ? entry.isNotInterested : Boolean(changes.isNotInterested),
        outOfSync: true,
        updatedAt: new Date(),
      })
      .where(eq(userLibraryEntries.id, entry.id))
      .returning();

    await db.insert(userEntryChanges).values({
      userId,
      libraryEntryId: updated.id,
      changeType,
      payload: changes as unknown as Record<string, unknown>,
      status: 'pending',
      createdAt: new Date(),
    });

    await db.insert(watchHistory).values({
      userId,
      animeId: updated.animeId,
      watchedEpisodes: updated.watchedEpisodes,
      watchStatus: updated.watchStatus,
      createdAt: new Date(),
    });

    return updated;
  }

  static async deleteEntry(userId: number, entryId: number) {
    const entry = await this.getEntryById(userId, entryId);
    if (!entry) {
      return null;
    }

    await db
      .delete(userLibraryEntries)
      .where(and(eq(userLibraryEntries.id, entry.id), eq(userLibraryEntries.userId, userId)));

    return entry;
  }

  static async markEntrySynced(
    entryId: number,
    changes: Partial<UserLibraryEntry>,
    changeStatus: 'synced' | 'local_only' = 'synced'
  ) {
    const [updated] = await db
      .update(userLibraryEntries)
      .set({
        ...changes,
        outOfSync: false,
        lastSyncedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(userLibraryEntries.id, entryId))
      .returning();

    await db
      .update(userEntryChanges)
      .set({
        status: changeStatus,
        syncedAt: new Date(),
      })
      .where(
        and(
          eq(userEntryChanges.libraryEntryId, entryId),
          inArray(userEntryChanges.status, ['pending', 'processing'])
        )
      );

    return updated;
  }

  static async markEntrySyncFailed(entryId: number, notesLocalOnly: boolean = false) {
    await db
      .update(userLibraryEntries)
      .set({
        outOfSync: true,
        notesSyncStatus: notesLocalOnly ? 'local_only' : 'failed',
        updatedAt: new Date(),
      })
      .where(eq(userLibraryEntries.id, entryId));

    await db
      .update(userEntryChanges)
      .set({
        status: notesLocalOnly ? 'local_only' : 'failed',
      })
      .where(
        and(
          eq(userEntryChanges.libraryEntryId, entryId),
          inArray(userEntryChanges.status, ['pending', 'processing'])
        )
      );
  }

  static async getProfileStats(userId: number) {
    const [counts] = await db
      .select({
        watched: sql<number>`count(*) filter (where ${userLibraryEntries.watchStatus} = 'completed')`,
        watching: sql<number>`count(*) filter (where ${userLibraryEntries.watchStatus} = 'watching')`,
        planned: sql<number>`count(*) filter (where ${userLibraryEntries.watchStatus} = 'planned')`,
        meanScore: sql<number>`coalesce(avg(${userLibraryEntries.personalRating}), 0)`,
      })
      .from(userLibraryEntries)
      .where(eq(userLibraryEntries.userId, userId));

    return {
      animeWatched: Number(counts?.watched || 0),
      animeWatching: Number(counts?.watching || 0),
      animePlanned: Number(counts?.planned || 0),
      meanScore: counts?.meanScore ? Number(Number(counts.meanScore).toFixed(1)) : null,
    };
  }

  static async createNotification(
    userId: number,
    payload: {
      animeId?: number;
      type: 'new_episode' | 'sync_failed' | 'sync_completed' | 'system';
      title: string;
      message: string;
      module?: 'anime' | 'releases' | 'torrents' | 'platform';
      channel?: 'in_app' | 'telegram' | 'email';
      data?: Record<string, unknown>;
    }
  ) {
    const { NotificationHubService } = await import('@/lib/services/notification-hub-service');
    return NotificationHubService.create({
      userId,
      animeId: payload.animeId,
      type: payload.type,
      title: payload.title,
      message: payload.message,
      module: payload.module,
      channel: payload.channel,
      payload: payload.data,
    });
  }

  static async listNotifications(
    userId: number,
    options?: { limit?: number; unreadOnly?: boolean }
  ) {
    const { NotificationHubService } = await import('@/lib/services/notification-hub-service');
    return NotificationHubService.listForUser(userId, options);
  }

  static async markNotificationsRead(userId: number, notificationIds?: number[]) {
    const { NotificationHubService } = await import('@/lib/services/notification-hub-service');
    return NotificationHubService.markRead(userId, notificationIds);
  }

  static async requeueEntrySync(userId: number, entryId: number) {
    const entry = await this.getEntryById(userId, entryId);
    if (!entry) {
      return null;
    }

    const [latestChange] = await db
      .select()
      .from(userEntryChanges)
      .where(and(eq(userEntryChanges.userId, userId), eq(userEntryChanges.libraryEntryId, entryId)))
      .orderBy(desc(userEntryChanges.createdAt))
      .limit(1);

    if (latestChange?.status === 'pending' || latestChange?.status === 'processing') {
      return latestChange;
    }

    if (latestChange && (latestChange.status === 'failed' || latestChange.status === 'local_only')) {
      const [updatedChange] = await db
        .update(userEntryChanges)
        .set({
          status: 'pending',
          syncedAt: null,
        })
        .where(eq(userEntryChanges.id, latestChange.id))
        .returning();

      await db
        .update(userLibraryEntries)
        .set({
          outOfSync: true,
          updatedAt: new Date(),
        })
        .where(eq(userLibraryEntries.id, entry.id));

      return updatedChange;
    }

    const [createdChange] = await db
      .insert(userEntryChanges)
      .values({
        userId,
        libraryEntryId: entry.id,
        changeType: 'retry_sync',
        payload: {},
        status: 'pending',
        createdAt: new Date(),
      })
      .returning();

    await db
      .update(userLibraryEntries)
      .set({
        outOfSync: true,
        updatedAt: new Date(),
      })
      .where(eq(userLibraryEntries.id, entry.id));

    return createdChange;
  }

  static async setListMembership(userId: number, animeId: number, listType: 'favorite' | 'not_interested', enabled: boolean) {
    const [existing] = await db
      .select()
      .from(userLists)
      .where(and(eq(userLists.userId, userId), eq(userLists.animeId, animeId), eq(userLists.listType, listType)))
      .limit(1);

    if (enabled && !existing) {
      await db.insert(userLists).values({
        userId,
        animeId,
        listType,
        createdAt: new Date(),
      });
    }

    if (!enabled && existing) {
      await db.delete(userLists).where(eq(userLists.id, existing.id));
    }
  }
}
