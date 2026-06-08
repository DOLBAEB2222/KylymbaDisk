import { createWriteStream } from 'node:fs';
import { mkdir, stat, rename, unlink, open, realpath } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { createHash as createBlake3 } from 'blake3';
import { pipeline } from 'node:stream/promises';
import { eq, and, lt, gte } from 'drizzle-orm';
import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';
import { BadRequestError, NotFoundError, PayloadTooLargeError, ConflictError } from '../lib/errors.js';
import { joinStoragePath, hashToStoragePath, ensureDir, exists, safeUnlink, fileSize } from './storage.service.js';
import { getDb } from '../db/client.js';
import { uploadSessions, type UploadSession } from '../db/schema.js';
import { nanoid } from 'nanoid';

export interface ChunkedUploadInit {
  filename: string;
  size: number;
  mimeType: string;
  folderId: string | null;
  ownerId: string;
  description?: string;
  changeNote?: string;
}

export interface ChunkedUploadState {
  id: string;
  filename: string;
  size: number;
  mimeType: string;
  folderId: string | null;
  ownerId: string;
  description?: string;
  changeNote?: string;
  receivedBytes: number;
  receivedChunks: Set<number>;
  tmpPath: string;
  startedAt: number;
  lastActivityAt: number;
  finalized: boolean;
  cancelled: boolean;
}

const NANOID_RE = /^[A-Za-z0-9_-]{21}$/;
const STATE_TTL_MS = 24 * 60 * 60 * 1000;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
const STALE_PRUNE_THRESHOLD_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ACTIVE_SESSIONS_PER_USER = 32;

function parseReceivedChunks(raw: string): Set<number> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((n): n is number => Number.isInteger(n) && n >= 0));
  } catch {
    return new Set();
  }
}

function rowToState(row: UploadSession): ChunkedUploadState {
  const createdMs = row.createdAt instanceof Date ? row.createdAt.getTime() : Number(row.createdAt);
  const updatedMs = row.updatedAt instanceof Date ? row.updatedAt.getTime() : Number(row.updatedAt);
  return {
    id: row.id,
    filename: row.filename,
    size: row.size,
    mimeType: row.mimeType,
    folderId: row.folderId,
    ownerId: row.ownerId,
    description: row.description ?? undefined,
    changeNote: row.changeNote ?? undefined,
    receivedBytes: row.receivedBytes,
    receivedChunks: parseReceivedChunks(row.receivedChunks),
    tmpPath: row.tmpPath,
    startedAt: createdMs,
    lastActivityAt: updatedMs,
    finalized: row.status === 'finalized',
    cancelled: row.status === 'cancelled',
  };
}

/**
 * Defend against a tampered DB row pointing at a path outside the upload
 * tmp dir (e.g. admin SQL, future SQLi). `realpath` collapses symlinks so
 * an attacker who plants a symlink in tmp/ cannot escape the directory.
 */
async function assertInsideUploadTmp(path: string): Promise<string> {
  const root = resolve(config.upload.tmpDir);
  const realRoot = await realpath(root).catch(() => root);
  const real = await realpath(path).catch(() => path);
  if (real !== realRoot && !real.startsWith(realRoot + sep)) {
    throw new Error('Tmp path escapes upload directory');
  }
  return real;
}

interface SessionLock {
  prev: Promise<unknown>;
  release: () => void;
}

const sessionLocks = new Map<string, SessionLock>();

/**
 * Per-session FIFO chain. Serializes writeChunk/finalize/cancel for a given
 * upload id. Errors do NOT poison the chain — `release()` runs in `finally`
 * and the gate always resolves, so the next caller starts fresh.
 *
 * NOTE: This is in-process only. Behind PM2 cluster / k8s replicas, two
 * workers can still race the SELECT→UPDATE; a single-process deployment
 * (the default in dev/staging) is fully serialized. For multi-process
 * hardening, replace the UPDATE in writeChunk with a conditional
 * `UPDATE ... WHERE id = ? AND status = 'active'` and check rows-affected.
 */
async function withSessionLock<T>(uploadId: string, fn: () => Promise<T>): Promise<T> {
  const prior = sessionLocks.get(uploadId);
  let release: () => void = () => {};
  const gate = new Promise<void>((res) => { release = res; });
  const ourChain: Promise<unknown> = (prior ? prior.prev : Promise.resolve()).then(() => gate);
  const lock: SessionLock = { prev: ourChain, release };
  sessionLocks.set(uploadId, lock);
  try {
    if (prior) await prior.prev;
    return await fn();
  } finally {
    release();
    if (sessionLocks.get(uploadId) === lock) {
      sessionLocks.delete(uploadId);
    }
  }
}

let pruneTimer: NodeJS.Timeout | null = null;
let reapTimer: NodeJS.Timeout | null = null;

