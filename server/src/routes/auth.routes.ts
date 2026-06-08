import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { users, sessions } from '../db/schema.js';
import { config } from '../config/index.js';
import { SESSION_COOKIE_NAME } from '../plugins/auth.plugin.js';
import {
  login,
  completeTotpLogin,
  sanitizeUser,
  revokeAllUserSessions,
  listUserSessions,
  createSession,
  getSessionUser,
  hashToken,
  recordLoginAttempt,
  purgeExpiredChallenges,
  purgeLoginAttempts,
} from '../services/auth.service.js';
import { generateTotpSecret, enableTotp, disableTotp, verifyTotp } from '../services/totp.service.js';
import { logActivity } from '../services/activity.service.js';
import { logger } from '../lib/logger.js';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../lib/errors.js';
import { nanoid } from 'nanoid';
import crypto from 'node:crypto';

const LoginBody = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(256),
  csrfToken: z.string().min(1).max(128),
});

const TOTPLoginBody = z.object({
  challengeId: z.string().min(8).max(64),
  totpCode: z.string().regex(/^\d{6}$/),
});

const RegisterBody = z.object({
  username: z.string().min(3).max(32).regex(/^[a-zA-Z0-9_.-]+$/),
  password: z.string().min(8).max(256),
  displayName: z.string().min(1).max(64).optional(),
  inviteCode: z.string().min(1).optional(),
});

const ChangePasswordBody = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(256),
});

function getClientInfo(req: import('fastify').FastifyRequest) {
  return { ip: req.ip, userAgent: req.headers['user-agent'] ?? 'unknown' };
}

const authRoutes: FastifyPluginAsync = async (app) => {
  // Throttle login attempts
  const loginLimiter = { config: { rateLimit: { max: config.rateLimit.loginPerMin, timeWindow: '1 minute' } } };

  app.post('/api/auth/login', loginLimiter, async (req, reply) => {
    const { ip, userAgent } = getClientInfo(req);
    const body = LoginBody.parse(req.body);
    // CSRF is enforced in the route body — the preHandler hook is bypassed
    // for login (no session yet), so we must do a constant-time compare
    // against the double-submit cookie here.
    await app.verifyCsrfBody(req, reply, body.csrfToken);
    const result = await login(body, ip, userAgent);

    if (result.kind === 'totp_required') {
      // Password is correct. Tell the client to supply a 6-digit code via a separate endpoint.
      // We intentionally do NOT set a session cookie here — only the second step issues a session.
      reply.code(401);
      return reply.send({
        error: 'TOTP_REQUIRED',
        message: 'Требуется код 2FA',
        challengeId: result.challengeId,
        expiresAt: result.expiresAt.toISOString(),
      });
    }

    // Success
    setSessionCookie(reply, result.session.token, result.session.expiresAt);
    await logActivity({
      userId: result.user.id,
      action: 'login',
      targetType: 'auth',
      targetId: result.user.id,
      targetName: result.user.username,
      ip,
      userAgent,
    });
    return { user: result.user };
  });

  app.post('/api/auth/login/totp', loginLimiter, async (req, reply) => {
    const { ip, userAgent } = getClientInfo(req);
    const body = TOTPLoginBody.parse(req.body);
    // CSRF for the TOTP step: a sibling csrfToken field is required alongside
    // challengeId. The double-submit cookie was minted on the prior login POST.
    const csrfToken = (req.body as { csrfToken?: unknown } | null)?.csrfToken;
    if (typeof csrfToken !== 'string' || csrfToken.length < 1) {
      reply.code(403);
      return reply.send({ error: 'CSRF_INVALID', message: 'CSRF token required' });
    }
    await app.verifyCsrfBody(req, reply, csrfToken);
    const result = await completeTotpLogin(body, ip, userAgent);
    if (result.kind !== 'ok') {
      // Should not happen — completeTotpLogin always returns ok.
      throw new Error('Internal error');
    }
    setSessionCookie(reply, result.session.token, result.session.expiresAt);
    await logActivity({
      userId: result.user.id,
      action: 'login',
      targetType: 'auth',
      targetId: result.user.id,
      targetName: result.user.username,
      ip,
      userAgent,
    });
    return { user: result.user };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE_NAME];
    if (token) {
      const db = getDb();
      await db.update(sessions).set({ revoked: true }).where(eq(sessions.tokenHash, hashToken(token)));
    }
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => {
    if (!req.user) throw new UnauthorizedError();
    const db = getDb();
    const u = (await db.select().from(users).where(eq(users.id, req.user.id)).limit(1))[0];
    if (!u) throw new UnauthorizedError();
    return { user: sanitizeUser(u) };
  });

  app.post('/api/auth/change-password', async (req) => {
    const me = await app.requireAuth(req);
    const body = ChangePasswordBody.parse(req.body);
    const db = getDb();
    const u = (await db.select().from(users).where(eq(users.id, me.id)).limit(1))[0];
    if (!u) throw new NotFoundError('Пользователь не найден');
    const { verifyPassword, hashPassword } = await import('../services/auth.service.js');
    if (!(await verifyPassword(u.passwordHash, body.currentPassword))) {
      throw new BadRequestError('Неверный текущий пароль');
    }
    const newHash = await hashPassword(body.newPassword);
    await db.update(users).set({ passwordHash: newHash }).where(eq(users.id, me.id));
    await revokeAllUserSessions(me.id, me.sessionId);
    await logActivity({
      userId: me.id,
      action: 'password_change',
      targetType: 'user',
      targetId: me.id,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? 'unknown',
    });
    return { ok: true };
  });

  // ---- Sessions management ----
  app.get('/api/auth/sessions', async (req) => {
    const me = await app.requireAuth(req);
    return { sessions: await listUserSessions(me.id, me.sessionId) };
  });

  app.delete('/api/auth/sessions/:id', async (req) => {
    const me = await app.requireAuth(req);
    const { id } = req.params as { id: string };
    if (id === me.sessionId) throw new BadRequestError('Нельзя удалить текущую сессию — используйте logout');
    const db = getDb();
    await db.update(sessions).set({ revoked: true }).where(eq(sessions.id, id));
    return { ok: true };
  });

  // ---- 2FA ----
  app.post('/api/auth/2fa/setup', async (req) => {
    const me = await app.requireAuth(req);
    return generateTotpSecret(me.id);
  });

  app.post('/api/auth/2fa/enable', async (req) => {
    const me = await app.requireAuth(req);
    const body = z.object({ secret: z.string().min(16), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    return enableTotp(me.id, body.secret, body.code);
  });

  app.post('/api/auth/2fa/disable', async (req) => {
    const me = await app.requireAuth(req);
    const body = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    return disableTotp(me.id, body.code);
  });

  // Best-effort periodic cleanup of expired challenges and old login attempts.
  // One interval for both avoids an extra timer; both calls are O(1) — Drizzle
  // hits the index on `expires_at` / `created_at` and WAL is sequential.
  setInterval(() => {
    purgeExpiredChallenges().catch((e) => logger.warn({ err: e }, 'purge challenges failed'));
    purgeLoginAttempts().catch((e) => logger.warn({ err: e }, 'purge login attempts failed'));
  }, config.auth.cleanupIntervalMs).unref();
};

function setSessionCookie(reply: import('fastify').FastifyReply, token: string, expiresAt: Date) {
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    secure: config.session.cookieSecure,
    sameSite: 'strict',
    expires: expiresAt,
  });
}

function clearSessionCookie(reply: import('fastify').FastifyReply) {
  reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
}

export default authRoutes;
