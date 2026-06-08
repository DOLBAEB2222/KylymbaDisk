import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { listArchive, extractZipEntry, type ArchiveListing } from '../services/archive.service.js';
import { getFile } from '../services/files.service.js';
import { joinStoragePath } from '../services/storage.service.js';
import { BadRequestError, NotFoundError, PayloadTooLargeError } from '../lib/errors.js';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { logger } from '../lib/logger.js';

const MAX_EXTRACT_SIZE = 100 * 1024 * 1024; // 100 MB per extracted file

export const previewRoutes: FastifyPluginAsync = async (app) => {
  // ---- Archive contents ----
  app.get('/api/files/:id/archive', async (req) => {
    const { id } = req.params as { id: string };
    const file = await getFile(id);
    if (file.kind !== 'archive') {
      throw new BadRequestError('Файл не является архивом');
    }
    const abs = joinStoragePath(file.storagePath);
    try {
      const listing = await listArchive(abs, file.extension);
      return { file: { id: file.id, name: file.name, size: file.size }, listing };
    } catch (err) {
      logger.warn({ err, fileId: id }, 'Failed to list archive');
      throw new BadRequestError('Не удалось прочитать архив');
    }
  });

  // ---- Extract single file from archive ----
  app.get('/api/files/:id/archive/extract', async (req, reply) => {
    const { id } = req.params as { id: string };
    const file = await getFile(id);
    if (file.kind !== 'archive') throw new BadRequestError('Не архив');
    const q = z.object({ path: z.string().min(1).max(2000) }).parse(req.query);
    const abs = joinStoragePath(file.storagePath);

    // Path traversal guard
    if (q.path.includes('..') || q.path.startsWith('/')) {
      throw new BadRequestError('Недопустимый путь в архиве');
    }

    if (file.extension === 'zip' || file.extension === 'jar' || file.extension === 'apk' || file.extension === 'epub') {
      const data = await extractZipEntry(abs, q.path);
      if (!data) throw new NotFoundError('Файл не найден в архиве');
      if (data.length > MAX_EXTRACT_SIZE) throw new PayloadTooLargeError();
      reply.header('Content-Type', 'application/octet-stream');
      reply.header('Content-Disposition', `attachment; filename="${encodeURIComponent(basename(q.path))}"`);
      return reply.send(data);
    }
    throw new BadRequestError('Извлечение поддерживается только для ZIP');
  });

  // ---- Text / code preview ----
  app.get('/api/files/:id/text', async (req, reply) => {
    const { id } = req.params as { id: string };
    const file = await getFile(id);
    const q = z.object({
      maxBytes: z.coerce.number().int().min(1024).max(5 * 1024 * 1024).optional().default(2 * 1024 * 1024),
      offset: z.coerce.number().int().min(0).optional().default(0),
    }).parse(req.query);
    const abs = joinStoragePath(file.storagePath);
    const st = await stat(abs);
    if (st.size > 50 * 1024 * 1024) {
      throw new PayloadTooLargeError('Файл слишком большой для текстового превью');
    }
    const fh = await import('node:fs/promises').then(m => m.open(abs, 'r'));
    try {
      const length = Math.min(q.maxBytes, st.size - q.offset);
      if (length <= 0) {
        return { content: '', totalSize: st.size, truncated: false, offset: 0 };
      }
      const buf = Buffer.alloc(length);
      await fh.read(buf, 0, length, q.offset);
      const content = buf.toString('utf-8');
      const lines = content.split('\n');
      return {
        content,
        totalSize: st.size,
        offset: q.offset,
        truncated: q.offset + length < st.size,
        lines: lines.length,
        bytesRead: length,
      };
    } finally {
      await fh.close();
    }
  });

  // ---- Raw bytes (for binary preview, e.g. base64) ----
  app.get('/api/files/:id/base64', async (req) => {
    const { id } = req.params as { id: string };
    const file = await getFile(id);
    const q = z.object({
      maxBytes: z.coerce.number().int().min(1024).max(2 * 1024 * 1024).optional().default(64 * 1024),
    }).parse(req.query);
    const abs = joinStoragePath(file.storagePath);
    const buf = await readFile(abs);
    const slice = buf.subarray(0, Math.min(q.maxBytes, buf.length));
    return {
      data: slice.toString('base64'),
      size: buf.length,
      truncated: buf.length > q.maxBytes,
    };
  });
};

function basename(p: string): string {
  const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return idx >= 0 ? p.slice(idx + 1) : p;
}
