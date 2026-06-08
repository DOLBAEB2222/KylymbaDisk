import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import crypto from 'node:crypto';

declare module 'fastify' {
  interface FastifyInstance {
    generateCsrfToken: () => string;
    verifyCsrf: (req: any, reply: any) => Promise<void>;
    verifyCsrfBody: (req: any, reply: any, bodyToken: string) => Promise<void>;
  }
  interface FastifyRequest {
    csrfToken: string;
  }
}

const CSRF_HEADER = 'x-csrf-token';
const CSRF_COOKIE = 'kylymba_csrf';

const unsafeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const csrfPlugin: FastifyPluginAsync = async (app) => {
  // Mint a token if not present (set as readable cookie, used in double-submit pattern)
  app.addHook('onRequest', async (req, reply) => {
    let token = (req.cookies as Record<string, string> | undefined)?.[CSRF_COOKIE];
    if (!token) {
      token = crypto.randomBytes(24).toString('base64url');
      reply.setCookie(CSRF_COOKIE, token, {
        path: '/',
        httpOnly: false, // double-submit needs JS-readable
        sameSite: 'strict',
        secure: process.env.COOKIE_SECURE === 'true',
        maxAge: 365 * 24 * 3600,
      });
    }
    req.csrfToken = token;
  });

  // Verify on state-changing requests
  app.addHook('preHandler', async (req, reply) => {
    if (!unsafeMethods.has(req.method)) return;
    // Skip verification for public share endpoints (they use the share token as auth)
    if (req.url.startsWith('/api/public/')) return;
    // Skip for OPTIONS (CORS preflight)
    if (req.method === 'OPTIONS') return;
    // Login and login/totp are explicitly verified in the route handler
    // (LoginBody.csrfToken / TOTPLoginBody's companion csrfToken field) so
    // that a constant-time comparison runs against the body token, not the
    // header. The double-submit cookie is already minted by the onRequest
    // hook above, so the first POST already has a valid cookie.

    const header = (req.headers[CSRF_HEADER] as string | undefined) ?? '';
    const cookie = (req.cookies as Record<string, string> | undefined)?.[CSRF_COOKIE] ?? '';
    if (!header || header !== cookie) {
      reply.code(403);
      return reply.send({ error: 'CSRF_INVALID', message: 'CSRF token mismatch' });
    }
  });

  app.decorate('generateCsrfToken', () => crypto.randomBytes(24).toString('base64url'));
  app.decorate('verifyCsrf', async (req: any, reply: any) => {
    const header = (req.headers[CSRF_HEADER] as string | undefined) ?? '';
    const cookie = (req.cookies as Record<string, string> | undefined)?.[CSRF_COOKIE] ?? '';
    if (!header || header !== cookie) {
      reply.code(403);
      return reply.send({ error: 'CSRF_INVALID', message: 'CSRF token mismatch' });
    }
  });

  // Constant-time compare of a body token to the double-submit cookie. Used
  // by login routes which need to verify CSRF without having a session yet
  // (so they cannot rely on the preHandler hook that compares headers).
  app.decorate('verifyCsrfBody', async (req: any, reply: any, bodyToken: string) => {
    const cookie = (req.cookies as Record<string, string> | undefined)?.[CSRF_COOKIE] ?? '';
    const a = Buffer.from(bodyToken);
    const b = Buffer.from(cookie);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      reply.code(403);
      return reply.send({ error: 'CSRF_INVALID', message: 'CSRF token mismatch' });
    }
  });
};

export const CSRF_COOKIE_NAME = CSRF_COOKIE;
export const CSRF_HEADER_NAME = CSRF_HEADER;

export default fp(csrfPlugin, { name: 'kylymba-csrf' });
