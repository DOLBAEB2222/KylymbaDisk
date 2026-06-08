import yauzl from 'yauzl';
import { createReadStream, ReadStream } from 'node:fs';
import { stat, readFile, opendir } from 'node:fs/promises';
import { join, basename, extname } from 'node:path';
import { Readable } from 'node:stream';
import * as tarStream from 'tar';
import { joinStoragePath } from './storage.service.js';
import { logger } from '../lib/logger.js';

export interface ArchiveEntry {
  path: string;
  name: string;
  size: number;
  compressedSize?: number;
  isDir: boolean;
  crc32?: number;
  lastModified?: string;
}

export interface ArchiveListing {
  format: 'zip' | 'tar' | 'tgz' | 'tbz2' | 'txz' | 'gz' | 'bz2' | 'xz' | '7z' | 'rar' | 'unknown';
  totalEntries: number;
  totalSize: number;
  entries: ArchiveEntry[];
  truncated: boolean;
  notes?: string[];
}

const MAX_ENTRIES = 5000;

export async function listZip(absPath: string): Promise<ArchiveListing> {
  return new Promise((resolve, reject) => {
    yauzl.open(absPath, { lazyEntries: true, autoClose: false }, (err, zip) => {
      if (err) {
        reject(err);
        return;
      }
      if (!zip) {
        reject(new Error('Failed to open zip'));
        return;
      }
      const entries: ArchiveEntry[] = [];
      let totalSize = 0;
      let truncated = false;
      zip.on('entry', (entry) => {
        if (entries.length >= MAX_ENTRIES) {
          truncated = true;
          zip.close();
          return;
        }
        const isDir = entry.fileName.endsWith('/');
        totalSize += entry.uncompressedSize;
        entries.push({
          path: entry.fileName,
          name: basename(entry.fileName),
          size: entry.uncompressedSize,
          compressedSize: entry.compressedSize,
          isDir,
          crc32: typeof entry.crc32 === 'number' ? entry.crc32 : undefined,
          lastModified: entry.mtime ? new Date(
            entry.mtime.getTime ? entry.mtime.getTime() : 0,
          ).toISOString() : undefined,
        });
        zip.readEntry();
      });
      zip.on('end', () => {
        resolve({
          format: 'zip',
          totalEntries: entries.length,
          totalSize,
          entries,
          truncated,
        });
      });
      zip.on('error', reject);
      zip.readEntry();
    });
  });
}

export async function listTar(absPath: string, compression: 'none' | 'gz' | 'bz2' | 'xz' = 'none'): Promise<ArchiveListing> {
  return new Promise((resolve, reject) => {
    const entries: ArchiveEntry[] = [];
    let totalSize = 0;
    let truncated = false;
    const parser = tarStream.t({
      gzip: compression === 'gz',
      bzip2: compression === 'bz2',
      // xz is supported via tar-stream too
    } as any);
    const fileStream = createReadStream(absPath);
    parser.on('entry', (entry) => {
      if (entries.length >= MAX_ENTRIES) {
        truncated = true;
        parser.end();
        return;
      }
      const isDir = entry.type === 'Directory';
      const size = entry.size ?? 0;
      totalSize += size;
      entries.push({
        path: entry.path,
        name: basename(entry.path),
        size,
        isDir,
        lastModified: entry.mtime ? new Date(entry.mtime.getTime()).toISOString() : undefined,
      });
      entry.resume();
    });
    parser.on('end', () => {
      resolve({ format: compression === 'none' ? 'tar' : `t${compression}` as any, totalEntries: entries.length, totalSize, entries, truncated });
    });
    parser.on('error', reject);
    fileStream.pipe(parser);
  });
}

export async function listArchive(absPath: string, hint?: string): Promise<ArchiveListing> {
  const ext = (hint ?? extname(absPath)).toLowerCase().replace('.', '');
  if (ext === 'zip' || ext === 'jar' || ext === 'apk' || ext === 'epub') {
    return listZip(absPath);
  }
  if (ext === 'tar') {
    return listTar(absPath, 'none');
  }
  if (ext === 'tgz' || ext === 'gz' || ext === 'gzip') {
    // Try tar.gz first
    try {
      return await listTar(absPath, 'gz');
    } catch {
      // Maybe it's a single gzipped file
      const s = await stat(absPath);
      return {
        format: 'gz',
        totalEntries: 1,
        totalSize: s.size,
        entries: [{ path: basename(absPath, '.gz'), name: basename(absPath, '.gz'), size: 0, isDir: false }],
        truncated: false,
        notes: ['Single gzip file (no internal listing available without decompression)'],
      };
    }
  }
  if (ext === 'tbz2' || ext === 'bz2') {
    try {
      return await listTar(absPath, 'bz2');
    } catch {
      const s = await stat(absPath);
      return {
        format: 'bz2',
        totalEntries: 1,
        totalSize: s.size,
        entries: [{ path: basename(absPath, '.bz2'), name: basename(absPath, '.bz2'), size: 0, isDir: false }],
        truncated: false,
        notes: ['Single bzip2 file'],
      };
    }
  }
  if (ext === 'txz' || ext === 'xz') {
    try {
      return await listTar(absPath, 'xz');
    } catch {
      const s = await stat(absPath);
      return {
        format: 'xz',
        totalEntries: 1,
        totalSize: s.size,
        entries: [{ path: basename(absPath, '.xz'), name: basename(absPath, '.xz'), size: 0, isDir: false }],
        truncated: false,
        notes: ['Single xz file'],
      };
    }
  }
  if (ext === 'rar' || ext === '7z') {
    return {
      format: ext as any,
      totalEntries: 0,
      totalSize: 0,
      entries: [],
      truncated: false,
      notes: [`Listing for .${ext} requires native binaries (unrar/7z) — install them and use CLI tools. Server-side listing not supported in this build.`],
    };
  }
  return {
    format: 'unknown',
    totalEntries: 0,
    totalSize: 0,
    entries: [],
    truncated: false,
    notes: ['Unknown archive format'],
  };
}

export async function extractZipEntry(absPath: string, entryName: string): Promise<Buffer | null> {
  return new Promise((resolveP, rejectP) => {
    yauzl.open(absPath, { lazyEntries: true, autoClose: false }, (err, zip) => {
      if (err) {
        rejectP(err);
        return;
      }
      if (!zip) {
        rejectP(new Error('Failed to open zip'));
        return;
      }
      let found = false;
      const tryNext = () => {
        if (found) return;
        zip.readEntry();
      };
      zip.on('entry', (entry) => {
        if (entry.fileName === entryName) {
          found = true;
          zip.openReadStream(entry, (err2, stream) => {
            if (err2) {
              rejectP(err2);
              return;
            }
            const chunks: Buffer[] = [];
            stream.on('data', (c) => chunks.push(c));
            stream.on('end', () => {
              zip.close();
              resolveP(Buffer.concat(chunks));
            });
            stream.on('error', rejectP);
          });
        } else {
          tryNext();
        }
      });
      zip.on('end', () => {
        if (!found) {
          zip.close();
          resolveP(null);
        }
      });
      zip.on('error', rejectP);
      tryNext();
    });
  });
}
