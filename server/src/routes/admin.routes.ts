import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { eq, sql, desc } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { users, loginAttempts, sessions } from '../db/schema.js';
import { hashPassword, pickAvatarColor, sanitizeUser } from '../services/auth.service.js';
import { getSettings, updateSettings } from '../services/settings.service.js';
import { logActivity } from '../services/activity.service.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../lib/errors.js';

const CreateUserBody = z.object({
  username: z.string().min(3).max(32).regex(/^[a-zA-Z0-9_.-]+$/),
  password: z.string().min(8).max(256),
  displayName: z.string().min(1).max(64).optional(),
  role: z.enum(['admin', 'user']).optional().default('user'),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

const UpdateUserBody = z.object({
  displayName: z.string().min(1).max(64).optional(),
  role: z.enum(['admin', 'user']).optional(),
  isActive: z.boolean().optional(),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  password: z.string().min(8).max(256).optional(),
});

const SettingsBody = z.object({
  nsfwBlurByDefault: z.boolean().optional(),
  allowRegistration: z.boolean().optional(),
  maintenanceMode: z.boolean().optional(),
  maxFileSize: z.number().int().min(1024).optional(),
  totalQuotaBytes: z.number().int().nullable().optional(),
  defaultTheme: z.string().min(1).max(32).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  siteName: z.string().min(1).max(64).optional(),
  siteDescription: z.string().max(2000).optional(),
});

const adminRoutes: FastifyPluginAsync = async (app) => {
  // List users
  app.get('/api/admin/users', async (req) => {
    await app.requireAdmin(req);
    const db = getDb();
    const rows = await db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        avatarColor: users.avatarColor,
        isActive: users.isActive,
        totpEnabled: users.totpEnabled,
        lastLoginAt: users.lastLoginAt,
        lastLoginIp: users.lastLoginIp,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt));
    return rows;
  });

  // Create user
  app.post('/api/admin/users', async (req) => {
    const me = await app.requireAdmin(req);
    const body = CreateUserBody.parse(req.body);
    const db = getDb();
    const existing = (await db.select().from(users).where(eq(users.username, body.username)).limit(1))[0];
    if (existing) throw new BadRequestError('Пользователь с таким именем уже существует');
    const id = require('nanoid').nanoid();
    const passwordHash = await hashPassword(body.password);
    await db.insert(users).values({
      id,
      username: body.username,
      displayName: body.displayName ?? null,
      passwordHash,
      role: body.role,
      avatarColor: body.avatarColor ?? pickAvatarColor(body.username),
    });
    await logActivity({
      userId: me.id,
      action: 'user_create',
      targetType: 'user',
      targetId: id,
      targetName: body.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? 'unknown',
    });
    return sanitizeUser((await db.select().from(users).where(eq(users.id, id)).limit(1))[0]!);
  });

  // Update user
  app.patch('/api/admin/users/:id', async (req) => {
    const me = await app.requireAdmin(req);
    const { id } = req.params as { id: string };
    const body = UpdateUserBody.parse(req.body);
    const db = getDb();
    const u = (await db.select().from(users).where(eq(users.id, id)).limit(1))[0];
    if (!u) throw new NotFoundError('Пользователь не найден');
    const updates: Record<string, unknown> = {};
    if (body.displayName !== undefined) updates.displayName = body.displayName;
    if (body.role !== undefined) updates.role = body.role;
    if (body.isActive !== undefined) updates.isActive = body.isActive;
    if (body.avatarColor !== undefined) updates.avatarColor = body.avatarColor;
    if (body.password) updates.passwordHash = await hashPassword(body.password);
    updates.updatedAt = new Date();
    await db.update(users).set(updates as any).where(eq(users.id, id));
    if (body.password) {
      // Revoke other sessions
      await db.update(sessions).set({ revoked: true }).where(eq(sessions.userId, id));
    }
    await logActivity({
      userId: me.id,
      action: 'user_update',
      targetType: 'user',
      targetId: id,
      targetName: u.username,
      metadata: body,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? 'unknown',
    });
    return sanitizeUser((await db.select().from(users).where(eq(users.id, id)).limit(1))[0]!);
  });

  // Delete user
  app.delete('/api/admin/users/:id', async (req) => {
    const me = await app.requireAdmin(req);
    const { id } = req.params as { id: string };
    if (id === me.id) throw new BadRequestError('Нельзя удалить самого себя');
    const db = getDb();
    const u = (await db.select().from(users).where(eq(users.id, id)).limit(1))[0];
    if (!u) throw new NotFoundError('Пользователь не найден');
    await db.delete(users).where(eq(users.id, id));
    await logActivity({
      userId: me.id,
      action: 'user_delete',
      targetType: 'user',
      targetId: id,
      targetName: u.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? 'unknown',
    });
    return { ok: true };
  });

  // Recent login attempts
  app.get('/api/admin/login-attempts', async (req) => {
    await app.requireAdmin(req);
    const q = z.object({ limit: z.coerce.number().int().min(1).max(500).optional().default(100) }).parse(req.query);
    const db = getDb();
    const rows = await db
      .select()
      .from(loginAttempts)
      .orderBy(desc(loginAttempts.createdAt))
      .limit(q.limit);
    return rows;
  });

  // Update settings
  app.patch('/api/admin/settings', async (req) => {
    const me = await app.requireAdmin(req);
    const body = SettingsBody.parse(req.body);
    const updated = await updateSettings(body);
    await logActivity({
      userId: me.id,
      action: 'settings_update',
      targetType: 'system',
      targetId: null,
      targetName: 'app_settings',
      metadata: body,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? 'unknown',
    });
    return updated;
  });

  // Get settings (admin)
  app.get('/api/admin/settings', async (req) => {
    await app.requireAdmin(req);
    return getSettings();
  });
};

export default adminRoutes;
