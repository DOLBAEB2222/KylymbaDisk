import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import multipart from '@fastify/multipart';
import { config } from '../config/index.js';
import {
  initChunkedUpload,
  writeChunk,
  finalizeChunkedUpload,
  cancelChunkedUpload,
  uploadSingle,
  getUploadState,
} from '../services/upload.service.js';
import { createFileRecord, recordDownload, recordView, getFile } from '../services/files.service.js';
import { logActivity } from '../services/activity.service.js';
import { detectMime } from '../services/mime.service.js';
import { enqueueMediaProcessing } from '../services/media.service.js';
import { BadRequestError, NotFoundError, PayloadTooLargeError } from '../lib/errors.js';
import { nanoid } from 'nanoid';

const InitBody = z.object({
  filename: z.string().min(1).max(255),
  size: z.coerce.number().int().min(0),
  mimeType: z.string().min(1).max(255).optional(),
  folderId: z.string().nullable().optional(),
  description: z.string().max(2000).optional(),
  changeNote: z.string().max(500).optional(),
});

const UploadLimiter = { config: { rateLimit: { max: config.rateLimit.uploadPerMin, timeWindow: '1 minute' } } };

export const uploadRoutes: FastifyPluginAsync = async (app) => {
  // Register a raw body parser for octet-stream chunks
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => {
    done(null, body);
  });

  await app.register(multipart, {
    limits: {
      fileSize: config.upload.maxFileSize,
      files: 1,
    },
    attachFieldsToBody: true,
  });

  // ---- CHUNKED UPLOAD ----
  // Step 1: Init
  app.post('/api/upload/init', UploadLimiter, async (req) => {
    const me = await app.requireAuth(req);
    const body = InitBody.parse(req.body);
    return initChunkedUpload({
      filename: body.filename,
      size: body.size,
      mimeType: body.mimeType ?? detectMime(body.filename),
      folderId: body.folderId ?? null,
      ownerId: me.id,
      description: body.description,
      changeNote: body.changeNote,
    });
  });

  // Step 2: Send chunks
  app.put('/api/upload/:id/chunk/:index', UploadLimiter, async (req) => {
    const me = await app.requireAuth(req);
    const { id, index } = req.params as { id: string; index: string };
    const chunkIndex = Number(index);
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
      throw new BadRequestError('Invalid chunk index');
    }

    const body = req.body;
    let buf: Buffer;
    if (Buffer.isBuffer(body)) {
      buf = body;
    } else if (body && typeof (body as any).on === 'function') {
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const piece of body as AsyncIterable<Buffer>) {
        const pieceBuf = Buffer.isBuffer(piece) ? piece : Buffer.from(piece);
        total += pieceBuf.length;
        if (total > config.upload.maxChunkSize) {
          throw new PayloadTooLargeError('Chunk больше максимального');
        }
        chunks.push(pieceBuf);
      }
      buf = Buffer.concat(chunks);
    } else {
      throw new BadRequestError('Empty body');
    }
    if (buf.length > config.upload.maxChunkSize) {
      throw new PayloadTooLargeError('Chunk больше максимального');
    }
    return writeChunk(id, chunkIndex, buf, me.id);
  });

  // Step 3: Finalize
  app.post('/api/upload/:id/finalize', UploadLimiter, async (req) => {
    const me = await app.requireAuth(req);
    const { id } = req.params as { id: string };
    const state = await getUploadState(id, me.id);
    if (!state) throw new NotFoundError('Upload session не найдена');
    const result = await finalizeChunkedUpload(id, me.id);
    const file = await createFileRecord({
      name: state.filename,
      folderId: state.folderId,
      storagePath: result.storagePath,
      size: result.size,
      hash: result.hash,
      mimeType: state.mimeType,
      ownerId: me.id,
      description: state.description,
    });
    enqueueMediaProcessing({
      fileId: file.id,
      storagePath: file.storagePath,
      mimeType: file.mimeType,
      kind: file.kind,
    });
    await logActivity({
      userId: me.id,
      action: 'upload',
      targetType: 'file',
      targetId: file.id,
      targetName: file.name,
      metadata: { size: result.size, chunked: true, dedup: result.isDuplicate },
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? 'unknown',
    });
    return { file, deduplicated: result.isDuplicate };
  });

  app.delete('/api/upload/:id', UploadLimiter, async (req) => {
    const me = await app.requireAuth(req);
    const { id } = req.params as { id: string };
    await cancelChunkedUpload(id, me.id);
    return { ok: true };
  });

  // ---- SINGLE (multipart) UPLOAD ----
  app.post('/api/upload', UploadLimiter, async (req) => {
    const me = await app.requireAuth(req);
    const data = await req.file({ limits: { fileSize: config.upload.maxFileSize } });
    if (!data) throw new BadRequestError('No file');
    const filename = data.filename ?? 'file';
    const mimeType = data.mimetype ?? detectMime(filename);
    const getField = (k: string): string | undefined => {
      const f = data.fields[k];
      if (!f) return undefined;
      if (Array.isArray(f)) return (f[0] as any)?.value;
      return (f as any).value;
    };
    const declaredSize = Number(getField('size') ?? '0');
    const folderId = getField('folderId') ?? null;
    const description = getField('description');
    const result = await uploadSingle(
      data.file,
      filename,
      mimeType,
      declaredSize || data.file.readableLength || 0,
      folderId,
      me.id,
      description,
    );
    const file = await createFileRecord({
      name: filename,
      folderId: folderId,
      storagePath: result.storagePath,
      size: result.size,
      hash: result.hash,
      mimeType,
      ownerId: me.id,
      description,
    });
    enqueueMediaProcessing({
      fileId: file.id,
      storagePath: file.storagePath,
      mimeType: file.mimeType,
      kind: file.kind,
    });
    await logActivity({
      userId: me.id,
      action: 'upload',
      targetType: 'file',
      targetId: file.id,
      targetName: file.name,
      metadata: { size: result.size, single: true, dedup: result.isDuplicate },
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? 'unknown',
    });
    return { file, deduplicated: result.isDuplicate };
  });
};

