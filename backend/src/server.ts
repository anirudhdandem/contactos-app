import './config/loadEnv';
import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';

import { validateEnv, config } from './config/env';
import { initDatabase, closeDatabase } from './config/database';
import { initRedis, closeRedis } from './config/redis';

import { errorHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/logging';
import { authMiddleware } from './middleware/auth';
import { corsConfig } from './middleware/cors';
import { globalLimiter } from './middleware/rateLimit';

import authRoutes from './routes/auth.routes';
import campaignRoutes from './routes/campaigns.routes';
import leadRoutes from './routes/leads.routes';
import teamRoutes from './routes/team.routes';
import integrationRoutes from './routes/integrations.routes';
import healthRoutes from './routes/health.routes';
import companiesRoutes from './routes/companies.routes';
import quotaRoutes from './routes/quota.routes';

import { logger } from './utils/logger';

const app: Express = express();

app.use(helmet());
app.use(cors(corsConfig));
app.use(globalLimiter);
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(requestLogger);

app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);

app.use('/api/campaigns', authMiddleware, campaignRoutes); // deprecated alias, also mounted as /api/lookups below
app.use('/api/lookups', authMiddleware, campaignRoutes);
app.use('/api/leads', authMiddleware, leadRoutes);
app.use('/api/team', authMiddleware, teamRoutes);
app.use('/api/integrations', authMiddleware, integrationRoutes);
app.use('/api/companies', authMiddleware, companiesRoutes);
app.use('/api', authMiddleware, quotaRoutes);

app.use(errorHandler);

app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.path} not found`,
    timestamp: new Date().toISOString(),
  });
});

async function start(): Promise<void> {
  try {
    validateEnv();
    await initDatabase();
    await initRedis();

    const server = app.listen(config.port, () => {
      logger.info(`ContactOS backend listening on http://localhost:${config.port}`);
    });

    // Graceful shutdown: stop accepting new connections, finish in-flight
    // requests, then close database and Redis before exiting.
    async function shutdown(signal: string) {
      logger.info({ signal }, 'Graceful shutdown initiated');
      server.close(async () => {
        logger.info('HTTP server closed');
        try {
          await closeDatabase();
          await closeRedis();
          logger.info('All connections closed — exiting');
        } catch (err) {
          logger.error({ err }, 'Error during connection cleanup');
        }
        process.exit(0);
      });

      // Force exit after 30s if graceful shutdown stalls
      setTimeout(() => {
        logger.error('Forced exit after shutdown timeout');
        process.exit(1);
      }, 30000).unref();
    }

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    logger.error({ err }, 'Failed to start server');
    process.exit(1);
  }
}

start();

export default app;