/**
 * Boot-time hook. Call once from the listen callback so stale rows from a
 * crashed process and orphan tmp files are reaped even before the first
 * upload comes in.
 */
export function startUploadMaintenance(): void {
  if (!pruneTimer) {
    pruneTimer = setInterval(() => { void pruneStale(); }, PRUNE_INTERVAL_MS);
    pruneTimer.unref();
  }
  if (!reapTimer) {
    const REAP_INTERVAL_MS = 6 * 60 * 60 * 1000;
    reapTimer = setInterval(() => { void reaperOrphanedTmpFiles(); }, REAP_INTERVAL_MS);
    reapTimer.unref();
  }
  // Kick off a single sweep on boot so the first 24h after restart is covered
  void pruneStale();
  void reaperOrphanedTmpFiles();
}

async function pruneStale(): Promise<void> {
  try {
    const db = getDb();
    const cutoff = new Date(Date.now() - STALE_PRUNE_THRESHOLD_MS);
    const stale = await db
      .select()
      .from(uploadSessions)
      .where(
        and(
          eq(uploadSessions.status, 'active'),
          lt(uploadSessions.updatedAt, cutoff),
        ),
      );
    let pruned = 0;
    for (const row of stale) {
      // Per-row lock avoids racing an in-flight writeChunk for the same id
      await withSessionLock(row.id, async () => {
        const current = await db.select().from(uploadSessions).where(eq(uploadSessions.id, row.id)).limit(1);
        const cur = current[0];
        if (!cur || cur.status !== 'active') return;
        const updatedMs = cur.updatedAt instanceof Date ? cur.updatedAt.getTime() : Number(cur.updatedAt);
        if (updatedMs >= cutoff.getTime()) return; // woke up recently — leave it
        const unlinked = await safeUnlink(cur.tmpPath).then(() => true).catch(() => false);
        if (!unlinked) {
          // Couldn't remove the file (EIO, EPERM, etc.) — keep the row so
          // a later sweep can try again, and the reaper has a known target.
          logger.warn({ id: cur.id, tmpPath: cur.tmpPath }, 'pruneStale: unlink failed, row kept');
          return;
        }
        await db.delete(uploadSessions).where(eq(uploadSessions.id, cur.id));
        pruned++;
      });
    }
    if (pruned > 0) {
      logger.info({ pruned }, 'Pruned stale upload sessions');
    }
  } catch (err) {
    logger.warn({ err }, 'pruneStale failed');
  }
}

export async function reaperOrphanedTmpFiles(): Promise<number> {
  await ensureDir(config.upload.tmpDir);
  const db = getDb();
  const allSessions = await db.select({ tmpPath: uploadSessions.tmpPath }).from(uploadSessions);
  const knownPaths = new Set(allSessions.map((s) => s.tmpPath));
  const { readdir } = await import('node:fs/promises');
  const entries = await readdir(config.upload.tmpDir).catch(() => [] as string[]);
  let reaped = 0;
  for (const name of entries) {
    // Both .upload (chunked tmp) and .part (single-upload tmp) can be left
    // behind by interrupted requests; both are safe to reap if no DB row
    // claims them.
    if (!name.endsWith('.upload') && !name.endsWith('.part')) continue;
    const fullPath = join(config.upload.tmpDir, name);
    if (knownPaths.has(fullPath)) continue;
    try {
      await realpath(fullPath);
    } catch {
      continue;
    }
    await safeUnlink(fullPath);
    reaped++;
  }
  if (reaped > 0) {
    logger.info({ reaped, dir: config.upload.tmpDir }, 'Reaped orphan upload tmp files');
  }
  return reaped;
}

export async function initChunkedUpload(input: ChunkedUploadInit): Promise<{ uploadId: string; chunkSize: number }> {
  // Validate size BEFORE doing any FS work so a bad request can't leak
  // empty tmp files into the upload directory.
  if (!Number.isFinite(input.size) || input.size < 0) {
    throw new BadRequestError('Некорректный размер файла');
  }
  if (input.size > config.upload.maxFileSize) {
    throw new PayloadTooLargeError(`Файл больше ${config.upload.maxFileSize} байт`);
  }
  if (input.size === 0) {
    throw new BadRequestError('Chunked upload для пустого файла не поддерживается; используйте multipart /api/upload');
  }

  const db = getDb();
  const cutoff = new Date(Date.now() - 5 * 60 * 1000);
  const recent = await db
    .select({ id: uploadSessions.id })
    .from(uploadSessions)
    .where(
      and(
        eq(uploadSessions.ownerId, input.ownerId),
        eq(uploadSessions.status, 'active'),
        gte(uploadSessions.updatedAt, cutoff),
      ),
    );
  if (recent.length >= MAX_ACTIVE_SESSIONS_PER_USER) {
    throw new ConflictError(`Слишком много активных загрузок (max ${MAX_ACTIVE_SESSIONS_PER_USER}). Завершите или отмените текущие.`);
  }

  await ensureDir(config.upload.tmpDir);
  const id = nanoid();
  const tmpPath = join(config.upload.tmpDir, `${id}.upload`);
  let fh: Awaited<ReturnType<typeof open>> | null = null;
  try {
    fh = await open(tmpPath, 'w');
    await fh.truncate(input.size);
    await fh.close();
    fh = null;
    await db.insert(uploadSessions).values({
      id,
      ownerId: input.ownerId,
      filename: input.filename,
      size: input.size,
      mimeType: input.mimeType,
      folderId: input.folderId,
      description: input.description ?? null,
      changeNote: input.changeNote ?? null,
      tmpPath,
      receivedBytes: 0,
      receivedChunks: '[]',
      status: 'active',
    });
  } catch (err) {
    if (fh) { try { await fh.close(); } catch { /* ignore */ } }
    await safeUnlink(tmpPath).catch(() => {});
    throw err;
  }
  return { uploadId: id, chunkSize: config.upload.maxChunkSize };
}

