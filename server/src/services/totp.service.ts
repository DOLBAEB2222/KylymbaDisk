import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { nanoid } from 'nanoid';
import { getDb } from '../db/client.js';
import { users } from '../db/schema.js';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../lib/errors.js';
import { config } from '../config/index.js';

authenticator.options = { window: 1, step: 30 };

const ISSUER = 'KylymbaDisk';

export async function generateTotpSecret(userId: string) {
  const db = getDb();
  const user = (await db.select().from(users).where(eq(users.id, userId)).limit(1))[0];
  if (!user) throw new NotFoundError('Пользователь не найден');
  if (user.totpEnabled) throw new BadRequestError('2FA уже включена');

  const secret = authenticator.generateSecret();
  const otpauth = authenticator.keyuri(user.username, ISSUER, secret);
  const qrDataUrl = await QRCode.toDataURL(otpauth, {
    margin: 1,
    width: 256,
    color: { dark: '#A855F7', light: '#0F0F18' },
  });

  return { secret, otpauth, qrDataUrl };
}

export async function enableTotp(userId: string, secret: string, code: string) {
  const db = getDb();
  const SetupSchema = z.object({ secret: z.string().min(16), code: z.string().regex(/^\d{6}$/) });
  const parsed = SetupSchema.parse({ secret, code });

  const user = (await db.select().from(users).where(eq(users.id, userId)).limit(1))[0];
  if (!user) throw new NotFoundError('Пользователь не найден');
  if (user.totpEnabled) throw new BadRequestError('2FA уже включена');

  const valid = authenticator.check(parsed.code, parsed.secret);
  if (!valid) throw new UnauthorizedError('Неверный TOTP-код');

  await db
    .update(users)
    .set({ totpSecret: parsed.secret, totpEnabled: true })
    .where(eq(users.id, userId));
  return { enabled: true };
}

export async function disableTotp(userId: string, code: string) {
  const db = getDb();
  const user = (await db.select().from(users).where(eq(users.id, userId)).limit(1))[0];
  if (!user || !user.totpEnabled || !user.totpSecret) {
    throw new BadRequestError('2FA не включена');
  }
  if (!authenticator.check(code, user.totpSecret)) {
    throw new UnauthorizedError('Неверный TOTP-код');
  }
  await db
    .update(users)
    .set({ totpSecret: null, totpEnabled: false })
    .where(eq(users.id, userId));
  return { enabled: false };
}

export function verifyTotp(secret: string, code: string): boolean {
  return authenticator.check(code, secret);
}
