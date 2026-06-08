import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { getSessionUser, type SessionUser } from '../services/auth.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
  }
  interface FastifyInstance {
    requireAuth: (req: FastifyRequest) => Promise<SessionUser>;
    requireAdmin: (req: FastifyRequest) => Promise<SessionUser>;
  }
}

const SESSION_COOKIE = 'kylymba_session';

function getToken(req: FastifyRequest): string | null {
  // 1. Cookie
  const cookieToken = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
  if (cookieToken) return cookieToken;
  // 2. Authorization: Bearer
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7);
  return null;
}

const authPlugin: FastifyPluginAsync = async (app) => {
  app.decorateRequest('user', null);

  app.addHook('onRequest', async (req) => {
    const token = getToken(req);
    if (!token) {
      req.user = null;
      return;
    }
    try {
      const user = await getSessionUser(token);
      req.user = user;
    } catch (err) {
      req.log.warn({ err }, 'session lookup failed');
      req.user = null;
    }
  });

  app.decorate('requireAuth', async (req: FastifyRequest) => {
    if (!req.user) {
      const err: any = new Error('Unauthorized');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }
    return req.user;
  });

  app.decorate('requireAdmin', async (req: FastifyRequest) => {
    const user = await app.requireAuth(req);
    if (user.role !== 'admin') {
      const err: any = new Error('Forbidden');
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }
    return user;
  });
};

export const SESSION_COOKIE_NAME = SESSION_COOKIE;

export default fp(authPlugin, { name: 'kylymba-auth' });