export async function writeChunk(
  uploadId: string,
  chunkIndex: number,
  data: Buffer,
  ownerId: string,
): Promise<{ received: number; total: number }> {
  if (!NANOID_RE.test(uploadId)) throw new BadRequestError('Invalid upload id');
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
    throw new BadRequestError('Invalid chunk index');
  }
  if (data.length === 0) {
    throw new BadRequestError('Empty chunk');
  }
  return withSessionLock(uploadId, async () => {
    const db = getDb();
    const rows = await db.select().from(uploadSessions).where(eq(uploadSessions.id, uploadId)).limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundError('Upload session не найдена');
    if (row.ownerId !== ownerId) throw new NotFoundError('Upload session не найдена');
    if (row.status === 'finalized') throw new ConflictError('Upload уже завершён');
    if (row.status === 'cancelled') throw new ConflictError('Upload отменён');

    const state = rowToState(row);
    const now = new Date();

    if (state.receivedChunks.has(chunkIndex)) {
      // Idempotent: still bump updatedAt so a stalled client near the
      // 30-day prune boundary doesn't get reaped mid-resume.
      await db
        .update(uploadSessions)
        .set({ updatedAt: now })
        .where(eq(uploadSessions.id, uploadId));
      return { received: state.receivedBytes, total: state.size };
    }

    const offset = chunkIndex * config.upload.maxChunkSize;
    if (offset + data.length > state.size) {
      throw new PayloadTooLargeError('Chunk выходит за пределы файла');
    }
    const expectedLen = Math.min(config.upload.maxChunkSize, state.size - offset);
    if (data.length !== expectedLen) {
      throw new BadRequestError(
        `Chunk size mismatch: expected ${expectedLen} bytes at offset ${offset}, got ${data.length}`,
      );
    }

    const safePath = await assertInsideUploadTmp(state.tmpPath);
    const fh = await open(safePath, 'r+');
    try {
      await fh.write(data, 0, data.length, offset);
    } finally {
      await fh.close();
    }
    const nextSet = new Set(state.receivedChunks);
    nextSet.add(chunkIndex);
    const nextBytes = state.receivedBytes + data.length;
    await db
      .update(uploadSessions)
      .set({
        receivedBytes: nextBytes,
        receivedChunks: JSON.stringify([...nextSet].sort((a, b) => a - b)),
        updatedAt: now,
      })
      .where(eq(uploadSessions.id, uploadId));
    return { received: nextBytes, total: state.size };
  });
}

export async function getUploadState(uploadId: string, ownerId?: string): Promise<ChunkedUploadState | null> {
  if (!NANOID_RE.test(uploadId)) return null;
  const db = getDb();
  const rows = await db.select().from(uploadSessions).where(eq(uploadSessions.id, uploadId)).limit(1);
  const row = rows[0];
  if (!row) return null;
  if (ownerId && row.ownerId !== ownerId) return null;
  return rowToState(row);
}

export async function cancelChunkedUpload(uploadId: string, ownerId: string): Promise<void> {
  if (!NANOID_RE.test(uploadId)) return;
  await withSessionLock(uploadId, async () => {
    const db = getDb();
    const rows = await db.select().from(uploadSessions).where(eq(uploadSessions.id, uploadId)).limit(1);
    const row = rows[0];
    if (!row) return;
    if (row.ownerId !== ownerId) return;
    await safeUnlink(row.tmpPath).catch((err) => {
      logger.warn({ err, id: uploadId }, 'cancelChunkedUpload: unlink failed');
    });
    await db.delete(uploadSessions).where(eq(uploadSessions.id, uploadId));
  });
}

