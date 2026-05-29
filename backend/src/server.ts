import './config/loadEnv';
import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';

import { validateEnv, config } from './config/env';
import { initDatabase } from './config/database';
import { initRedis } from './config/redis';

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

    app.listen(config.port, () => {
      logger.info(`ContactOS backend listening on http://localhost:${config.port}`);
    });
  } catch (err) {
    logger.error({ err }, 'Failed to start server');
    process.exit(1);
  }
}

process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));

start();

export default app;
