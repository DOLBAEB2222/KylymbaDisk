/* eslint-disable no-console */
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { initDb, getDb, closeDb } from '../db/client.js';
import { users } from '../db/schema.js';
import { hashPassword, pickAvatarColor } from '../services/auth.service.js';
import { logger } from '../lib/logger.js';

async function main() {
  await initDb();
  const db = getDb();

  const argv = process.argv.slice(2);
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i]?.startsWith('--')) {
      args[argv[i]!.slice(2)] = argv[i + 1] ?? '';
      i++;
    }
  }

  let username = args.username;
  let password = args.password;
  let displayName = args['display-name'] ?? '';
  let role = (args.role as 'admin' | 'user') ?? 'admin';

  if (!username) {
    const rl = createInterface({ input, output });
    username = await rl.question('Username: ');
    password = await rl.question('Password (min 8 chars): ', { hideEchoBack: true } as any);
    const dn = await rl.question('Display name (optional): ');
    if (dn) displayName = dn;
    const r = await rl.question('Role (admin/user) [admin]: ');
    if (r === 'user') role = 'user';
    rl.close();
  }

  if (!username || !password) {
    console.error('Username and password are required');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('Password must be at least 8 characters');
    process.exit(1);
  }

  const existing = (await db.select().from(users).where(eq(users.username, username)).limit(1))[0];
  if (existing) {
    console.error(`User "${username}" already exists. Use --role to grant admin: server will be updated on next login.`);
    const id = existing.id;
    const passwordHash = await hashPassword(password);
    await db
      .update(users)
      .set({ passwordHash, role, displayName: displayName || existing.displayName, isActive: true, failedAttempts: 0, lockedUntil: null, updatedAt: new Date() })
      .where(eq(users.id, id));
    logger.info({ username, role }, 'User updated');
  } else {
    const id = nanoid();
    const passwordHash = await hashPassword(password);
    await db.insert(users).values({
      id,
      username,
      displayName: displayName || null,
      passwordHash,
      role,
      avatarColor: pickAvatarColor(username),
    });
    logger.info({ username, role, id }, 'User created');
  }

  await closeDb();
  process.exit(0);
}

main().catch((err) => {
  logger.error({ err }, 'gen-admin failed');
  process.exit(1);
});
