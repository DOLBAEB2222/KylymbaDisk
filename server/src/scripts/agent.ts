/* eslint-disable no-console */
/**
 * Standalone HTTP agent that exposes disk usage of the machine it runs on.
 * Install on the storage PC and point STORAGE_PROBE_URL at it from the main server.
 *
 *   $ PORT=9911 AUTH_TOKEN=secret node dist/scripts/agent.js
 *
 * Or in dev:
 *   $ npm run -w server agent
 */
import http from 'node:http';
import { statfs, stat } from 'node:fs/promises';
import { hostname, userInfo } from 'node:os';
import { logger } from '../lib/logger.js';

const PORT = Number(process.env.PORT ?? 9911);
const AUTH_TOKEN = process.env.AUTH_TOKEN ?? '';
const PATHS = (process.env.WATCH_PATHS ?? '/').split(',').map((p) => p.trim());

interface Mount {
  mount: string;
  fstype: string;
  total: number;
  used: number;
  free: number;
}

async function readMount(path: string): Promise<Mount | null> {
  try {
    const s = await statfs(path);
    const bsize = Number(s.bsize) || 4096;
    const total = Number(s.blocks) * bsize;
    const free = Number(s.bfree) * bsize;
    const avail = Number(s.bavail) * bsize;
    const used = total - free;
    return {
      mount: path,
      fstype: typeof s.type === 'string' ? s.type : 'unknown',
      total,
      used,
      free: avail,
    };
  } catch (err) {
    return null;
  }
}

async function collect() {
  const mounts: Mount[] = [];
  for (const p of PATHS) {
    const m = await readMount(p);
    if (m) mounts.push(m);
  }
  // Aggregate
  let total = 0, used = 0, free = 0;
  for (const m of mounts) {
    total += m.total;
    used += m.used;
    free += m.free;
  }
  return {
    totalBytes: total,
    usedBytes: used,
    freeBytes: total - used,
    availableBytes: free,
    mountPoints: mounts,
    hostname: hostname(),
    timestamp: Date.now(),
  };
}

const server = http.createServer(async (req, res) => {
  if (req.method !== 'GET' || req.url !== '/') {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'not_found' }));
    return;
  }
  if (AUTH_TOKEN) {
    const auth = req.headers.authorization ?? '';
    if (auth !== `Bearer ${AUTH_TOKEN}`) {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
  }
  try {
    const data = await collect();
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(data));
  } catch (err) {
    res.statusCode = 500;
    res.end(JSON.stringify({ error: 'internal', message: (err as Error).message }));
  }
});

server.listen(PORT, '0.0.0.0', () => {
  logger.info({ port: PORT, paths: PATHS, auth: AUTH_TOKEN ? 'enabled' : 'disabled' }, 'KylymbaDisk storage agent listening');
});
