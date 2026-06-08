import { initDb, getDb, closeDb } from './src/db/client.js';
import { users } from './src/db/schema.js';
import { hashPassword, pickAvatarColor } from './src/services/auth.service.js';
import { nanoid } from 'nanoid';

async function main() {
  await initDb();
  const db = getDb();
  const passwordHash = await hashPassword('Admin12345Secure');
  await db
    .update(users)
    .set({
      passwordHash,
      totpEnabled: false,
      totpSecret: null,
      failedAttempts: 0,
      lockedUntil: null,
      isActive: true,
    })
    .where(eqDynamic(users.username, 'admin'));
  console.log('Updated password for admin');
  console.log('Verify:', await verifyPassword(passwordHash, 'Admin12345Secure'));
  await closeDb();
}

import { eq as eqDynamic } from 'drizzle-orm';
import { verifyPassword } from './src/services/auth.service.js';

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
