import { and, inArray, isNotNull, lt, or, type SQL } from 'drizzle-orm';

import { env } from '@/lib/config';
import {
  db,
  notifications,
  syncJobAttempts,
  syncJobs,
  torrentNotificationLog,
  userSessions,
} from '@/lib/db';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('maintenance:retention');

const BATCH_SIZE = 500;
const MAX_CLEANUP_DURATION_MS = 20_000;
const MIN_RETENTION_DAYS = 1;
const MAX_RETENTION_DAYS = 3_650;

export function parseRetentionDays(raw: string | undefined, fallback: number): number {
  if (!raw || !raw.trim()) {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(MAX_RETENTION_DAYS, Math.max(MIN_RETENTION_DAYS, Math.floor(parsed)));
}

function daysAgo(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
}

async function deleteInBatches<TTable extends { id: any }>(
  table: TTable,
  whereClause: SQL | undefined,
  deadlineMs: number
): Promise<{ deleted: number; budgetExhausted: boolean }> {
  let deleted = 0;

  while (Date.now() < deadlineMs) {
    const batch = await db
      .select({ id: table.id })
      .from(table as any)
      .where(whereClause)
      .limit(BATCH_SIZE);

    if (batch.length === 0) {
      return { deleted, budgetExhausted: false };
    }

    const ids = batch.map((row: { id: any }) => row.id);
    await db.delete(table as any).where(inArray(table.id, ids));
    deleted += ids.length;

    if (ids.length < BATCH_SIZE) {
      return { deleted, budgetExhausted: false };
    }
  }

  return { deleted, budgetExhausted: true };
}

export async function runRetentionCleanup() {
  const now = new Date();
  const deadlineMs = Date.now() + MAX_CLEANUP_DURATION_MS;

  const syncJobsRetentionDays = parseRetentionDays(process.env.RETENTION_SYNC_JOBS_DAYS, 180);
  const syncAttemptsRetentionDays = parseRetentionDays(process.env.RETENTION_SYNC_JOB_ATTEMPTS_DAYS, 90);
  const notificationsRetentionDays = parseRetentionDays(process.env.RETENTION_NOTIFICATIONS_DAYS, 90);
  const torrentLogsRetentionDays = parseRetentionDays(process.env.RETENTION_TORRENT_LOGS_DAYS, 90);

  const sessionsResult = await deleteInBatches(
    userSessions,
    lt(userSessions.expiresAt, now),
    deadlineMs
  );

  const syncJobsResult = await deleteInBatches(
    syncJobs,
    and(
      inArray(syncJobs.status, ['completed', 'failed']),
      lt(syncJobs.createdAt, daysAgo(syncJobsRetentionDays))
    ),
    deadlineMs
  );

  const attemptsResult = await deleteInBatches(
    syncJobAttempts,
    lt(syncJobAttempts.createdAt, daysAgo(syncAttemptsRetentionDays)),
    deadlineMs
  );

  const notificationsResult = await deleteInBatches(
    notifications,
    or(
      and(
        isNotNull(notifications.readAt),
        lt(notifications.createdAt, daysAgo(notificationsRetentionDays))
      ),
      lt(notifications.createdAt, daysAgo(notificationsRetentionDays * 2))
    ),
    deadlineMs
  );

  const torrentLogsResult = await deleteInBatches(
    torrentNotificationLog,
    lt(torrentNotificationLog.sentAt, daysAgo(torrentLogsRetentionDays)),
    deadlineMs
  );

  const budgetExhausted =
    sessionsResult.budgetExhausted ||
    syncJobsResult.budgetExhausted ||
    attemptsResult.budgetExhausted ||
    notificationsResult.budgetExhausted ||
    torrentLogsResult.budgetExhausted;

  const summary = {
    expiredSessions: sessionsResult.deleted,
    oldSyncJobs: syncJobsResult.deleted,
    oldSyncAttempts: attemptsResult.deleted,
    oldNotifications: notificationsResult.deleted,
    oldTorrentNotificationLogs: torrentLogsResult.deleted,
    budgetExhausted,
    retentionSyncJobsDays: syncJobsRetentionDays,
    retentionSyncAttemptsDays: syncAttemptsRetentionDays,
    retentionNotificationsDays: notificationsRetentionDays,
    retentionTorrentLogsDays: torrentLogsRetentionDays,
    logLevel: env.LOG_LEVEL,
  };

  log.info(summary, 'Retention cleanup completed');
  return summary;
}
