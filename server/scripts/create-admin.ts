import { initDb, getDb, closeDb } from './src/db/client.js';
import { users } from './src/db/schema.js';
import { hashPassword, pickAvatarColor } from './src/services/auth.service.js';
import { nanoid } from 'nanoid';

async function main() {
  await initDb();
  const db = getDb();
  const id = nanoid();
  const passwordHash = await hashPassword('Admin12345Secure');
  await db.insert(users).values({
    id,
    username: 'admin',
    displayName: 'Главный админ',
    passwordHash,
    role: 'admin',
    avatarColor: pickAvatarColor('admin'),
  });
  console.log('Inserted user id:', id);
  await closeDb();
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
