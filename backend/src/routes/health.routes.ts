import { Router } from 'express';
import { query } from '../config/database';
import { getRedis } from '../config/redis';
import { logger } from '../utils/logger';

const router = Router();

/**
 * Deep health check — verifies Postgres and Redis connectivity.
 * Returns 200 if all dependencies are healthy, 503 if any are degraded.
 * Used by load balancers, container orchestrators, and monitoring.
 */
router.get('/', async (_req, res) => {
  const checks: Record<string, boolean> = {
    postgres: false,
    redis: false,
  };

  // Postgres connectivity
  try {
    await query('SELECT 1');
    checks.postgres = true;
  } catch (err) {
    logger.warn({ err }, '[Health] Postgres check failed');
  }

  // Redis connectivity
  try {
    await getRedis('health-probe');
    checks.redis = true;
  } catch (err) {
    logger.warn({ err }, '[Health] Redis check failed');
  }

  const healthy = checks.postgres && checks.redis;
  res.status(healthy ? 200 : 503).json({
    success: healthy,
    status: healthy ? 'healthy' : 'degraded',
    checks,
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

export default router;
