import { and, asc, desc, eq, isNull, like, isNotNull, or, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { getDb } from '../db/client.js';
import { folders, files, users } from '../db/schema.js';
import { logActivity } from './activity.service.js';
import { BadRequestError, ConflictError, NotFoundError } from '../lib/errors.js';
import type { Folder } from '@kylymba/shared';

const RESERVED_NAMES = new Set(['.', '..', '/', '\\']);

export async function listFolders(parentId: string | null, includeTrashed = false) {
  const db = getDb();
  const conditions = [];
  if (includeTrashed) {
    conditions.push(isNotNull(folders.deletedAt));
  } else {
    conditions.push(isNull(folders.deletedAt));
  }
  if (parentId === null) {
    conditions.push(isNull(folders.parentId));
  } else {
    conditions.push(eq(folders.parentId, parentId));
  }
  const where = conditions.length === 1 ? conditions[0] : and(...conditions);
  const rows = await db
    .select({
      folder: folders,
      ownerName: users.username,
    })
    .from(folders)
    .leftJoin(users, eq(folders.ownerId, users.id))
    .where(where)
    .orderBy(asc(folders.name));
  return rows.map((r) => toFolder(r.folder, r.ownerName ?? 'unknown'));
}

export async function getFolder(id: string): Promise<Folder> {
  const db = getDb();
  const rows = await db
    .select({ folder: folders, ownerName: users.username })
    .from(folders)
    .leftJoin(users, eq(folders.ownerId, users.id))
    .where(eq(folders.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError('Папка не найдена');
  return toFolder(row.folder, row.ownerName ?? 'unknown');
}

export async function createFolder(input: {
  name: string;
  parentId: string | null;
  ownerId: string;
  color?: string;
  icon?: string;
  ip: string;
  userAgent: string;
}): Promise<Folder> {
  const name = input.name.trim();
  if (!name) throw new BadRequestError('Имя папки не может быть пустым');
  if (RESERVED_NAMES.has(name)) throw new BadRequestError('Недопустимое имя папки');
  if (name.length > 255) throw new BadRequestError('Имя папки слишком длинное');

  const db = getDb();
  // Compute path
  let path = '/' + name;
  if (input.parentId) {
    const parent = await getFolder(input.parentId);
    path = parent.path === '/' ? `/${name}` : `${parent.path}/${name}`;
  }

  // Check for duplicates in same parent
  const existing = await db
    .select()
    .from(folders)
    .where(
      and(
        input.parentId === null ? isNull(folders.parentId) : eq(folders.parentId, input.parentId),
        eq(folders.name, name),
        isNull(folders.deletedAt),
      ),
    )
    .limit(1);
  if (existing.length > 0) throw new ConflictError('Папка с таким именем уже существует');

  const id = nanoid();
  await db.insert(folders).values({
    id,
    name,
    parentId: input.parentId,
    path,
    color: input.color ?? '#A855F7',
    icon: input.icon ?? 'folder',
    ownerId: input.ownerId,
  });

  await logActivity({
    userId: input.ownerId,
    action: 'create_folder',
    targetType: 'folder',
    targetId: id,
    targetName: name,
    ip: input.ip,
    userAgent: input.userAgent,
  });

  return getFolder(id);
}

export async function renameFolder(id: string, newName: string, userId: string, ip: string, userAgent: string) {
  const name = newName.trim();
  if (!name) throw new BadRequestError('Имя папки не может быть пустым');
  if (RESERVED_NAMES.has(name)) throw new BadRequestError('Недопустимое имя');
  const db = getDb();
  const folder = await getFolder(id);
  const path = folder.path.replace(/[^/]+$/, name);
  await db
    .update(folders)
    .set({ name, path, updatedAt: new Date() })
    .where(eq(folders.id, id));
  // Update children paths (recursive)
  await updateChildrenPaths(id, folder.path, path);
  await logActivity({
    userId,
    action: 'rename',
    targetType: 'folder',
    targetId: id,
    targetName: name,
    metadata: { from: folder.name, to: name },
    ip,
    userAgent,
  });
  return getFolder(id);
}

async function updateChildrenPaths(parentId: string, oldParentPath: string, newParentPath: string) {
  const db = getDb();
  const children = await db.select().from(folders).where(eq(folders.parentId, parentId));
  for (const child of children) {
    const childNewPath = child.path.replace(oldParentPath, newParentPath);
    await db.update(folders).set({ path: childNewPath, updatedAt: new Date() }).where(eq(folders.id, child.id));
    await updateChildrenPaths(child.id, child.path, childNewPath);
  }
}

export async function moveFolder(id: string, targetParentId: string | null, userId: string, ip: string, userAgent: string) {
  if (id === targetParentId) throw new BadRequestError('Нельзя переместить папку в саму себя');
  const db = getDb();
  const folder = await getFolder(id);
  if (targetParentId) {
    // Check target is not a descendant of source
    if (targetParentId.startsWith(folder.path)) {
      throw new BadRequestError('Нельзя переместить папку в собственную подпапку');
    }
    const target = await getFolder(targetParentId);
    // Check name collision
    const dup = await db
      .select()
      .from(folders)
      .where(and(
        targetParentId === null ? isNull(folders.parentId) : eq(folders.parentId, targetParentId),
        eq(folders.name, folder.name),
        isNull(folders.deletedAt),
      ))
      .limit(1);
    if (dup.length > 0 && dup[0]!.id !== id) throw new ConflictError('В папке назначения уже есть папка с таким именем');
    const oldPath = folder.path;
    const newPath = target.path === '/' ? `/${folder.name}` : `${target.path}/${folder.name}`;
    await db.update(folders).set({ parentId: targetParentId, path: newPath, updatedAt: new Date() }).where(eq(folders.id, id));
    await updateChildrenPaths(id, oldPath, newPath);
  } else {
    const dup = await db
      .select()
      .from(folders)
      .where(and(isNull(folders.parentId), eq(folders.name, folder.name), isNull(folders.deletedAt)))
      .limit(1);
    if (dup.length > 0 && dup[0]!.id !== id) throw new ConflictError('В корне уже есть папка с таким именем');
    const oldPath = folder.path;
    const newPath = `/${folder.name}`;
    await db.update(folders).set({ parentId: null, path: newPath, updatedAt: new Date() }).where(eq(folders.id, id));
    await updateChildrenPaths(id, oldPath, newPath);
  }
  await logActivity({
    userId,
    action: 'move',
    targetType: 'folder',
    targetId: id,
    targetName: folder.name,
    metadata: { from: folder.parentId, to: targetParentId },
    ip,
    userAgent,
  });
  return getFolder(id);
}

export async function trashFolder(id: string, userId: string, ip: string, userAgent: string) {
  const db = getDb();
  const folder = await getFolder(id);
  const now = new Date();
  // Soft-delete this folder and all descendants
  const toTrash = await collectDescendants(id);
  for (const fid of [id, ...toTrash]) {
    await db.update(folders).set({ deletedAt: now, updatedAt: now }).where(eq(folders.id, fid));
    await db.update(files).set({ deletedAt: now, updatedAt: now }).where(eq(files.folderId, fid));
  }
  await logActivity({
    userId,
    action: 'delete',
    targetType: 'folder',
    targetId: id,
    targetName: folder.name,
    metadata: { cascade: toTrash.length },
    ip,
    userAgent,
  });
  return { ok: true, count: toTrash.length + 1 };
}

async function collectDescendants(parentId: string): Promise<string[]> {
  const db = getDb();
  const direct = await db.select({ id: folders.id }).from(folders).where(eq(folders.parentId, parentId));
  const result: string[] = [];
  for (const d of direct) {
    result.push(d.id);
    result.push(...(await collectDescendants(d.id)));
  }
  return result;
}

export async function getFolderTree() {
  const db = getDb();
  const rows = await db
    .select({
      id: folders.id,
      name: folders.name,
      parentId: folders.parentId,
      path: folders.path,
      color: folders.color,
      icon: folders.icon,
    })
    .from(folders)
    .where(isNull(folders.deletedAt))
    .orderBy(asc(folders.path));
  return rows;
}

function toFolder(f: typeof folders.$inferSelect, ownerName: string): Folder {
  return {
    id: f.id,
    name: f.name,
    parentId: f.parentId,
    path: f.path,
    color: f.color,
    icon: f.icon,
    ownerId: f.ownerId,
    ownerName,
    fileCount: 0,
    totalSize: 0,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  };
}
