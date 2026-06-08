/* eslint-disable no-console */
import { unlinkSync, existsSync } from 'node:fs';
import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';

const dbPath = config.database.url.replace(/^file:/, '');
const files = [dbPath, `${dbPath}-journal`, `${dbPath}-shm`, `${dbPath}-wal`];

let removed = 0;
for (const f of files) {
  if (existsSync(f)) {
    unlinkSync(f);
    removed++;
    logger.info({ file: f }, 'Removed');
  }
}
logger.info({ removed }, 'Database reset complete');
