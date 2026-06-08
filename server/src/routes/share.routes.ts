import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { createReadStream, statSync } from 'node:fs';
import { config } from '../config/index.js';
import {
  createShare,
  listSharesForTarget,
  revokeShare,
  getShareByToken,
  recordShareVisit,
  recordShareDownload,
  getFileForShare,
} from '../services/share.service.js';
import { logActivity } from '../services/activity.service.js';
import { NotFoundError, UnauthorizedError } from '../lib/errors.js';

const createSchema = z.object({
  password: z.string().min(1).max(128).optional(),
  expiresAt: z.string().nullable().optional(),
  maxDownloads: z.number().int().positive().max(10000).optional(),
  allowDownload: z.boolean().optional(),
  allowPreview: z.boolean().optional(),
});

export const shareRoutes: FastifyPluginAsync = async (app) => {
  // Authenticated routes
  app.get('/api/files/:id/shares', async (req) => {
    const me = await app.requireAuth(req);
    const { id } = req.params as { id: string };
    return listSharesForTarget('file', id);
  });

  app.post('/api/files/:id/shares', async (req, reply) => {
    const me = await app.requireAuth(req);
    const { id } = req.params as { id: string };
    const body = createSchema.parse(req.body ?? {});
    const share = await createShare(me.id, {
      targetType: 'file',
      targetId: id,
      ...body,
    });
    reply.code(201);
    return share;
  });

  app.delete('/api/shares/:id', async (req) => {
    const me = await app.requireAuth(req);
    const { id } = req.params as { id: string };
    return revokeShare(me.id, id);
  });

  // Public share endpoints (no auth)
  app.get('/api/public/share/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const password = req.headers['x-share-password'] as string | undefined;
    const share = await getShareByToken(token, password);
    await recordShareVisit(share.id);
    const file = await getFileForShare(share);
    return {
      file: {
        id: file.id,
        name: file.name,
        size: file.size,
        mimeType: file.mimeType,
        kind: file.kind,
        hasThumbnail: !!file.thumbnailPath,
        hasPoster: !!file.posterPath,
      },
      allowDownload: share.allowDownload,
      allowPreview: share.allowPreview,
      hasPassword: !!share.passwordHash,
      expiresAt: share.expiresAt,
      revoked: !share.isActive,
      visitCount: share.visitCount,
    };
  });

  app.get('/api/public/share/:token/file', async (req, reply) => {
    const { token } = req.params as { token: string };
    const password = req.headers['x-share-password'] as string | undefined;
    const share = await getShareByToken(token, password);
    if (!share.allowPreview) throw new UnauthorizedError('Preview not allowed');
    const file = await getFileForShare(share);
    const filePath = `${config.storage.path}/${file.storagePath}`;
    try {
      statSync(filePath);
    } catch {
      throw new NotFoundError('File missing on disk');
    }
    reply.header('Content-Type', file.mimeType || 'application/octet-stream');
    reply.header('Content-Length', file.size);
    reply.header('Cache-Control', 'private, max-age=60');
    return reply.send(createReadStream(filePath));
  });

  app.get('/api/public/share/:token/download', async (req, reply) => {
    const { token } = req.params as { token: string };
    const password = req.headers['x-share-password'] as string | undefined;
    const share = await getShareByToken(token, password);
    if (!share.allowDownload) throw new UnauthorizedError('Download not allowed');
    const file = await getFileForShare(share);
    const filePath = `${config.storage.path}/${file.storagePath}`;
    try {
      statSync(filePath);
    } catch {
      throw new NotFoundError('File missing on disk');
    }
    await recordShareDownload(share.id);
    await logActivity({
      userId: null,
      action: 'download',
      targetType: 'file',
      targetId: file.id,
      targetName: file.name,
      ip: req.ip,
      userAgent: req.headers['user-agent'] as string,
      metadata: { via: 'share', shareId: share.id },
    });
    reply.header('Content-Type', file.mimeType || 'application/octet-stream');
    reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    reply.header('Content-Length', file.size);
    return reply.send(createReadStream(filePath));
  });
};

export default shareRoutes;
