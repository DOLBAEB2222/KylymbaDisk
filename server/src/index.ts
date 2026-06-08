import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import sensible from '@fastify/sensible';
import staticPlugin from '@fastify/static';
import { config } from './config/index.js';
import { logger } from './lib/logger.js';
import { initDb } from './db/client.js';
import errorHandlerPlugin from './plugins/error-handler.plugin.js';
import authPlugin from './plugins/auth.plugin.js';
import csrfPlugin from './plugins/csrf.plugin.js';
import rangePlugin from './plugins/range.plugin.js';
import wsPlugin from './plugins/ws.plugin.js';
import rateLimitPlugin from './plugins/rate-limit.plugin.js';
import authRoutes from './routes/auth.routes.js';
import fileRoutes from './routes/files.routes.js';
import folderRoutes from './routes/folders.routes.js';
import diskRoutes from './routes/disk.routes.js';
import searchRoutes from './routes/search.routes.js';
import adminRoutes from './routes/admin.routes.js';
import { uploadRoutes, downloadRoutes } from './routes/upload.routes.js';
import { previewRoutes } from './routes/preview.routes.js';
import { hlsRoutes } from './routes/hls.routes.js';
import { shareRoutes } from './routes/share.routes.js';
import systemRoutes from './routes/system.routes.js';
import { setActivityBroadcaster } from './services/activity.service.js';
import { buildDiskProbe } from './services/disk-probe.service.js';
import { startUploadMaintenance } from './services/upload.service.js';
import { resolve } from 'node:path';

async function buildServer() {
  const app = Fastify({
    loggerInstance: logger,
    trustProxy: config.trustProxy as never,
    disableRequestLogging: false,
    bodyLimit: config.upload.maxFileSize,
    keepAliveTimeout: 60_000,
    requestTimeout: 0,
  });

  // Plugins
  await app.register(sensible);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });
  await app.register(cors, {
    origin: (origin, cb) => {
      // Allow configured webOrigin, plus any host that ends with the dashboard host
      // (e.g. api.localhost, api.kylymba.local) so the subdomain dashboard works.
      if (!origin) return cb(null, true);
      try {
        const url = new URL(origin);
        if (origin === config.webOrigin) return cb(null, true);
        if (url.host.startsWith(`${config.system.dashboardHost.split(':')[0]}.`) || url.host === config.system.dashboardHost) {
          return cb(null, true);
        }
        if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return cb(null, true);
        return cb(null, false);
      } catch {
        return cb(null, false);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Requested-With'],
  });
  await app.register(cookie, { secret: config.session.secret });
  await app.register(rateLimitPlugin);
  await app.register(errorHandlerPlugin);
  await app.register(authPlugin);
  await app.register(csrfPlugin);
  await app.register(rangePlugin);
  await app.register(wsPlugin);

  // Static serving for thumbnails & HLS
  await app.register(staticPlugin, {
    root: resolve(config.media.thumbnailsDir),
    prefix: '/thumbnails/',
    decorateReply: false,
    etag: true,
    lastModified: true,
    cacheControl: true,
    maxAge: '7d',
  });

  // Routes
  await app.register(authRoutes);
  await app.register(uploadRoutes);
  await app.register(downloadRoutes);
  await app.register(previewRoutes);
  await app.register(hlsRoutes);
  await app.register(folderRoutes);
  await app.register(fileRoutes);
  await app.register(diskRoutes);
  await app.register(searchRoutes);
  await app.register(adminRoutes);
  await app.register(shareRoutes);
  await app.register(systemRoutes);

  // Wire activity logger to WS broadcaster
  setActivityBroadcaster((payload) => {
    app.wsBroadcast(payload);
  });

  // CSRF token getter endpoint
  app.get('/api/csrf', async (req, reply) => {
    return { token: req.csrfToken };
  });

  return app;
}

async function main() {
  try {
    await initDb();
    const app = await buildServer();

    // Start disk probe
    const diskProbe = buildDiskProbe();
    diskProbe.start();
    // Broadcast disk updates periodically via WS
    const diskBroadcastInterval = setInterval(() => {
      const u = diskProbe.getCurrent();
      if (u) app.wsBroadcast({ type: 'disk', data: u });
    }, config.storage.probeIntervalMs);
    diskBroadcastInterval.unref();

    const shutdown = async (signal: string) => {
      logger.info({ signal }, 'Shutting down');
      try {
        clearInterval(diskBroadcastInterval);
        await app.close();
        diskProbe.stop();
        process.exit(0);
      } catch (err) {
        logger.error({ err }, 'Shutdown error');
        process.exit(1);
      }
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

    await app.listen({ host: config.host, port: config.port });
    startUploadMaintenance();
    logger.info({ port: config.port, host: config.host, env: config.env }, 'KylymbaDisk server started');

    // Pre-warm the dynamic + static caches so the first dashboard request
    // (or first WS hello) doesn't pay the 100ms+ cold-start cost.
    void import('./services/system.service.js').then(async ({ getDynamic, getStatic }) => {
      try { await getStatic(); } catch (err) { logger.warn({ err }, 'static prewarm failed'); }
      try { await getDynamic(config.system.dynamicTickMs); } catch (err) { logger.warn({ err }, 'dynamic prewarm failed'); }
    });
  } catch (err) {
    logger.error({ err }, 'Failed to start server');
    process.exit(1);
  }
}

void main();
