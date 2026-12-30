import { Queue } from 'bullmq';

import { createLogger } from '@/lib/observability/logger';
import { closeQueues } from '@/lib/queue/queues';
import { getBullMqPrefix, getQueueConnectionOptions } from '@/lib/queue/redis';
import { JOB_NAMES, QUEUE_NAMES } from '@/lib/queue/names';

const log = createLogger('queue:scheduler');

/** Ограничение хранения завершённых и упавших repeatable-задач в Redis (M1). */
export const REPEATABLE_JOB_RETENTION = {
  removeOnComplete: { age: 86_400, count: 50 },
  removeOnFail: { age: 7 * 86_400, count: 100 },
} as const;

/** Open queues kept so the Node process does not drain and exit. */
let keepAliveQueues: Queue[] = [];

export async function registerRepeatableJobs() {
  const connection = getQueueConnectionOptions();
  const prefix = getBullMqPrefix();

  const cleanupQueue = new Queue(QUEUE_NAMES.maintenanceCleanup, {
    connection,
    prefix,
  });

  await cleanupQueue.add(
    JOB_NAMES.runMaintenanceCleanup,
    {},
    {
      repeat: {
        pattern: '0 3 * * *',
      },
      jobId: 'maintenance-cleanup-daily',
      ...REPEATABLE_JOB_RETENTION,
    }
  );

  // Еженедельная синхронизация датасета cplieger/animap (каждый понедельник в 04:30 UTC) + быстрая проверка при старте
  await cleanupQueue.add(
    JOB_NAMES.syncAnimapDataset,
    {},
    {
      repeat: {
        pattern: '30 4 * * 1',
      },
      jobId: 'animap-sync-weekly',
      ...REPEATABLE_JOB_RETENTION,
    }
  );
  await cleanupQueue.add(
    JOB_NAMES.syncAnimapDataset,
    {},
    {
      jobId: `animap-sync-startup-${new Date().toISOString().slice(0, 10)}`,
      removeOnComplete: true,
      removeOnFail: 20,
    }
  );

  const precomputeQueue = new Queue(QUEUE_NAMES.releasesPrecompute, {
    connection,
    prefix,
  });

  await precomputeQueue.add(
    JOB_NAMES.precomputeReleasesCatalog,
    {},
    {
      repeat: {
        pattern: '*/30 * * * *',
      },
      jobId: 'releases-precompute-catalog',
      ...REPEATABLE_JOB_RETENTION,
    }
  );

  const watchlistRefreshQueue = new Queue(QUEUE_NAMES.releasesWatchlistRefresh, {
    connection,
    prefix,
  });

  await watchlistRefreshQueue.add(
    JOB_NAMES.refreshReleaseWatchlist,
    {},
    {
      repeat: {
        pattern: '0 * * * *',
      },
      jobId: 'releases-watchlist-refresh-hourly',
      ...REPEATABLE_JOB_RETENTION,
    }
  );

  const torrentWatcherQueue = new Queue(QUEUE_NAMES.torrentsWatcher, {
    connection,
    prefix,
  });

  await torrentWatcherQueue.add(
    JOB_NAMES.runTorrentWatcherScan,
    {},
    {
      repeat: {
        pattern: '*/30 * * * *',
      },
      jobId: 'torrents-watcher-scan',
      ...REPEATABLE_JOB_RETENTION,
    }
  );

  // Подхват застрявших pending правок (если enqueue с jobId не сработал / worker был down)
  const entrySyncQueue = new Queue(QUEUE_NAMES.animeSyncEntry, {
    connection,
    prefix,
  });

  await entrySyncQueue.add(
    JOB_NAMES.processEntrySyncDrain,
    { batchSize: 25 },
    {
      repeat: {
        every: 60_000,
      },
      jobId: 'entry-sync-drain-minutely',
      removeOnComplete: true,
      removeOnFail: 50,
    }
  );

  // Не закрываем очереди: иначе нет активных Redis-хендлов и Node сразу exit 0
  // (Docker restart loop). Repeatable jobs уже в Redis; соединения держат процесс живым.
  keepAliveQueues = [
    cleanupQueue,
    precomputeQueue,
    watchlistRefreshQueue,
    torrentWatcherQueue,
    entrySyncQueue,
  ];

  log.info('Repeatable scheduler jobs registered');
}

export async function shutdownScheduler() {
  await Promise.all(
    keepAliveQueues.map(async (queue) => {
      await queue.close().catch(() => undefined);
    })
  );
  keepAliveQueues = [];
  await closeQueues();
  log.info('Scheduler stopped');
}
