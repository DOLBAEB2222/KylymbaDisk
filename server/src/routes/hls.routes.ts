import type { FastifyPluginAsync } from 'fastify';
import staticPlugin from '@fastify/static';
import { resolve } from 'node:path';
import { getThumbnailsDir } from '../services/storage.service.js';

export const hlsRoutes: FastifyPluginAsync = async (app) => {
  // Serve HLS playlists and segments from thumbnails/hls/
  await app.register(staticPlugin, {
    root: resolve(getThumbnailsDir(), 'hls'),
    prefix: '/hls/',
    decorateReply: false,
    etag: true,
    lastModified: true,
    cacheControl: true,
    maxAge: '1d',
    // Set proper CORS for HLS
    setHeaders: (res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
    },
  });
};

export default hlsRoutes;
