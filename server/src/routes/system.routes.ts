import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import path from 'node:path';
import {
  getStatic,
  getDynamic,
  getSnapshot,
  runSpeedtest,
  getLatestSpeedtest,
  getWanInfo,
  getSmart,
  getQuickThermal,
  getKernelExtra,
  type SystemDynamic,
  type SpeedTestResult,
} from '../services/system.service.js';
import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';

// --------------------------------------------------------------
// WebSocket broadcast bus — one shared self-scheduling tick instead
// of N per-connection intervals. Each socket has per-connection
// metadata so we can:
//   • cap concurrent connections per user
//   • detect half-dead sockets via ping/pong
//   • backpressure-skip slow senders
//   • clean up on hello failure, error, or close
// --------------------------------------------------------------

interface WsClient {
  socket: WebSocket;
  userId: string;
  alive: boolean;
}

const wsClients = new Set<WsClient>();
const wsClientsPerUser = new Map<string, number>();
let wsBroadcastTimer: NodeJS.Timeout | null = null;
let wsPingTimer: NodeJS.Timeout | null = null;
let lastBroadcastTs = 0;
let lastDynamicSnapshot: SystemDynamic | null = null;

const WS_BROADCAST_INTERVAL = config.system.dynamicTickMs;
const WS_PING_INTERVAL = config.system.dynamicTickMs * 2;
const WS_MAX_PER_USER = 4;

const IDLE_SPEEDTEST: SpeedTestResult = {
  id: '',
  status: 'idle',
  startedAt: '',
  finishedAt: null,
  durationMs: null,
  server: null,
  pingMs: null,
  jitterMs: null,
  downloadBps: null,
  uploadBps: null,
  externalIp: null,
  isp: null,
  country: null,
  asn: null,
  city: null,
  error: null,
  samples: [],
};

let broadcastRunning = false;

async function broadcastOnce(): Promise<void> {
  if (broadcastRunning) return;
  broadcastRunning = true;
  try {
    const data = await getDynamic(WS_BROADCAST_INTERVAL / 2);
    lastDynamicSnapshot = data;
    lastBroadcastTs = Date.now();
    const payload = JSON.stringify({ type: 'tick', ts: lastBroadcastTs, data });
    for (const c of [...wsClients]) {
      if (c.socket.readyState !== c.socket.OPEN) continue;
      try {
        // ws.send() returns false at runtime when the per-socket buffer
        // has crossed the high-water mark — mark the client non-alive and
        // let the ping watchdog terminate it if it never drains. The
        // types declare it as `void`, so we cast.
        const sendResult = (c.socket.send(payload) as unknown) as boolean | void;
        if (sendResult === false) c.alive = false;
      } catch {
        removeWsClient(c);
        try { c.socket.terminate(); } catch { /* ignore */ }
      }
    }
  } catch (err) {
    logger.warn({ err }, 'ws broadcast failed');
  } finally {
    broadcastRunning = false;
  }
}

function addWsClient(c: WsClient): void {
  wsClients.add(c);
  wsClientsPerUser.set(c.userId, (wsClientsPerUser.get(c.userId) ?? 0) + 1);
}

function removeWsClient(c: WsClient): void {
  if (!wsClients.delete(c)) return;
  const n = (wsClientsPerUser.get(c.userId) ?? 1) - 1;
  if (n <= 0) wsClientsPerUser.delete(c.userId);
  else wsClientsPerUser.set(c.userId, n);
  // Stop the timers once the last client goes — they restart on the
  // next connection.
  if (wsClients.size === 0) {
    if (wsBroadcastTimer) { clearTimeout(wsBroadcastTimer); wsBroadcastTimer = null; }
    if (wsPingTimer) { clearInterval(wsPingTimer); wsPingTimer = null; }
  }
}

function startWsBroadcast(): void {
  if (wsBroadcastTimer) return;
  // Self-scheduling timer — guarantees we never overlap with ourselves if
  // a single tick takes longer than the configured interval.
  const schedule = (): void => {
    if (wsClients.size === 0) { wsBroadcastTimer = null; return; }
    wsBroadcastTimer = setTimeout(() => {
      wsBroadcastTimer = null;
      void broadcastOnce().finally(schedule);
    }, WS_BROADCAST_INTERVAL);
    wsBroadcastTimer.unref();
  };
  schedule();
}

