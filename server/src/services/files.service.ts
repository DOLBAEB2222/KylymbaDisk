import { and, desc, eq, gte, inArray, isNull, like, lt, lte, or, sql, asc, isNotNull } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { stat } from 'node:fs/promises';
import { getDb } from '../db/client.js';
import { files, folders, fileVersions, users, activityLog, shares } from '../db/schema.js';
import { joinStoragePath, hashToStoragePath, fileSize, exists, safeUnlink } from './storage.service.js';
import { classifyFile, detectMime } from './mime.service.js';
import { logActivity } from './activity.service.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../lib/errors.js';
import type { FileEntry, FileKind } from '@kylymba/shared';

export interface ListFilesParams {
  folderId?: string | null;
  ownerId?: string;
  kind?: FileKind;
  starred?: boolean;
  trashed?: boolean;
  search?: string;
  sortBy?: 'name' | 'size' | 'createdAt' | 'updatedAt' | 'downloadCount';
  sortDir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export interface UploadedFileInput {
  name: string;
  folderId: string | null;
  storagePath: string;
  size: number;
  hash: string;
  mimeType: string;
  ownerId: string;
  description?: string;
  isNsfw?: boolean;
  nsfwScore?: number;
  duration?: number;
  width?: number;
  height?: number;
  metadata?: Record<string, unknown>;
}

export async function listFiles(params: ListFilesParams) {
  const db = getDb();
  const conditions: any[] = [];
  if (params.trashed) {
    conditions.push(isNotNull(files.deletedAt));
  } else {
    conditions.push(isNull(files.deletedAt));
  }
  if (params.folderId !== undefined) {
    conditions.push(params.folderId === null ? isNull(files.folderId) : eq(files.folderId, params.folderId));
  }
  if (params.ownerId) conditions.push(eq(files.ownerId, params.ownerId));
  if (params.kind) conditions.push(eq(files.kind, params.kind));
  if (params.starred !== undefined) conditions.push(eq(files.isStarred, params.starred));
  if (params.search && params.search.length >= 2) {
    const q = `%${params.search.toLowerCase()}%`;
    conditions.push(or(like(sql`lower(${files.name})`, q), like(sql`lower(${files.description})`, q)));
  }
  const where = conditions.length === 1 ? conditions[0] : and(...conditions);

  const sortBy = params.sortBy ?? 'createdAt';
  const sortDir = params.sortDir ?? 'desc';
  const orderColumn =
    sortBy === 'name' ? files.name :
    sortBy === 'size' ? files.size :
    sortBy === 'updatedAt' ? files.updatedAt :
    sortBy === 'downloadCount' ? files.downloadCount :
    files.createdAt;
  const orderFn = sortDir === 'asc' ? asc : desc;

  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(500, Math.max(1, params.pageSize ?? 100));
  const offset = (page - 1) * pageSize;

  const rows = await db
    .select({
      file: files,
      ownerName: users.username,
      ownerColor: users.avatarColor,
    })
    .from(files)
    .leftJoin(users, eq(files.ownerId, users.id))
    .where(where)
    .orderBy(orderFn(orderColumn))
    .limit(pageSize)
    .offset(offset);

  const countRows = await db
    .select({ c: sql<number>`count(*)` })
    .from(files)
    .where(where);

  const items = rows.map((r) => toFileEntry(r.file, r.ownerName ?? 'unknown', r.ownerColor ?? '#8B8B9A'));
  const total = Number(countRows[0]?.c ?? 0);
  const hydrated = await hydrateSharedFlags(items);
  return { items: hydrated, total, page, pageSize };
}

async function getShareIdsForFiles(fileIds: string[]): Promise<Set<string>> {
  if (fileIds.length === 0) return new Set();
  const db = getDb();
  const rows = await db
    .select({ id: shares.targetId })
    .from(shares)
    .where(and(eq(shares.targetType, 'file'), eq(shares.isActive, true), inArray(shares.targetId, fileIds)));
  return new Set(rows.map((r) => r.id));
}

async function hydrateSharedFlags(entries: FileEntry[]): Promise<FileEntry[]> {
  if (entries.length === 0) return entries;
  const shared = await getShareIdsForFiles(entries.map((e) => e.id));
  return entries.map((e) => ({ ...e, isShared: shared.has(e.id) }));
}

export async function getFile(id: string): Promise<FileEntry> {
  const db = getDb();
  const rows = await db
    .select({ file: files, ownerName: users.username, ownerColor: users.avatarColor })
    .from(files)
    .leftJoin(users, eq(files.ownerId, users.id))
    .where(eq(files.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError('Файл не найден');
  const entry = toFileEntry(row.file, row.ownerName ?? 'unknown', row.ownerColor ?? '#8B8B9A');
  const [hydrated] = await hydrateSharedFlags([entry]);
  return hydrated;
}

export async function getFileRaw(id: string) {
  const db = getDb();
  const rows = await db.select().from(files).where(eq(files.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function createFileRecord(input: UploadedFileInput): Promise<FileEntry> {
  const db = getDb();
  const ext = (input.name.split('.').pop() ?? '').toLowerCase();
  const kind = classifyFile(input.name, input.mimeType);
  const id = nanoid();

  await db.insert(files).values({
    id,
    name: input.name,
    folderId: input.folderId,
    size: input.size,
    mimeType: input.mimeType,
    kind,
    extension: ext,
    hash: input.hash,
    storagePath: input.storagePath,
    refCount: 1,
    ownerId: input.ownerId,
    isNsfw: input.isNsfw ?? false,
    nsfwScore: input.nsfwScore,
    duration: input.duration,
    width: input.width,
    height: input.height,
    description: input.description,
    metadata: input.metadata,
  });

  return getFile(id);
}

export async function createFileVersion(input: {
  fileId: string;
  size: number;
  hash: string;
  storagePath: string;
  changeNote?: string;
  createdBy: string;
}) {
  const db = getDb();
  const latest = (await db.select().from(fileVersions).where(eq(fileVersions.fileId, input.fileId)).orderBy(desc(fileVersions.versionNumber)).limit(1))[0];
  const next = (latest?.versionNumber ?? 0) + 1;
  const id = nanoid();
  await db.insert(fileVersions).values({
    id,
    fileId: input.fileId,
    versionNumber: next,
    size: input.size,
    hash: input.hash,
    storagePath: input.storagePath,
    changeNote: input.changeNote,
    createdBy: input.createdBy,
  });
  await db
    .update(files)
    .set({
      size: input.size,
      hash: input.hash,
      storagePath: input.storagePath,
      versionNumber: next,
      parentFileId: input.fileId,
      updatedAt: new Date(),
    })
    .where(eq(files.id, input.fileId));
  return { id, versionNumber: next };
}

export async function listFileVersions(fileId: string) {
  const db = getDb();
  return db
    .select()
    .from(fileVersions)
    .where(eq(fileVersions.fileId, fileId))
    .orderBy(desc(fileVersions.versionNumber));
}

export async function renameFile(id: string, newName: string, userId: string, ip: string, userAgent: string) {
  const db = getDb();
  const f = await getFileRaw(id);
  if (!f) throw new NotFoundError('Файл не найден');
  if (f.isNsfw === undefined) throw new NotFoundError('Файл не найден');
  await db.update(files).set({ name: newName, updatedAt: new Date() }).where(eq(files.id, id));
  await logActivity({
    userId,
    action: 'rename',
    targetType: 'file',
    targetId: id,
    targetName: newName,
    metadata: { from: f.name, to: newName },
    ip,
    userAgent,
  });
  return getFile(id);
}

export async function toggleStar(id: string, userId: string, ip: string, userAgent: string) {
  const db = getDb();
  const f = await getFileRaw(id);
  if (!f) throw new NotFoundError();
  const next = !f.isStarred;
  await db.update(files).set({ isStarred: next, updatedAt: new Date() }).where(eq(files.id, id));
  await logActivity({
    userId,
    action: next ? 'star' : 'unstar',
    targetType: 'file',
    targetId: id,
    targetName: f.name,
    ip,
    userAgent,
  });
  return { isStarred: next };
}

export async function setDescription(id: string, description: string, userId: string, ip: string, userAgent: string) {
  const db = getDb();
  const f = await getFileRaw(id);
  if (!f) throw new NotFoundError();
  await db.update(files).set({ description, updatedAt: new Date() }).where(eq(files.id, id));
  await logActivity({
    userId,
    action: 'rename',
    targetType: 'file',
    targetId: id,
    targetName: f.name,
    metadata: { description_changed: true },
    ip,
    userAgent,
  });
  return getFile(id);
}

export async function moveFile(id: string, targetFolderId: string | null, userId: string, ip: string, userAgent: string) {
  const db = getDb();
  const f = await getFileRaw(id);
  if (!f) throw new NotFoundError();
  if (targetFolderId) {
    const folder = (await db.select().from(folders).where(eq(folders.id, targetFolderId)).limit(1))[0];
    if (!folder) throw new NotFoundError('Папка назначения не найдена');
  }
  await db.update(files).set({ folderId: targetFolderId, updatedAt: new Date() }).where(eq(files.id, id));
  await logActivity({
    userId,
    action: 'move',
    targetType: 'file',
    targetId: id,
    targetName: f.name,
    metadata: { from: f.folderId, to: targetFolderId },
    ip,
    userAgent,
  });
  return getFile(id);
}

export async function trashFile(id: string, userId: string, ip: string, userAgent: string) {
  const db = getDb();
  const f = await getFileRaw(id);
  if (!f) throw new NotFoundError();
  await db.update(files).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(files.id, id));
  await logActivity({
    userId,
    action: 'delete',
    targetType: 'file',
    targetId: id,
    targetName: f.name,
    ip,
    userAgent,
  });
  return { ok: true };
}

export async function restoreFile(id: string, userId: string, ip: string, userAgent: string) {
  const db = getDb();
  const f = await getFileRaw(id);
  if (!f) throw new NotFoundError();
  await db.update(files).set({ deletedAt: null, updatedAt: new Date() }).where(eq(files.id, id));
  await logActivity({
    userId,
    action: 'restore',
    targetType: 'file',
    targetId: id,
    targetName: f.name,
    ip,
    userAgent,
  });
  return getFile(id);
}

export async function purgeFile(id: string) {
  const db = getDb();
  const f = await getFileRaw(id);
  if (!f) throw new NotFoundError();
  // Drop ref count; if zero, unlink storage
  const nextRef = f.refCount - 1;
  if (nextRef <= 0) {
    const abs = joinStoragePath(f.storagePath);
    await safeUnlink(abs);
  } else {
    await db.update(files).set({ refCount: nextRef }).where(eq(files.id, id));
  }
  await db.delete(files).where(eq(files.id, id));
  return { ok: true };
}

export async function emptyTrash() {
  const db = getDb();
  const trashed = await db.select().from(files).where(isNotNull(files.deletedAt));
  for (const f of trashed) {
    if (f.refCount <= 1) {
      await safeUnlink(joinStoragePath(f.storagePath));
    }
  }
  await db.delete(files).where(isNotNull(files.deletedAt));
  return { purged: trashed.length };
}

export async function recordDownload(id: string) {
  const db = getDb();
  await db
    .update(files)
    .set({ downloadCount: sql`${files.downloadCount} + 1`, lastAccessedAt: new Date() })
    .where(eq(files.id, id));
}

export async function recordView(id: string) {
  const db = getDb();
  await db
    .update(files)
    .set({ viewCount: sql`${files.viewCount} + 1`, lastAccessedAt: new Date() })
    .where(eq(files.id, id));
}

export async function getDuplicates() {
  const db = getDb();
  const rows = await db
    .select({
      hash: files.hash,
      ids: sql<string>`GROUP_CONCAT(${files.id})`,
      names: sql<string>`GROUP_CONCAT(${files.name}, '||')`,
      sizes: sql<number>`MAX(${files.size})`,
      count: sql<number>`COUNT(*)`,
    })
    .from(files)
    .where(isNull(files.deletedAt))
    .groupBy(files.hash)
    .having(sql`COUNT(*) > 1`);

  return rows.map((r) => ({
    hash: r.hash,
    size: r.sizes,
    count: Number(r.count),
    ids: (r.ids ?? '').split(','),
    names: (r.names ?? '').split('||'),
  }));
}

export async function findDuplicateByHash(hash: string) {
  const db = getDb();
  const rows = await db.select().from(files).where(eq(files.hash, hash));
  return rows;
}

export async function bulkTrash(ids: string[], userId: string, ip: string, userAgent: string) {
  const db = getDb();
  if (ids.length === 0) return { ok: true, count: 0 };
  await db
    .update(files)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(inArray(files.id, ids), isNull(files.deletedAt)));
  await logActivity({
    userId,
    action: 'delete',
    targetType: 'file',
    targetId: null,
    metadata: { count: ids.length, ids },
    ip,
    userAgent,
  });
  return { ok: true, count: ids.length };
}

export async function bulkStar(ids: string[], starred: boolean, userId: string, ip: string, userAgent: string) {
  const db = getDb();
  if (ids.length === 0) return { ok: true };
  await db.update(files).set({ isStarred: starred, updatedAt: new Date() }).where(inArray(files.id, ids));
  await logActivity({
    userId,
    action: starred ? 'star' : 'unstar',
    targetType: 'file',
    targetId: null,
    metadata: { count: ids.length, ids },
    ip,
    userAgent,
  });
  return { ok: true };
}

export async function getStorageStats() {
  const db = getDb();
  const total = await db
    .select({ c: sql<number>`COUNT(*)`, s: sql<number>`COALESCE(SUM(${files.size}), 0)` })
    .from(files)
    .where(isNull(files.deletedAt));
  const byKind = await db
    .select({ kind: files.kind, count: sql<number>`COUNT(*)`, size: sql<number>`COALESCE(SUM(${files.size}), 0)` })
    .from(files)
    .where(isNull(files.deletedAt))
    .groupBy(files.kind);
  return {
    totalFiles: Number(total[0]?.c ?? 0),
    totalSize: Number(total[0]?.s ?? 0),
    byKind: byKind.map((b) => ({ kind: b.kind, count: Number(b.count), size: Number(b.size) })),
  };
}

export async function getTopFiles(sort: 'downloads' | 'views' = 'downloads', limit = 10) {
  const db = getDb();
  const col = sort === 'downloads' ? files.downloadCount : files.viewCount;
  const rows = await db
    .select()
    .from(files)
    .where(isNull(files.deletedAt))
    .orderBy(desc(col))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    size: r.size,
    downloadCount: r.downloadCount,
    viewCount: r.viewCount,
    kind: r.kind,
    thumbnailPath: r.thumbnailPath,
  }));
}

function toFileEntry(f: typeof files.$inferSelect, ownerName: string, ownerColor: string): FileEntry {
  let isShared = false;
  try {
    // lazy: don't await here to keep toFileEntry sync; just return false and let a separate hydration step set it.
    // In practice we expose this via getFile() which is awaited.
  } catch { /* ignore */ }
  return {
    id: f.id,
    name: f.name,
    folderId: f.folderId,
    folderPath: null,
    size: f.size,
    mimeType: f.mimeType,
    kind: f.kind,
    extension: f.extension,
    hash: f.hash,
    storagePath: f.storagePath,
    thumbnailPath: f.thumbnailPath,
    posterPath: f.posterPath,
    hlsPath: f.hlsPath,
    duration: f.duration,
    width: f.width,
    height: f.height,
    isNsfw: f.isNsfw,
    nsfwScore: f.nsfwScore ?? null,
    isStarred: f.isStarred,
    isShared,
    description: f.description,
    ownerId: f.ownerId,
    ownerName,
    ownerColor,
    downloadCount: f.downloadCount,
    viewCount: f.viewCount,
    versionNumber: f.versionNumber,
    isLatestVersion: true,
    metadata: f.metadata ?? null,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
    deletedAt: f.deletedAt ? f.deletedAt.toISOString() : null,
  };
}
