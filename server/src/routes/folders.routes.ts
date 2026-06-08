import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { listFolders, createFolder, renameFolder, moveFolder, trashFolder, getFolderTree, getFolder } from '../services/folders.service.js';
import { ForbiddenError } from '../lib/errors.js';

const CreateBody = z.object({
  name: z.string().min(1).max(255),
  parentId: z.string().nullable().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  icon: z.string().min(1).max(32).optional(),
});
const RenameBody = z.object({ name: z.string().min(1).max(255) });
const MoveBody = z.object({ targetParentId: z.string().nullable() });

const folderRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/folders', async (req) => {
    const q = z.object({ parentId: z.string().nullable().optional(), includeTrashed: z.coerce.boolean().optional() }).parse(req.query);
    return listFolders(q.parentId ?? null, q.includeTrashed ?? false);
  });

  app.get('/api/folders/tree', async (req) => {
    await app.requireAuth(req);
    return getFolderTree();
  });

  app.get('/api/folders/:id', async (req) => {
    const { id } = req.params as { id: string };
    return getFolder(id);
  });

  app.post('/api/folders', async (req) => {
    const me = await app.requireAuth(req);
    const body = CreateBody.parse(req.body);
    return createFolder({
      name: body.name,
      parentId: body.parentId ?? null,
      ownerId: me.id,
      color: body.color,
      icon: body.icon,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? 'unknown',
    });
  });

  app.patch('/api/folders/:id', async (req) => {
    const me = await app.requireAuth(req);
    const { id } = req.params as { id: string };
    const body = z.union([RenameBody, MoveBody]).parse(req.body);
    if ('name' in body) {
      return renameFolder(id, body.name, me.id, req.ip, req.headers['user-agent'] ?? 'unknown');
    }
    return moveFolder(id, body.targetParentId, me.id, req.ip, req.headers['user-agent'] ?? 'unknown');
  });

  app.delete('/api/folders/:id', async (req) => {
    const me = await app.requireAuth(req);
    const { id } = req.params as { id: string };
    return trashFolder(id, me.id, req.ip, req.headers['user-agent'] ?? 'unknown');
  });
};

export default folderRoutes;
