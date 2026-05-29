import path from 'path';
import dotenv from 'dotenv';

// Single source of truth: the repository-root .env file.
// Works for both `ts-node-dev src/server.ts` (__dirname = backend/src/config)
// and the compiled build (__dirname = backend/dist/config) — both resolve to ../../../.env
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
