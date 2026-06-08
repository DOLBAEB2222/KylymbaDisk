import { nanoid } from 'nanoid';
import { getDb } from '../db/client.js';
import { activityLog, users } from '../db/schema.js';
import { eq, desc, and, gte, sql } from 'drizzle-orm';
import type { ActivityEntry, HeatmapData } from '@kylymba/shared';

export type ActivityAction =
  | 'login'
  | 'logout'
  | 'login_failed'
  | 'register'
  | 'upload'
  | 'upload_failed'
  | 'download'
  | 'view'
  | 'preview'
  | 'rename'
  | 'move'
  | 'delete'
  | 'restore'
  | 'purge'
  | 'create_folder'
  | 'share_create'
  | 'share_revoke'
  | 'share_download'
  | 'tag_add'
  | 'tag_remove'
  | 'star'
  | 'unstar'
  | 'version_create'
  | 'settings_update'
  | 'user_create'
  | 'user_update'
  | 'user_delete'
  | 'password_change'
  | 'totp_enable'
  | 'totp_disable';

type ActivityTargetType = 'file' | 'folder' | 'user' | 'share' | 'system' | 'auth';

type WebSocketBroadcaster = (payload: unknown) => void;
let broadcast: WebSocketBroadcaster | null = null;

export function setActivityBroadcaster(fn: WebSocketBroadcaster | null) {
  broadcast = fn;
}

export async function logActivity(input: {
  userId: string | null;
  action: ActivityAction;
  targetType: ActivityTargetType;
  targetId?: string | null;
  targetName?: string | null;
  metadata?: Record<string, unknown> | null;
  ip?: string;
  userAgent?: string;
}): Promise<ActivityEntry | null> {
  const db = getDb();
  let username = 'anonymous';
  let userColor = '#8B8B9A';
  if (input.userId) {
    const u = (await db.select({ username: users.username, color: users.avatarColor }).from(users).where(eq(users.id, input.userId)).limit(1))[0];
    if (u) {
      username = u.username;
      userColor = u.color;
    }
  }

  const id = nanoid();
  await db.insert(activityLog).values({
    id,
    userId: input.userId,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    metadata: input.metadata ?? null,
    ip: input.ip ?? 'unknown',
    userAgent: input.userAgent ?? null,
  });

  const entry: ActivityEntry = {
    id,
    userId: input.userId ?? 'system',
    username,
    userColor,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    targetName: input.targetName ?? null,
    metadata: input.metadata ?? null,
    ip: input.ip ?? 'unknown',
    createdAt: new Date().toISOString(),
  };

  if (broadcast) {
    try {
      broadcast({ type: 'activity', entry });
    } catch {
      // ignore
    }
  }

  return entry;
}

export async function listActivity(limit = 100, beforeId?: string) {
  const db = getDb();
  const rows = await db
    .select({
      activity: activityLog,
      username: users.username,
      userColor: users.avatarColor,
    })
    .from(activityLog)
    .leftJoin(users, eq(activityLog.userId, users.id))
    .orderBy(desc(activityLog.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    id: r.activity.id,
    userId: r.activity.userId ?? 'system',
    username: r.username ?? 'system',
    userColor: r.userColor ?? '#8B8B9A',
    action: r.activity.action,
    targetType: r.activity.targetType,
    targetId: r.activity.targetId,
    targetName: null,
    metadata: r.activity.metadata as Record<string, unknown> | null,
    ip: r.activity.ip,
    createdAt: r.activity.createdAt.toISOString(),
  })) as ActivityEntry[];
}

export async function getHeatmap(days = 30): Promise<HeatmapData> {
  const db = getDb();
  const since = new Date(Date.now() - days * 24 * 3600 * 1000);
  const rows = await db
    .select({
      ts: activityLog.createdAt,
      action: activityLog.action,
    })
    .from(activityLog)
    .where(gte(activityLog.createdAt, since));

  const cells: Array<{ day: number; hour: number; count: number; bytes: number }> = [];
  for (let d = 0; d < days; d++) {
    for (let h = 0; h < 24; h++) {
      cells.push({ day: d, hour: h, count: 0, bytes: 0 });
    }
  }
  const cellMap = new Map<string, { count: number; bytes: number }>();
  for (const c of cells) cellMap.set(`${c.day}:${c.hour}`, c);

  let max = 0;
  let total = 0;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  for (const r of rows) {
    const t = r.ts.getTime();
    const diff = startOfToday - t;
    const dayIdx = days - 1 - Math.floor(diff / (24 * 3600 * 1000));
    if (dayIdx < 0 || dayIdx >= days) continue;
    const hour = new Date(t).getHours();
    const key = `${dayIdx}:${hour}`;
    const cell = cellMap.get(key);
    if (cell) {
      cell.count++;
      total++;
      if (cell.count > max) max = cell.count;
    }
  }
  return { cells, maxCount: max, total, days };
}
