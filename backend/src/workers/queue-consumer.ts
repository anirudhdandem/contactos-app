import '../config/loadEnv';
import { validateEnv } from '../config/env';
import { initDatabase, closeDatabase, query } from '../config/database';
import { initRedis, blockingPopFromQueue, closeRedis } from '../config/redis';
import { QUEUES } from '../config/constants';
import { processJob } from './lead-enrichment.worker';
import { logger } from '../utils/logger';

/**
 * Recover lookups that have been stuck in 'processing' for longer than
 * STUCK_THRESHOLD_MINUTES. This handles the case where the worker crashed
 * mid-job and the lookup was never marked complete or failed.
 */
const STUCK_THRESHOLD_MINUTES = 15;

async function recoverStuckJobs(): Promise<void> {
  try {
    const stuck = await query(
      `UPDATE lookups
       SET status = 'error', updated_at = NOW()
       WHERE status = 'processing'
         AND updated_at < NOW() - INTERVAL '${STUCK_THRESHOLD_MINUTES} minutes'
       RETURNING id`
    );

    if (stuck.rows.length > 0) {
      const ids = stuck.rows.map((r: any) => r.id);
      logger.warn({ ids, threshold: STUCK_THRESHOLD_MINUTES }, '[Janitor] Recovered stuck lookups');

      for (const row of stuck.rows) {
        await query(
          `UPDATE queue_jobs
           SET status = 'failed',
               error_message = 'Job timed out — recovered by janitor (possible worker crash)',
               completed_at = NOW()
           WHERE lookup_id = $1 AND status IN ('queued', 'processing')`,
          [row.id]
        );
      }
    }
  } catch (err) {
    logger.error({ err }, '[Janitor] Error recovering stuck jobs');
  }
}

async function start() {
  validateEnv();
  await initDatabase();
  await initRedis();
  logger.info('[Worker] Started - listening for jobs');

  let running = true;

  async function shutdown(signal: string) {
    logger.info({ signal }, '[Worker] Graceful shutdown initiated');
    running = false;
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  // Run janitor every ~60 BLPOP cycles (~5 minutes at 5s timeout)
  let loopCount = 0;
  const JANITOR_INTERVAL = 60;

  // Run janitor once at startup to clean up anything from a prior crash
  await recoverStuckJobs();

  while (running) {
    try {
      // Periodically recover stuck jobs
      if (++loopCount % JANITOR_INTERVAL === 0) {
        await recoverStuckJobs();
      }

      const job = await blockingPopFromQueue(QUEUES.LEAD_ENRICHMENT, 5);
      if (job) {
        await processJob(job);
      }
    } catch (err) {
      logger.error({ err }, '[Worker] Loop error');
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  // Graceful cleanup
  logger.info('[Worker] Cleaning up connections');
  await closeDatabase();
  await closeRedis();
  logger.info('[Worker] Shutdown complete');
  process.exit(0);
}

start().catch((err) => {
  logger.error({ err }, '[Worker] Fatal start error');
  process.exit(1);
});
