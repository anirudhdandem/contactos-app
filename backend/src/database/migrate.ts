import '../config/loadEnv';
import fs from 'fs/promises';
import path from 'path';
import { pool, initDatabase, closeDatabase } from '../config/database';
import { logger } from '../utils/logger';

async function run() {
  await initDatabase();
  const dir = path.join(__dirname, 'migrations');
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const applied = await pool.query<{ filename: string }>(
    'SELECT filename FROM schema_migrations'
  );
  const appliedFiles = new Set(applied.rows.map((row) => row.filename));

  if (appliedFiles.size === 0) {
    const schema = await pool.query<{
      has_lookups: boolean;
      has_companies: boolean;
      has_normalized_name: boolean;
    }>(`
      SELECT
        to_regclass('public.lookups') IS NOT NULL AS has_lookups,
        to_regclass('public.companies') IS NOT NULL AS has_companies,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'companies'
            AND column_name = 'normalized_name'
        ) AS has_normalized_name
    `);
    const state = schema.rows[0];
    const alreadyApplied = files.filter((file) => {
      if (file.startsWith('001_')) return state.has_lookups || state.has_companies;
      if (file.startsWith('002_')) return state.has_lookups || state.has_companies;
      if (file.startsWith('003_')) return state.has_lookups || state.has_companies;
      if (file.startsWith('004_')) return state.has_normalized_name;
      return false;
    });

    for (const file of alreadyApplied) {
      await pool.query(
        `INSERT INTO schema_migrations (filename)
         VALUES ($1)
         ON CONFLICT (filename) DO NOTHING`,
        [file]
      );
      appliedFiles.add(file);
      logger.info(`Marked existing migration as applied: ${file}`);
    }
  }

  for (const file of files) {
    if (appliedFiles.has(file)) {
      logger.info(`Skipping already-applied migration: ${file}`);
      continue;
    }
    const sql = await fs.readFile(path.join(dir, file), 'utf-8');
    logger.info(`Running migration: ${file}`);
    await pool.query('BEGIN');
    try {
      await pool.query(sql);
      await pool.query(
        `INSERT INTO schema_migrations (filename) VALUES ($1)`,
        [file]
      );
      await pool.query('COMMIT');
    } catch (err) {
      await pool.query('ROLLBACK');
      throw err;
    }
  }

  logger.info('Migrations complete');
  await closeDatabase();
}

run().catch((err) => {
  logger.error({ err }, 'Migration failed');
  process.exit(1);
});
