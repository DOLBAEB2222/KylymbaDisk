import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import websocket from '@fastify/websocket';
import type { WebSocket } from 'ws';

declare module 'fastify' {
  interface FastifyInstance {
    wsBroadcast: (payload: unknown) => void;
  }
}

interface ClientMeta {
  id: string;
  socket: WebSocket;
  userId: string | null;
  subscribed: Set<string>;
}

const clients = new Set<ClientMeta>();
let nextId = 1;

const wsPlugin: FastifyPluginAsync = async (app) => {
  await app.register(websocket, {
    options: { maxPayload: 1024 * 64 },
  });

  app.get('/api/ws', { websocket: true, config: { public: true } }, (socket, req) => {
    const meta: ClientMeta = {
      id: String(nextId++),
      socket,
      userId: req.user?.id ?? null,
      subscribed: new Set(['activity', 'disk', 'uploads']),
    };
    clients.add(meta);

    socket.on('message', (raw: Buffer) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'subscribe' && Array.isArray(msg.channels)) {
          for (const c of msg.channels) meta.subscribed.add(String(c));
        } else if (msg.type === 'unsubscribe' && Array.isArray(msg.channels)) {
          for (const c of msg.channels) meta.subscribed.delete(String(c));
        } else if (msg.type === 'ping') {
          socket.send(JSON.stringify({ type: 'pong', t: Date.now() }));
        }
      } catch {
        // ignore bad messages
      }
    });

    socket.on('close', () => clients.delete(meta));
    socket.on('error', () => clients.delete(meta));

    socket.send(JSON.stringify({ type: 'hello', id: meta.id, t: Date.now() }));
  });

  app.decorate('wsBroadcast', (payload: unknown) => {
    const data = JSON.stringify(payload);
    for (const c of clients) {
      if (c.socket.readyState === 1) {
        try {
          c.socket.send(data);
        } catch {
          // ignore
        }
      }
    }
  });
};

export function getWsClientCount() {
  return clients.size;
}

export default fp(wsPlugin, { name: 'kylymba-ws' });
