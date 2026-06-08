import crypto from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, stat, unlink, realpath, access, constants } from 'node:fs/promises';
import { dirname, join, resolve, sep, basename } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createHash } from 'node:crypto';
import { createHash as createBlake3 } from 'blake3';
import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';
import { BadRequestError, NotFoundError, PayloadTooLargeError } from '../lib/errors.js';

const HEX = 16;
const PATH_SEG = 2;
const HASH_PREFIX_LEN = 4;
const TMP_SUFFIX = '.part';

export class SafePathError extends BadRequestError {
  constructor(msg: string) {
    super('Недопустимый путь');
  }
}

/**
 * Convert a content hash (BLAKE3 hex) into a safe storage path.
 * Layout: <root>/<aa>/<bb>/<fullhash>
 * Sharding limits the number of entries per directory.
 */
export function hashToStoragePath(hash: string): string {
  if (!/^[a-f0-9]+$/i.test(hash)) throw new SafePathError('Bad hash');
  const a = hash.slice(0, 2);
  const b = hash.slice(2, 4);
  return join(a, b, hash);
}

export function joinStoragePath(...parts: string[]): string {
  const root = resolve(config.storage.path);
  const target = resolve(join(root, ...parts));
  if (!target.startsWith(root + sep) && target !== root) {
    throw new SafePathError('Path traversal detected');
  }
  return target;
}

/**
 * Ensure a path stays inside the storage root after symlink resolution.
 */
export async function assertInsideStorage(path: string): Promise<string> {
  const root = resolve(config.storage.path);
  const realRoot = await realpath(root).catch(() => root);
  const real = await realpath(path).catch(() => path);
  if (!real.startsWith(realRoot + sep) && real !== realRoot) {
    throw new SafePathError('Symlink escape detected');
  }
  return real;
}

export async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

export async function exists(path: string): Promise<boolean> {
  try {
    await access(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export async function fileSize(path: string): Promise<number> {
  return (await stat(path)).size;
}

export async function safeUnlink(path: string): Promise<void> {
  try {
    await unlink(path);
  } catch (err: any) {
    if (err.code !== 'ENOENT') throw err;
  }
}

/**
 * Streaming BLAKE3 hasher. Returns the final hash and total bytes.
 */
export async function hashStream(src: NodeJS.ReadableStream): Promise<{ hash: string; size: number }> {
  return new Promise((resolveP, rejectP) => {
    let size = 0;
    const hasher = createBlake3();
    src.on('data', (chunk: Buffer) => {
      hasher.update(chunk);
      size += chunk.length;
    });
    src.on('end', () => resolveP({ hash: hasher.digest('hex'), size }));
    src.on('error', rejectP);
  });
}

export async function hashFile(path: string): Promise<{ hash: string; size: number }> {
  return hashStream(createReadStream(path));
}

export async function sha256File(path: string): Promise<string> {
  return new Promise((resolveP, rejectP) => {
    const h = createHash('sha256');
    const s = createReadStream(path);
    s.on('data', (c) => h.update(c));
    s.on('end', () => resolveP(h.digest('hex')));
    s.on('error', rejectP);
  });
}

/**
 * Atomically move a temp file into its final storage path.
 * If a file with the same hash already exists, the temp file is deleted and the existing path returned.
 */
export async function finalizeUpload(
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

/**
 * Open a streaming read of a stored file. Optionally start at `start` byte.
 */
export function openReadStream(relPath: string, opts?: { start?: number; end?: number }) {
  const abs = joinStoragePath(relPath);
  return createReadStream(abs, opts);
}

export async function moveToTmp(src: NodeJS.ReadableStream, suffix = TMP_SUFFIX): Promise<{ tmpPath: string; size: number }> {
  await ensureDir(config.upload.tmpDir);
  const name = crypto.randomBytes(16).toString('hex') + suffix;
  const tmpPath = join(config.upload.tmpDir, name);
  let size = 0;
  const hasher = createBlake3();
  const out = createWriteStream(tmpPath);
  src.on('data', (chunk: Buffer) => {
    hasher.update(chunk);
    size += chunk.length;
  });
  await pipeline(src, out);
  return { tmpPath, size };
}

export function safeFilename(name: string): string {
  return name
    .replace(/[\x00-\x1F\x7F]/g, '_')
    .replace(/[\\/]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 255) || 'file';
}

export function encodeContentDisposition(filename: string, disposition: 'inline' | 'attachment' = 'attachment'): string {
  const cleaned = safeFilename(filename);
  const encoded = encodeURIComponent(cleaned).replace(/['()]/g, escape).replace(/\*/g, '%2A');
  return `${disposition}; filename="${cleaned.replace(/"/g, '\\"')}"; filename*=UTF-8''${encoded}`;
}

/**
 * Iterate over all mount points of a path by walking up its parents.
 * Used by DiskProbe to detect cross-filesystem usage.
 */
export function allMountPoints(): Promise<Array<{ mount: string; total: number; used: number; free: number; fstype: string }>> {
  // Implemented in disk-probe.service.ts; this is just a stub for the
  // public API surface.
  return Promise.resolve([]);
}

export function getStorageRoot(): string {
  return resolve(config.storage.path);
}

export function getTempDir(): string {
  return resolve(config.upload.tmpDir);
}

export function getThumbnailsDir(): string {
  return resolve(config.media.thumbnailsDir);
}

export function getTmpUploadPath(uploadId: string): string {
  return join(getTempDir(), `${uploadId}${TMP_SUFFIX}`);
}

export { basename };
