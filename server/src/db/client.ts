import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { createClient, type Client } from '@libsql/client';
import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';
import * as schema from './schema.js';

let _client: Client | null = null;
let _db: LibSQLDatabase<typeof schema> | null = null;

function buildClient(): Client {
  const url = config.database.url;
  if (url.startsWith('file:')) {
    return createClient({ url });
  }
  return createClient({ url });
}

export function getDb(): LibSQLDatabase<typeof schema> {
  if (_db) return _db;
  _client = buildClient();
  _db = drizzle(_client, { schema, logger: config.isDevelopment });
  return _db;
}

export function getClient(): Client {
  if (!_client) {
    _client = buildClient();
  }
  return _client;
}

export async function initDb(): Promise<void> {
  const client = getClient();
  // Enable WAL mode & foreign keys for the file-based DB
  if (config.database.url.startsWith('file:')) {
    try {
      await client.execute('PRAGMA journal_mode = WAL;');
      await client.execute('PRAGMA synchronous = NORMAL;');
      await client.execute('PRAGMA foreign_keys = ON;');
      await client.execute('PRAGMA temp_store = MEMORY;');
      await client.execute('PRAGMA mmap_size = 268435456;'); // 256MB
      await client.execute('PRAGMA cache_size = -64000;'); // ~64MB
      logger.info('SQLite PRAGMAs applied: WAL, foreign_keys, mmap=256MB');
    } catch (err) {
      logger.warn({ err }, 'Failed to apply some PRAGMAs');
    }
  }
  await getDb();
  logger.info({ url: config.database.url }, 'Database client initialized');
}

export async function closeDb(): Promise<void> {
  if (_client) {
    _client.close();
    _client = null;
    _db = null;
    logger.info('Database client closed');
  }
}

export { schema };
