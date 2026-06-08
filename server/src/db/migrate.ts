/* eslint-disable no-console */
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@libsql/client';
import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';
import { mkdirSync } from 'node:fs';
import { dirname as pathDirname } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const migrationsDir = join(__dirname, 'migrations');

function ensureDirs(): void {
  const dbPath = config.database.url.replace(/^file:/, '');
  if (dbPath && dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  mkdirSync(config.storage.path, { recursive: true });
  mkdirSync(config.upload.tmpDir, { recursive: true });
  mkdirSync(config.media.thumbnailsDir, { recursive: true });
}

async function getAppliedMigrations(client: ReturnType<typeof createClient>): Promise<string[]> {
  try {
    const result = await client.execute(
      'SELECT name FROM _migrations ORDER BY id ASC',
    );
    return result.rows.map((r) => String(r.name));
  } catch {
    return [];
  }
}

async function recordMigration(client: ReturnType<typeof createClient>, name: string): Promise<void> {
  await client.execute({
    sql: 'INSERT INTO _migrations (name, applied_at) VALUES (?, ?)',
    args: [name, Date.now()],
  });
}

async function ensureMigrationsTable(client: ReturnType<typeof createClient>): Promise<void> {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at INTEGER NOT NULL
    )
  `);
}

async function runMigrations(): Promise<void> {
  ensureDirs();

  const client = createClient({ url: config.database.url });
  await ensureMigrationsTable(client);

  const applied = new Set(await getAppliedMigrations(client));

  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  if (files.length === 0) {
    logger.warn({ migrationsDir }, 'No migration files found');
    client.close();
    return;
  }

  let appliedCount = 0;
  for (const file of files) {
    if (applied.has(file)) {
      logger.debug({ file }, 'Skipping already applied migration');
      continue;
    }

    const rawSql = readFileSync(join(migrationsDir, file), 'utf-8');
    logger.info({ file }, 'Applying migration');

    // Strip comment-only lines, then split into statements respecting BEGIN/END blocks.
    const cleaned = rawSql
      .split('\n')
      .filter((line) => !/^\s*--/.test(line))
      .join('\n');

    const statements: string[] = [];
    let buf = '';
    let depth = 0;
    for (let i = 0; i < cleaned.length; i++) {
      const c = cleaned[i]!;
      const upper = cleaned.slice(i, i + 6).toUpperCase();
      if (upper.startsWith('BEGIN ') || upper === 'BEGIN\n' || upper === 'BEGIN;') {
        depth++;
      } else if (upper.startsWith('END;') || upper === 'END\n' || upper === 'END ') {
        depth--;
      }
      buf += c;
      if (c === ';' && depth === 0) {
        const stmt = buf.trim();
        if (stmt.length > 0 && stmt !== ';') statements.push(stmt);
        buf = '';
      }
    }
    const tail = buf.trim();
    if (tail.length > 0) statements.push(tail);

    for (const statement of statements) {
      try {
        await client.execute(statement);
      } catch (err) {
        logger.error({ err, statement: statement.slice(0, 200) }, 'Failed to execute statement');
        throw err;
      }
    }

    await recordMigration(client, file);
    appliedCount++;
  }

  client.close();
  logger.info({ appliedCount, total: files.length }, 'Migrations complete');
}

runMigrations()
  .then(() => process.exit(0))
  .catch((err) => {
    logger.error({ err }, 'Migration failed');
    process.exit(1);
  });
