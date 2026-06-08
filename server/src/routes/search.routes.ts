import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { searchFiles } from '../services/search.service.js';

const SearchQuery = z.object({
  q: z.string().min(2).max(200),
  kind: z
    .union([
      z.enum(['image', 'video', 'audio', 'document', 'archive', 'code', 'text', 'other']),
      z.array(z.enum(['image', 'video', 'audio', 'document', 'archive', 'code', 'text', 'other'])),
    ])
    .optional()
    .transform((v) => (Array.isArray(v) ? v : v ? [v] : undefined)),
  minSize: z.coerce.number().int().min(0).optional(),
  maxSize: z.coerce.number().int().min(0).optional(),
  starred: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

const searchRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/search', async (req) => {
    const q = SearchQuery.parse(req.query);
    return searchFiles({
      q: q.q,
      kinds: q.kind as any,
      minSize: q.minSize,
      maxSize: q.maxSize,
      starred: q.starred,
      limit: q.limit,
    });
  });
};

export default searchRoutes;
