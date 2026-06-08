/* eslint-disable no-console */
/**
 * Security audit script: runs a series of checks against the running server.
 * Usage: npm run -w server audit
 */
import { logger } from '../lib/logger.js';
import { initDb, getDb, closeDb } from '../db/client.js';
import { users } from '../db/schema.js';
import { eq } from 'drizzle-orm';

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

const checks: Check[] = [];

function add(name: string, ok: boolean, detail: string) {
  checks.push({ name, ok, detail });
}

async function main() {
  add('node-version', parseInt(process.versions.node.split('.')[0]!) >= 22, `Node ${process.versions.node}`);
  add('session-secret-strength', (process.env.SESSION_SECRET?.length ?? 0) >= 32, 'SESSION_SECRET must be >= 32 chars');

  await initDb();
  const db = getDb();
  const allUsers = await db.select().from(users);
  const admins = allUsers.filter((u) => u.role === 'admin');
  add('admin-exists', admins.length > 0, `${admins.length} admin(s) configured`);
  add('no-weak-admins', admins.every((u) => u.isActive), 'All admins are active');

  const noDisplayName = allUsers.filter((u) => !u.displayName);
  add('users-have-display-name', noDisplayName.length === 0, `${noDisplayName.length} users without displayName`);

  await closeDb();
  const failed = checks.filter((c) => !c.ok);
  for (const c of checks) {
    const icon = c.ok ? '✅' : '❌';
    console.log(`${icon}  ${c.name}: ${c.detail}`);
  }
  console.log(`\n${checks.length - failed.length}/${checks.length} passed`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((err) => {
  logger.error({ err }, 'Audit failed');
  process.exit(2);
});
