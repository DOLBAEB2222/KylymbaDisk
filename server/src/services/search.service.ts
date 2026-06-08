import { and, eq, isNull, like, or, sql } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { files, folders, users } from '../db/schema.js';
import type { SearchResult, FileEntry, Folder, FileKind } from '@kylymba/shared';

export interface SearchParams {
  q: string;
  kinds?: FileKind[];
  minSize?: number;
  maxSize?: number;
  ownerId?: string;
  starred?: boolean;
  limit?: number;
}

export async function searchFiles(params: SearchParams): Promise<SearchResult> {
  const start = Date.now();
  const db = getDb();
  const q = params.q.trim();
  if (q.length < 2) {
    return { files: [], folders: [], totalFiles: 0, totalFolders: 0, took: Date.now() - start };
  }

  // FTS5 query
  const ftsQuery = q
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}_-]/gu, ''))
    .filter(Boolean)
    .map((w) => `${w}*`)
    .join(' ');

  const conditions: any[] = [isNull(files.deletedAt)];
  if (params.kinds && params.kinds.length > 0) {
    conditions.push(or(...params.kinds.map((k) => eq(files.kind, k))));
  }
  if (params.minSize !== undefined) conditions.push(sql`${files.size} >= ${params.minSize}`);
  if (params.maxSize !== undefined) conditions.push(sql`${files.size} <= ${params.maxSize}`);
  if (params.ownerId) conditions.push(eq(files.ownerId, params.ownerId));
  if (params.starred !== undefined) conditions.push(eq(files.isStarred, params.starred));

  const where = conditions.length === 1 ? conditions[0] : and(...conditions);

  // Files via FTS5
  const ftsRows = await db.all<{ id: string; rank: number }>(sql`
    SELECT f.id, rank
    FROM files_fts fts
    JOIN files f ON f.rowid = fts.rowid
    WHERE files_fts MATCH ${ftsQuery}
      AND f.deleted_at IS NULL
    ORDER BY rank
    LIMIT ${params.limit ?? 100}
  `);

  const ids = ftsRows.map((r) => r.id);
  if (ids.length === 0) {
    return { files: [], folders: [], totalFiles: 0, totalFolders: 0, took: Date.now() - start };
  }

  const fileRows = await db
    .select({ file: files, ownerName: users.username, ownerColor: users.avatarColor })
    .from(files)
    .leftJoin(users, eq(files.ownerId, users.id))
    .where(and(sql`${files.id} IN ${ids}`, where))
    .limit(params.limit ?? 100);

  const fileEntries: FileEntry[] = fileRows.map((r) => ({
    id: r.file.id,
    name: r.file.name,
    folderId: r.file.folderId,
    folderPath: null,
    size: r.file.size,
    mimeType: r.file.mimeType,
    kind: r.file.kind,
    extension: r.file.extension,
    hash: r.file.hash,
    storagePath: r.file.storagePath,
    thumbnailPath: r.file.thumbnailPath,
    posterPath: r.file.posterPath,
    hlsPath: r.file.hlsPath,
    duration: r.file.duration,
    width: r.file.width,
    height: r.file.height,
    isNsfw: r.file.isNsfw,
    nsfwScore: r.file.nsfwScore,
    isStarred: r.file.isStarred,
    isShared: false,
    description: r.file.description,
    ownerId: r.file.ownerId,
    ownerName: r.ownerName ?? 'unknown',
    ownerColor: r.ownerColor,
    downloadCount: r.file.downloadCount,
    viewCount: r.file.viewCount,
    versionNumber: r.file.versionNumber,
    isLatestVersion: true,
    metadata: r.file.metadata ?? null,
    createdAt: r.file.createdAt.toISOString(),
    updatedAt: r.file.updatedAt.toISOString(),
    deletedAt: r.file.deletedAt ? r.file.deletedAt.toISOString() : null,
  }));

  // Folder search (LIKE)
  const folderRows = await db
    .select()
    .from(folders)
    .where(and(isNull(folders.deletedAt), like(sql`lower(${folders.name})`, `%${q.toLowerCase()}%`)))
    .limit(50);
  const folderEntries: Folder[] = folderRows.map((f) => ({
    id: f.id,
    name: f.name,
    parentId: f.parentId,
    path: f.path,
    color: f.color,
    icon: f.icon,
    ownerId: f.ownerId,
    ownerName: 'unknown',
    fileCount: 0,
    totalSize: 0,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  }));

  return {
    files: fileEntries,
    folders: folderEntries,
    totalFiles: fileEntries.length,
    totalFolders: folderEntries.length,
    took: Date.now() - start,
  };
}