/**
 * Single-request upload (multipart). Hashes the file in a single pass.
 */
export async function uploadSingle(
  stream: NodeJS.ReadableStream,
  filename: string,
  mimeType: string,
  size: number,
  folderId: string | null,
  ownerId: string,
  description?: string,
): Promise<{ hash: string; size: number; storagePath: string; isDuplicate: boolean }> {
  if (size > config.upload.maxFileSize) {
    throw new PayloadTooLargeError(`Файл больше ${config.upload.maxFileSize} байт`);
  }
  await ensureDir(config.upload.tmpDir);
  const tmpName = nanoid() + '.part';
  const tmpPath = join(config.upload.tmpDir, tmpName);
  const hasher = createBlake3();
  let written = 0;
  const out = createWriteStream(tmpPath);
  const sink = new (await import('node:stream')).Writable({
    write(chunk: any, _enc, cb) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      hasher.update(buf);
      written += buf.length;
      if (written > config.upload.maxFileSize) {
        cb(new PayloadTooLargeError('Файл превысил лимит во время загрузки'));
        return;
      }
      out.write(buf, cb);
    },
  });
  try {
    await pipeline(stream, sink);
    await new Promise<void>((res, rej) => out.end((err: Error | null | undefined) => (err ? rej(err) : res())));
  } catch (err) {
    // Make sure the WriteStream is closed AND the partial tmp file is
    // removed; otherwise we leak both the FD and the bytes on disk.
    if (!out.destroyed) out.destroy();
    await safeUnlink(tmpPath).catch(() => {});
    throw err;
  }
  const hash = hasher.digest('hex');
  const { storagePath, isDuplicate } = await finalizeUpload(tmpPath, hash, written);
  return { hash, size: written, storagePath, isDuplicate };
}

/**
 * Hash the temp file of a chunked upload and move to its final destination.
 * The hash MUST be computed sequentially over the assembled bytes — BLAKE3's
 * `update(buf, offset)` is tree-mode and would produce a different digest.
 * We stream the file through a Transform with a 1 MiB highWaterMark so the
 * disk read keeps the hasher saturated (≈600 MB/s on native blake3).
 */
export async function finalizeChunkedUpload(uploadId: string, ownerId: string): Promise<{ hash: string; size: number; storagePath: string; isDuplicate: boolean }> {
  if (!NANOID_RE.test(uploadId)) throw new BadRequestError('Invalid upload id');
  return withSessionLock(uploadId, async () => {
    const db = getDb();
    const rows = await db.select().from(uploadSessions).where(eq(uploadSessions.id, uploadId)).limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundError('Upload session не найдена');
    if (row.ownerId !== ownerId) throw new NotFoundError('Upload session не найдена');
    if (row.status === 'finalized') throw new ConflictError('Уже финализирован');
    if (row.status === 'cancelled') throw new ConflictError('Upload отменён');
    if (row.receivedBytes !== row.size) {
      throw new BadRequestError(`Не все чанки получены (${row.receivedBytes}/${row.size})`);
    }
    const safePath = await assertInsideUploadTmp(row.tmpPath);
    const { hash, size } = await hashFile(safePath);
    if (size !== row.size) {
      throw new BadRequestError('Собранный файл не соответствует заявленному размеру');
    }
    const result = await finalizeUpload(safePath, hash, size);
    await db.delete(uploadSessions).where(eq(uploadSessions.id, uploadId));
    return { hash, size, ...result };
  });
}

async function hashFile(path: string): Promise<{ hash: string; size: number }> {
  const { createReadStream } = await import('node:fs');
  const { Transform } = await import('node:stream');
  return new Promise((resolveP, rejectP) => {
    const hasher = createBlake3();
    let size = 0;
    const sink = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        hasher.update(chunk);
        size += chunk.length;
        cb();
      },
    });
    const stream = createReadStream(path, { highWaterMark: 1024 * 1024 });
    stream.on('error', rejectP);
    sink.on('error', rejectP);
    sink.on('finish', () => resolveP({ hash: hasher.digest('hex'), size }));
    stream.pipe(sink);
  });
}

async function finalizeUpload(
  tmpPath: string,
  hash: string,
  size: number,
): Promise<{ storagePath: string; isDuplicate: boolean }> {
  if (size > config.upload.maxFileSize) {
    await safeUnlink(tmpPath);
    throw new PayloadTooLargeError(`Файл больше ${config.upload.maxFileSize} байт`);
  }
  const relPath = hashToStoragePath(hash);
  const finalPath = joinStoragePath(relPath);
  if (await exists(finalPath)) {
    await safeUnlink(tmpPath);
    return { storagePath: relPath, isDuplicate: true };
  }
  await ensureDir(dirname(finalPath));
  await rename(tmpPath, finalPath);
  return { storagePath: relPath, isDuplicate: false };
}