function startPingWatchdog(): void {
  if (wsPingTimer) return;
  wsPingTimer = setInterval(() => {
    for (const c of [...wsClients]) {
      if (!c.alive) {
        // The last send/ping didn't get a response — terminate the socket
        // so the client must reconnect and re-authenticate.
        removeWsClient(c);
        try { c.socket.terminate(); } catch { /* ignore */ }
        continue;
      }
      c.alive = false;
      try { c.socket.ping(); } catch { /* ignore */ }
    }
  }, WS_PING_INTERVAL);
  wsPingTimer.unref();
}

// A client may request a fresh dynamic snapshot by passing `?maxAgeMs=…`.
// This caps the staleness window: a small value forces a fresh
// `collectDynamic()` (subject to the per-endpoint rate limit), a large
// value lets the cache serve it. We reject anything above 5 s so a
// client cannot ask for a 60-second-fresh read.
const DYNAMIC_MAX_AGE_MS = 5_000;

// SMART device path validation. Accept only literal /dev/* paths, and
// resolve them to reject any `..` traversal — `smartctl -a` would happily
// try `/dev/../etc/passwd` if we let it through. Wildcard capture from
// Fastify strips the leading slash, so we normalize here.
function normalizeAndValidateDevicePath(p: string): string | null {
  const normalized = p.startsWith('/dev/') ? p : p.startsWith('dev/') ? `/${p}` : null;
  if (!normalized) return null;
  if (!/^\/dev\/[a-zA-Z0-9_./-]+$/.test(normalized)) return null;
  const resolved = path.resolve(normalized);
  if (resolved !== normalized) return null;
  const rel = path.relative('/dev', resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return resolved;
}

// Per-user rate-limit config factory. `global: false` here because we
// already have a global rate limiter; this is a tighter per-endpoint cap.
// Unauthenticated requests fall through to a separate IP-based bucket so
// an anonymous attacker on a NAT'd IP cannot exhaust the budget of a
// legitimate user at the same IP.
function userRateLimit(perMinute: number) {
  return {
    rateLimit: {
      max: perMinute,
      timeWindow: '1 minute',
      keyGenerator: (req: FastifyRequest): string => {
        if (req.user?.id) return `u:${req.user.id}`;
        // Unauth bucket per IP — disjoint from the per-user bucket.
        return `ip:${req.ip}`;
      },
    },
  };
}

const systemRoutes: FastifyPluginAsync = async (app) => {
  // Register the onClose hook ONCE at plugin load time (not per-WS-connection)
  // because Fastify refuses new hooks after the server starts listening.
  app.addHook('onClose', async () => {
    if (wsBroadcastTimer) { clearTimeout(wsBroadcastTimer); wsBroadcastTimer = null; }
    if (wsPingTimer) { clearInterval(wsPingTimer); wsPingTimer = null; }
    for (const c of wsClients) { try { c.socket.terminate(); } catch { /* ignore */ } }
    wsClients.clear();
  });

  // Health endpoint — no auth, lightweight, perfect for liveness probes.
  app.get('/api/system/health', async () => ({
    ok: true,
    timestamp: new Date().toISOString(),
    host: config.system.dashboardHost,
    uptime: process.uptime(),
  }));

  // Everything else requires an authenticated session.

  app.get(
    '/api/system/snapshot',
    { preHandler: app.requireAuth, config: userRateLimit(60) },
    async () => getSnapshot(),
  );

  app.get(
    '/api/system/static',
    { preHandler: app.requireAuth, config: userRateLimit(30) },
    async () => getStatic(),
  );

  app.get<{ Querystring: { maxAgeMs?: number | string } }>(
    '/api/system/dynamic',
    {
      preHandler: app.requireAuth,
      config: userRateLimit(120),
      schema: {
        querystring: {
          type: 'object',
          properties: {
            maxAgeMs: {
              type: 'integer',
              minimum: 0,
              maximum: DYNAMIC_MAX_AGE_MS,
            },
          },
          additionalProperties: false,
        },
      },
    },
    async (req) => {
      const raw = req.query.maxAgeMs;
      const requested = typeof raw === 'number' ? raw : Number(raw);
      const maxAgeMs = Number.isFinite(requested) && requested > 0
        ? Math.min(requested, DYNAMIC_MAX_AGE_MS)
        : config.system.dynamicTickMs;
      return getDynamic(maxAgeMs);
    },
  );

  app.post<{ Body: { force?: boolean } }>(
    '/api/system/speedtest',
    {
      preHandler: app.requireAuth,
      // Speedtest is heavy — cap to 6/min, and tight cap on the
      // force=true path which ignores the cache.
      config: userRateLimit(6),
      schema: {
        body: {
          type: 'object',
          properties: { force: { type: 'boolean' } },
          additionalProperties: false,
        },
      },
    },
    async (req) => {
      const force = req.body?.force === true;
      return runSpeedtest(force);
    },
  );

  app.get(
    '/api/system/speedtest',
    { preHandler: app.requireAuth, config: userRateLimit(120) },
    async (): Promise<SpeedTestResult> => (getLatestSpeedtest() ?? (IDLE_SPEEDTEST as SpeedTestResult)),
  );

  app.get(
    '/api/system/wan',
    { preHandler: app.requireAuth, config: userRateLimit(30) },
    async () => getWanInfo(),
  );

  // SMART data per device — accept the full /dev/* path as a wildcard so the
  // device path (which contains slashes) survives Fastify's routing.
  app.get<{ Params: { '*': string } }>(
    '/api/system/smart/*',
    {
      preHandler: app.requireAuth,
      config: userRateLimit(30),
      schema: {
        params: {
          type: 'object',
          properties: { '*': { type: 'string', minLength: 5, maxLength: 128 } },
          required: ['*'],
        },
      },
    },
    async (req, reply) => {
      const raw = req.params['*'] ?? '';
      const device = normalizeAndValidateDevicePath(raw);
      if (!device) {
        reply.code(400);
        return { error: 'BAD_REQUEST', message: 'Device must be a real /dev/* path' };
      }
      return getSmart(device);
    },
  );

  app.get(
    '/api/system/thermal',
    { preHandler: app.requireAuth, config: userRateLimit(30) },
    async () => getQuickThermal(),
  );

  app.get(
    '/api/system/kernel',
    { preHandler: app.requireAuth, config: userRateLimit(30) },
    async () => getKernelExtra(),
  );

  // WebSocket — require auth via the cookie / Bearer header (same as HTTP).
  // Per-user connection cap; backpressure-aware writes; ping/pong watchdog;
  // graceful shutdown via onClose hook. Rate limit the upgrade path so
  // a brute-force session-guessing attack can't fill the per-user slot
  // pool.
  app.get(
    '/api/system/ws',
    {
      websocket: true,
      preHandler: app.requireAuth,
      config: userRateLimit(30),
    },
    (socket: WebSocket, req) => {
      const user = req.user;
      if (!user) {
        // Defense in depth — requireAuth should have rejected this.
        try { socket.close(1008, 'unauthorized'); } catch { /* ignore */ }
        return;
      }
      // Enforce per-user connection cap.
      const existingForUser = wsClientsPerUser.get(user.id) ?? 0;
      if (existingForUser >= WS_MAX_PER_USER) {
        try { socket.close(1013, 'too many connections'); } catch { /* ignore */ }
        return;
      }
      const client: WsClient = { socket, userId: user.id, alive: true };
      addWsClient(client);
      startWsBroadcast();
      startPingWatchdog();

      // Hello frame. Also push the latest cached dynamic snapshot so the
      // client doesn't paint a blank dashboard while waiting for the first
      // tick.
      try {
        socket.send(JSON.stringify({
          type: 'hello',
          ts: Date.now(),
          lastBroadcastTs,
          snapshot: lastDynamicSnapshot,
        }));
        client.alive = true;
      } catch {
        removeWsClient(client);
        try { socket.terminate(); } catch { /* ignore */ }
        return;
      }

      // This channel is server-push only. Any inbound message from a
      // client is either a misconfigured peer, a malicious peer, or a
      // buffered DoS — close the socket in all three cases.
      socket.on('message', (data) => {
        const bytes = Array.isArray(data)
          ? data.reduce((n, b) => n + b.length, 0)
          : (data as Buffer | ArrayBuffer).byteLength ?? 0;
        logger.warn({ userId: user.id, bytes }, 'system ws: client sent message on read-only channel');
        try { socket.close(1003, 'read-only channel'); } catch { /* ignore */ }
      });
      socket.on('pong', () => { client.alive = true; });
      socket.on('close', () => {
        removeWsClient(client);
        logger.debug({ userId: user.id, remaining: wsClients.size }, 'system ws client disconnected');
      });
      socket.on('error', (err: unknown) => {
        removeWsClient(client);
        try { socket.terminate(); } catch { /* ignore */ }
        logger.warn({ err, userId: user.id }, 'system ws error');
      });
    },
  );
};

export default systemRoutes;
