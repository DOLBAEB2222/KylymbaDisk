import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { eq, and, desc } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { shares, files, folders, type Share } from '../db/schema.js';
import { logActivity } from './activity.service.js';
import { NotFoundError, UnauthorizedError } from '../lib/errors.js';

function generateToken(bytes = 24): string {
  return randomBytes(bytes).toString('base64url');
}

function generateId(): string {
  return randomBytes(8).toString('base64url');
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 32);
  return `${salt}:${derived.toString('hex')}`;
}

export function verifyPassword(password: string, hash: string): boolean {
  const [salt, keyHex] = hash.split(':');
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, 32);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return timingSafeEqual(derived, stored);
}

export function parseExpiry(exp: string | null | undefined): Date | null {
  if (!exp || exp === 'never') return null;
  const map: Record<string, number> = {
    '1h': 3600_000,
    '24h': 24 * 3600_000,
    '7d': 7 * 24 * 3600_000,
    '30d': 30 * 24 * 3600_000,
  };
  const ms = map[exp];
  if (!ms) return null;
  return new Date(Date.now() + ms);
}

export async function listSharesForTarget(targetType: 'file' | 'folder', targetId: string) {
  const db = getDb();
  return db.select().from(shares)
    .where(and(eq(shares.targetType, targetType), eq(shares.targetId, targetId), eq(shares.isActive, true)))
    .orderBy(desc(shares.createdAt));
}

export interface CreateShareInput {
  targetType: 'file' | 'folder';
  targetId: string;
  password?: string;
  expiresAt?: string | null;
  maxDownloads?: number;
  allowDownload?: boolean;
  allowPreview?: boolean;
}

export async function createShare(actorId: string, input: CreateShareInput): Promise<Share> {
  const db = getDb();
  if (input.targetType === 'file') {
    const f = (await db.select().from(files).where(eq(files.id, input.targetId)).limit(1))[0];
    if (!f) throw new NotFoundError('File not found');
  } else {
    const f = (await db.select().from(folders).where(eq(folders.id, input.targetId)).limit(1))[0];
    if (!f) throw new NotFoundError('Folder not found');
  }
  const id = generateId();
  const token = generateToken(24);
  const expiresAt = parseExpiry(input.expiresAt);
  const passwordHash = input.password ? hashPassword(input.password) : null;
  const now = new Date();
  await db.insert(shares).values({
    id,
    token,
    targetType: input.targetType,
    targetId: input.targetId,
    passwordHash,
    expiresAt,
    maxDownloads: input.maxDownloads ?? null,
    downloadCount: 0,
    visitCount: 0,
    allowDownload: input.allowDownload ?? true,
    allowPreview: input.allowPreview ?? true,
    isActive: true,
    createdBy: actorId,
    createdAt: now,
    updatedAt: now,
  });
  await logActivity({
    userId: actorId,
    action: 'share_create',
    targetType: 'share',
    targetId: id,
    targetName: 'Public link',
  });
  return (await db.select().from(shares).where(eq(shares.id, id)).limit(1))[0]!;
}

export async function getShareByToken(token: string, password?: string) {
  const db = getDb();
  const rows = await db.select().from(shares).where(eq(shares.token, token)).limit(1);
  const s = rows[0];
  if (!s || !s.isActive) throw new NotFoundError('Share not found');
  if (s.expiresAt && s.expiresAt.getTime() < Date.now()) {
    throw new NotFoundError('Share expired');
  }
  if (s.maxDownloads && s.downloadCount >= s.maxDownloads) {
    throw new NotFoundError('Share download limit reached');
  }
  if (s.passwordHash) {
    if (!password) {
      const err = new UnauthorizedError('Password required');
      (err as any).code = 'PASSWORD_REQUIRED';
      throw err;
    }
    if (!verifyPassword(password, s.passwordHash)) {
      throw new UnauthorizedError('Invalid password');
    }
  }
  return s;
}

export async function revokeShare(actorId: string, shareId: string) {
  const db = getDb();
  const rows = await db.select().from(shares).where(eq(shares.id, shareId)).limit(1);
  if (!rows[0]) throw new NotFoundError('Share not found');
  await db.update(shares).set({ isActive: false, updatedAt: new Date() }).where(eq(shares.id, shareId));
  await logActivity({
    userId: actorId,
    action: 'share_revoke',
    targetType: 'share',
    targetId: shareId,
    targetName: 'Ссылка отозвана',
  });
  return { ok: true };
}

export async function recordShareVisit(shareId: string) {
  const db = getDb();
  const s = (await db.select().from(shares).where(eq(shares.id, shareId)).limit(1))[0];
  if (!s) return;
  await db.update(shares).set({ visitCount: s.visitCount + 1, updatedAt: new Date() }).where(eq(shares.id, shareId));
}

export async function recordShareDownload(shareId: string) {
  const db = getDb();
  const s = (await db.select().from(shares).where(eq(shares.id, shareId)).limit(1))[0];
  if (!s) return;
  await db.update(shares).set({ downloadCount: s.downloadCount + 1, updatedAt: new Date() }).where(eq(shares.id, shareId));
}

export async function getFileForShare(share: Share) {
  const db = getDb();
  if (share.targetType !== 'file') throw new NotFoundError('Not a file share');
  const f = (await db.select().from(files).where(eq(files.id, share.targetId)).limit(1))[0];
  if (!f) throw new NotFoundError('File missing');
  return f;
}
