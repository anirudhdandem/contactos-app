import '../config/loadEnv';
import { validateEnv } from '../config/env';
import { initDatabase } from '../config/database';
import { initRedis, blockingPopFromQueue } from '../config/redis';
import { QUEUES } from '../config/constants';
import { processJob } from './lead-enrichment.worker';
import { logger } from '../utils/logger';

async function start() {
  validateEnv();
  await initDatabase();
  await initRedis();
  logger.info('[Worker] Started - listening for jobs');

  let running = true;
  process.on('SIGINT', () => {
    running = false;
  });
  process.on('SIGTERM', () => {
    running = false;
  });

  while (running) {
    try {
      const job = await blockingPopFromQueue(QUEUES.LEAD_ENRICHMENT, 5);
      if (job) {
        await processJob(job);
      }
    } catch (err) {
      logger.error({ err }, '[Worker] Loop error');
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  logger.info('[Worker] Shutting down');
  process.exit(0);
}

start().catch((err) => {
  logger.error({ err }, '[Worker] Fatal start error');
  process.exit(1);
});