export const downloadRoutes: FastifyPluginAsync = async (app) => {
  // Download (with range, ETag/304)
  app.get('/api/files/:id/download', async (req, reply) => {
    const { id } = req.params as { id: string };
    const file = await getFile(id);
    await recordDownload(id);
    await logActivity({
      userId: req.user?.id ?? null,
      action: 'download',
      targetType: 'file',
      targetId: id,
      targetName: file.name,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? 'unknown',
    });
    return app.serveFile(req, reply, {
      relPath: file.storagePath,
      filename: file.name,
      mimeType: file.mimeType,
      disposition: 'attachment',
    });
  });

  // Inline preview streaming
  app.get('/api/files/:id/raw', async (req, reply) => {
    const { id } = req.params as { id: string };
    const file = await getFile(id);
    await recordView(id);
    await logActivity({
      userId: req.user?.id ?? null,
      action: 'view',
      targetType: 'file',
      targetId: id,
      targetName: file.name,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? 'unknown',
    });
    return app.serveFile(req, reply, {
      relPath: file.storagePath,
      filename: file.name,
      mimeType: file.mimeType,
      disposition: 'inline',
    });
  });

  // Thumbnail (already generated)
  app.get('/api/files/:id/thumbnail', async (req, reply) => {
    const { id } = req.params as { id: string };
    const file = await getFile(id);
    if (!file.thumbnailPath) {
      reply.code(404);
      return reply.send({ error: 'NO_THUMBNAIL' });
    }
    const ext = file.thumbnailPath.split('.').pop() ?? 'jpg';
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    return app.serveFile(req, reply, {
      relPath: file.thumbnailPath,
      filename: `${file.name}.${ext}`,
      mimeType: mime,
      disposition: 'inline',
    });
  });

  // Poster for video
  app.get('/api/files/:id/poster', async (req, reply) => {
    const { id } = req.params as { id: string };
    const file = await getFile(id);
    if (!file.posterPath) {
      reply.code(404);
      return reply.send({ error: 'NO_POSTER' });
    }
    return app.serveFile(req, reply, {
      relPath: file.posterPath,
      filename: `${file.name}.jpg`,
      mimeType: 'image/jpeg',
      disposition: 'inline',
    });
  });
};
