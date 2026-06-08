import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { config } from '../config/index.js';
import { getFile, getFileRaw, listFiles, renameFile, toggleStar, setDescription, moveFile, trashFile, restoreFile, purgeFile, emptyTrash, getDuplicates, bulkTrash, bulkStar, getStorageStats, getTopFiles, recordDownload, recordView } from '../services/files.service.js';
import { sanitizeUser, listUserSessions, revokeSession } from '../services/auth.service.js';
import { NotFoundError, ForbiddenError, BadRequestError } from '../lib/errors.js';
import { getDb } from '../db/client.js';
import { users } from '../db/schema.js';
import { eq } from 'drizzle-orm';

const ListQuery = z.object({
  folderId: z.union([z.string(), z.literal('null')]).nullable().optional().transform((v) => v === 'null' ? null : v),
  trashed: z.coerce.boolean().optional().default(false),
  kind: z.enum(['image', 'video', 'audio', 'document', 'archive', 'code', 'text', 'other']).optional(),
  starred: z.coerce.boolean().optional(),
  search: z.string().min(2).max(200).optional(),
  sortBy: z.enum(['name', 'size', 'createdAt', 'updatedAt', 'downloadCount']).optional(),
  sortDir: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(500).optional().default(100),
});

const RenameBody = z.object({ name: z.string().min(1).max(255) });
const MoveBody = z.object({ targetFolderId: z.string().nullable() });
const DescriptionBody = z.object({ description: z.string().max(2000) });
const BulkBody = z.object({ ids: z.array(z.string()).min(1).max(1000) });

const fileRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/files', async (req) => {
    const q = ListQuery.parse(req.query);
    return listFiles({
      folderId: q.folderId === undefined ? undefined : q.folderId,
      kind: q.kind,
      starred: q.starred,
      trashed: q.trashed,
      search: q.search,
      sortBy: q.sortBy,
      sortDir: q.sortDir,
      page: q.page,
      pageSize: q.pageSize,
    });
  });

  app.get('/api/files/stats', async () => {
    return getStorageStats();
  });

  app.get('/api/files/top', async (req) => {
    const q = z.object({ sort: z.enum(['downloads', 'views']).optional(), limit: z.coerce.number().int().min(1).max(50).optional() }).parse(req.query);
    return getTopFiles(q.sort ?? 'downloads', q.limit ?? 10);
  });

  app.get('/api/files/duplicates', async (req) => {
    await app.requireAuth(req);
    return getDuplicates();
  });

  app.get('/api/files/:id', async (req) => {
    const { id } = req.params as { id: string };
    return getFile(id);
  });

  app.patch('/api/files/:id', async (req) => {
    const me = await app.requireAuth(req);
    const { id } = req.params as { id: string };
    const body = z.union([RenameBody, MoveBody, DescriptionBody]).parse(req.body);
    if ('name' in body) {
      return renameFile(id, body.name, me.id, req.ip, req.headers['user-agent'] ?? 'unknown');
    }
    if ('targetFolderId' in body) {
      return moveFile(id, body.targetFolderId, me.id, req.ip, req.headers['user-agent'] ?? 'unknown');
    }
    return setDescription(id, body.description, me.id, req.ip, req.headers['user-agent'] ?? 'unknown');
  });

  app.post('/api/files/:id/star', async (req) => {
    const me = await app.requireAuth(req);
    const { id } = req.params as { id: string };
    return toggleStar(id, me.id, req.ip, req.headers['user-agent'] ?? 'unknown');
  });

  app.post('/api/files/:id/restore', async (req) => {
    const me = await app.requireAuth(req);
    const { id } = req.params as { id: string };
    return restoreFile(id, me.id, req.ip, req.headers['user-agent'] ?? 'unknown');
  });

  app.delete('/api/files/:id', async (req) => {
    const me = await app.requireAuth(req);
    const { id } = req.params as { id: string };
    const q = z.object({ permanent: z.coerce.boolean().optional() }).parse(req.query);
    if (q.permanent) {
      return purgeFile(id);
    }
    return trashFile(id, me.id, req.ip, req.headers['user-agent'] ?? 'unknown');
  });

  app.post('/api/files/bulk/trash', async (req) => {
    const me = await app.requireAuth(req);
    const body = BulkBody.parse(req.body);
    return bulkTrash(body.ids, me.id, req.ip, req.headers['user-agent'] ?? 'unknown');
  });

  app.post('/api/files/bulk/star', async (req) => {
    const me = await app.requireAuth(req);
    const body = z.object({ ids: z.array(z.string()), starred: z.boolean() }).parse(req.body);
    return bulkStar(body.ids, body.starred, me.id, req.ip, req.headers['user-agent'] ?? 'unknown');
  });

  app.post('/api/trash/empty', async (req) => {
    const me = await app.requireAuth(req);
    if (me.role !== 'admin') throw new ForbiddenError('Только админ может очистить корзину');
    return emptyTrash();
  });
};

export default fileRoutes;
