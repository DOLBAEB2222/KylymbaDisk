import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/client.js';
import { files, folders } from '../db/schema.js';
import { sql, eq, isNull, and, desc, gte } from 'drizzle-orm';
import { buildDiskProbe } from '../services/disk-probe.service.js';
import { getWsClientCount } from '../plugins/ws.plugin.js';
import { config } from '../config/index.js';
import { getStorageStats, getTopFiles } from '../services/files.service.js';
import { listActivity, getHeatmap } from '../services/activity.service.js';
import { getSettings } from '../services/settings.service.js';
import { statfs, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const diskRoutes: FastifyPluginAsync = async (app) => {
  // Public health check (no auth required)
  app.get('/api/health', async () => {
    const settings = await getSettings();
    return {
      ok: true,
      version: '1.0.0',
      siteName: settings.siteName,
      maintenance: settings.maintenanceMode,
      wsClients: getWsClientCount(),
      time: new Date().toISOString(),
    };
  });

  // Disk usage
  app.get('/api/disk', async () => {
    const probe = buildDiskProbe();
    const usage = await probe.refresh();
    return usage;
  });

  // Storage stats (file counts / sizes by kind)
  app.get('/api/disk/stats', async () => {
    return getStorageStats();
  });

  // Top files
  app.get('/api/disk/top-files', async (req) => {
    const q = z.object({ sort: z.enum(['downloads', 'views']).optional(), limit: z.coerce.number().int().min(1).max(50).optional() }).parse(req.query);
    return getTopFiles(q.sort ?? 'downloads', q.limit ?? 10);
  });

  // Activity feed
  app.get('/api/activity', async (req) => {
    const q = z.object({ limit: z.coerce.number().int().min(1).max(200).optional().default(50) }).parse(req.query);
    return listActivity(q.limit);
  });

  // Heatmap
  app.get('/api/activity/heatmap', async (req) => {
    const q = z.object({ days: z.coerce.number().int().min(1).max(90).optional().default(30) }).parse(req.query);
    return getHeatmap(q.days);
  });

  // App settings (public subset)
  app.get('/api/settings/public', async () => {
    const s = await getSettings();
    return {
      siteName: s.siteName,
      siteDescription: s.siteDescription,
      defaultTheme: s.defaultTheme,
      accentColor: s.accentColor,
      nsfwBlurByDefault: s.nsfwBlurByDefault,
      allowRegistration: s.allowRegistration,
      maxFileSize: s.maxFileSize,
      maintenanceMode: s.maintenanceMode,
    };
  });
};

export default diskRoutes;
