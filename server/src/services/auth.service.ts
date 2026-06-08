import argon2 from 'argon2';
import { z } from 'zod';
import { config } from '../config/index.js';
import { UnauthorizedError, TooManyRequestsError } from '../lib/errors.js';
import { getDb } from '../db/client.js';
import { users, sessions, loginAttempts, totpChallenges } from '../db/schema.js';
import { eq, ne, and, gt, desc, sql, lte, lt } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import crypto from 'node:crypto';
import { logger } from '../lib/logger.js';

const LoginSchema = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(256),
  csrfToken: z.string().min(1).max(128),
});

const TOTPLoginSchema = z.object({
  challengeId: z.string().min(8).max(64),
  totpCode: z.string().regex(/^\d{6}$/),
});

const TOTP_CHALLENGE_TTL_MS = config.auth.totpChallengeTtlMs;
const TOTP_CHALLENGE_MAX_ATTEMPTS = config.auth.totpChallengeMaxAttempts;

// Pre-computed argon2id hash of a random 64-char string, used as a
// constant-time decoy when the user does not exist, is inactive, or is
// locked. Computed once at module load with the same argon2 params as
// real users so verification cost is identical (no username-enumeration
// timing oracle). The cleartext is never stored anywhere.
const DECOY_CLEARTEXT = crypto.randomBytes(32).toString('hex');
const DECOY_HASH_PROMISE: Promise<string> = hashPassword(DECOY_CLEARTEXT);
void DECOY_CLEARTEXT; // ensure not GC'd before first use; no other use

// Username shape used by `recordLoginAttempt` to drop passwords mistakenly
// typed into the username field. Anything outside the allowed charset is
// stored as "<invalid>" so it never lands in the audit table.
const USERNAME_VALID_RE = /^[a-zA-Z0-9_.-]{1,64}$/;

export type LoginResult =
  | { kind: 'ok'; user: ReturnType<typeof sanitizeUser>; session: { sessionId: string; token: string; expiresAt: Date } }
  | { kind: 'totp_required'; challengeId: string; expiresAt: Date };

export interface AuthContext {
  userId: string;
  sessionId: string;
}

const AVATAR_COLORS = [
  '#A855F7', '#EF4444', '#F97316', '#EAB308', '#22C55E',
  '#06B6D4', '#3B82F6', '#EC4899', '#8B5CF6', '#14B8A6',
];

export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]!;
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: config.auth.argon2.memoryCost,
    timeCost: config.auth.argon2.timeCost,
    parallelism: config.auth.argon2.parallelism,
  });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch (err) {
    logger.warn({ err }, 'argon2 verify failed');
    return false;
  }
}

function randomChallengeId(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(24).toString('base64url');
  return { raw, hash: hashToken(raw) };
}

export async function createTotpChallenge(userId: string, ip: string, userAgent: string): Promise<{ id: string; expiresAt: Date }> {
  const db = getDb();
  // Invalidate previous challenges for this user (only one outstanding at a time).
  await db.delete(totpChallenges).where(eq(totpChallenges.userId, userId));
  const { raw, hash } = randomChallengeId();
  const expiresAt = new Date(Date.now() + TOTP_CHALLENGE_TTL_MS);
  await db.insert(totpChallenges).values({
    id: nanoid(),
    userId,
    challengeHash: hash,
    ip,
    userAgent,
    attempts: 0,
    createdAt: new Date(),
    expiresAt,
  });
  return { id: raw, expiresAt };
}

/**
 * Peek at a TOTP challenge: fetch the row (validating hash, expiry, attempt
 * cap, IP and UA binding) without consuming it. The caller must follow up
 * with `claimTotpChallenge` on success or `bumpTotpAttempt` on failure.
 * Splitting consume-from-verify means a single wrong code does NOT burn
 * the whole challenge: the user gets TOTP_CHALLENGE_MAX_ATTEMPTS tries.
 */
export async function peekTotpChallenge(
  challengeId: string,
  ip: string,
  userAgent: string,
): Promise<{ id: string; userId: string }> {
  const db = getDb();
  const challengeHash = hashToken(challengeId);
  const rows = await db
    .select()
    .from(totpChallenges)
    .where(
      and(
        eq(totpChallenges.challengeHash, challengeHash),
        gt(totpChallenges.expiresAt, new Date()),
        lt(totpChallenges.attempts, TOTP_CHALLENGE_MAX_ATTEMPTS),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) {
    throw new UnauthorizedError('Челлендж устарел, отсутствует или исчерпан — войдите заново');
  }
  if (row.ip !== ip || (row.userAgent ?? '') !== (userAgent ?? '')) {
    await db.delete(totpChallenges).where(eq(totpChallenges.id, row.id));
    throw new UnauthorizedError('Челлендж был выдан с другого устройства');
  }
  return { id: row.id, userId: row.userId };
}

/**
 * Atomic one-shot claim. Sets attempts=MAX and returns true if the row
 * was still under the cap (i.e. the caller wins the race). If false, the
 * caller is the loser of a parallel attempt and must not create a session.
 */
export async function claimTotpChallenge(challengeRowId: string): Promise<boolean> {
  const db = getDb();
  const claimed = await db
    .update(totpChallenges)
    .set({ attempts: TOTP_CHALLENGE_MAX_ATTEMPTS })
    .where(
      and(eq(totpChallenges.id, challengeRowId), lt(totpChallenges.attempts, TOTP_CHALLENGE_MAX_ATTEMPTS)),
    )
    .returning({ id: totpChallenges.id });
  return claimed.length === 1;
}

/** Increment the attempt counter after a wrong TOTP code. */
export async function bumpTotpAttempt(challengeRowId: string): Promise<void> {
  const db = getDb();
  await db
    .update(totpChallenges)
    .set({ attempts: sql`${totpChallenges.attempts} + 1` })
    .where(eq(totpChallenges.id, challengeRowId));
}

// Periodic cleanup of expired challenges (best-effort).
export async function purgeExpiredChallenges(): Promise<void> {
  const db = getDb();
  await db.delete(totpChallenges).where(lte(totpChallenges.expiresAt, new Date()));
}

export async function login(input: z.infer<typeof LoginSchema>, ip: string, userAgent: string): Promise<LoginResult> {
  const data = LoginSchema.parse(input);
  const db = getDb();

  // 1. Brute-force check: count recent failed attempts from this IP+username
  const since = Date.now() - config.rateLimit.loginWindowMs;
  const recentFailed = await db
    .select({ count: sql<number>`count(*)` })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.username, data.username),
        eq(loginAttempts.ip, ip),
        eq(loginAttempts.success, false),
        gt(loginAttempts.createdAt, new Date(since)),
      ),
    );
  const failedCount = Number(recentFailed[0]?.count ?? 0);
  if (failedCount >= config.auth.maxLoginAttempts) {
    throw new TooManyRequestsError('Слишком много неудачных попыток. Подождите 15 минут.');
  }

  // 2. Find user (single query).
  const user = (await db.select().from(users).where(eq(users.username, data.username)).limit(1))[0];

  // 3. Branchless checks. The point: do NOT return early on "no user" or
  //    "locked" — always run argon2.verify against either the real hash or
  //    a pre-computed decoy so the wall-clock time cannot be used to
  //    distinguish the four failure modes (no user / inactive / locked /
  //    wrong password). All four also share a single error message +
  //    status, so no error-oracle either.
  const isUsable = !!(user && user.isActive);
  const isLocked = !!(user?.lockedUntil && user.lockedUntil.getTime() > Date.now());
  const realOrDecoyHash = isUsable && !isLocked ? user!.passwordHash : await DECOY_HASH_PROMISE;
  const argonOk = await verifyPassword(realOrDecoyHash, data.password);

  if (!isUsable || isLocked || !argonOk) {
    if (user && isUsable && !isLocked) {
      // Real wrong-pw on a live, unlocked account. Atomic SQL increment —
      // no read-modify-write race where two parallel requests would each
      // read failedAttempts=0, compute 1, and write 1, bypassing the
      // lockout threshold. The CASE WHEN keeps the existing lockedUntil
      // value unless this very increment crosses the cap.
      const max = config.auth.maxLoginAttempts;
      const lockUntilMs = Date.now() + config.auth.lockoutMs;
      await db
        .update(users)
        .set({
          failedAttempts: sql`${users.failedAttempts} + 1`,
          lockedUntil: sql`CASE WHEN ${users.failedAttempts} + 1 >= ${max} THEN ${lockUntilMs} ELSE ${users.lockedUntil} END`,
        })
        .where(eq(users.id, user.id));
    }
    await recordLoginAttempt(data.username, ip, userAgent, false);
    throw new UnauthorizedError('Неверный логин или пароль');
  }

  // 4. TOTP — issue a one-shot challenge instead of a session.
  //    We DO NOT create a session or set a cookie here. The client must complete
  //    /api/auth/login/totp within 5 minutes.
  if (user!.totpEnabled) {
    const challenge = await createTotpChallenge(user!.id, ip, userAgent);
    // Mark successful password (so the user is not penalized for TOTP typos).
    await db
      .update(users)
      .set({ failedAttempts: 0, lockedUntil: null })
      .where(eq(users.id, user!.id));
    return { kind: 'totp_required', challengeId: challenge.id, expiresAt: challenge.expiresAt };
  }

  // 5. Success — reset counters, create session
  await db
    .update(users)
    .set({ failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date(), lastLoginIp: ip })
    .where(eq(users.id, user!.id));
  await recordLoginAttempt(data.username, ip, userAgent, true);

  const session = await createSession(user!.id, ip, userAgent);
  return { kind: 'ok', user: sanitizeUser(user!), session };
}

export async function completeTotpLogin(
  input: z.infer<typeof TOTPLoginSchema>,
  ip: string,
  userAgent: string,
): Promise<LoginResult> {
  const data = TOTPLoginSchema.parse(input);
  const db = getDb();
  // Peek (does NOT consume). Caller must claim on success or bump on failure.
  const challenge = await peekTotpChallenge(data.challengeId, ip, userAgent);
  const user = (await db.select().from(users).where(eq(users.id, challenge.userId)).limit(1))[0];
  if (!user || !user.isActive || !user.totpEnabled || !user.totpSecret) {
    await db.delete(totpChallenges).where(eq(totpChallenges.id, challenge.id));
    throw new UnauthorizedError('2FA не настроена');
  }
  const { verifyTotp } = await import('./totp.service.js');
  let totpOk = false;
  try {
    totpOk = verifyTotp(user.totpSecret, data.totpCode);
  } catch {
    totpOk = false;
  }
  if (!totpOk) {
    await bumpTotpAttempt(challenge.id);
    throw new UnauthorizedError('Неверный код 2FA');
  }
  // Race-safe: only one parallel success can claim the row.
  const claimed = await claimTotpChallenge(challenge.id);
  if (!claimed) {
    throw new UnauthorizedError('Челлендж уже использован');
  }
  await db.delete(totpChallenges).where(eq(totpChallenges.id, challenge.id));
  await db
    .update(users)
    .set({ failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date(), lastLoginIp: ip })
    .where(eq(users.id, user.id));
  await recordLoginAttempt(user.username, ip, userAgent, true);
  const session = await createSession(user.id, ip, userAgent);
  return { kind: 'ok', user: sanitizeUser(user), session };
}

export async function recordLoginAttempt(
  username: string,
  ip: string,
  userAgent: string,
  success: boolean,
): Promise<void> {
  const db = getDb();
  // Sanitize: anything outside the username charset (e.g. a password
  // mistyped into the username field) is stored as "<invalid>" so the
  // password never lands in the audit table.
  const safeUsername = USERNAME_VALID_RE.test(username) ? username : '<invalid>';
  await db.insert(loginAttempts).values({
    id: nanoid(),
    username: safeUsername,
    ip,
    userAgent,
    success,
  });
  // Old attempts are reaped by `purgeLoginAttempts`, called from a single
  // setInterval in the auth routes plugin (avoids per-request table scans).
}

export async function purgeLoginAttempts(): Promise<void> {
  const db = getDb();
  // < (strict) so rows exactly at the retention boundary get cleaned on the
  // next pass.
  await db
    .delete(loginAttempts)
    .where(lt(loginAttempts.createdAt, new Date(Date.now() - config.auth.loginAttemptRetentionMs)));
}

export async function createSession(userId: string, ip: string, userAgent: string) {
  const db = getDb();
  const sessionId = nanoid();
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + config.session.ttlMs);

  await db.insert(sessions).values({
    id: sessionId,
    userId,
    tokenHash,
    ip,
    userAgent,
    expiresAt,
    lastSeenAt: new Date(),
  });

  return { sessionId, token, expiresAt };
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface SessionUser {
  id: string;
  username: string;
  displayName: string | null;
  role: 'admin' | 'user';
  avatarColor: string;
  sessionId: string;
  sessionExpiresAt: Date;
}

export async function getSessionUser(token: string): Promise<SessionUser | null> {
  const db = getDb();
  const tokenHash = hashToken(token);
  const rows = await db
    .select({
      session: sessions,
      user: users,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), eq(sessions.revoked, false), gt(sessions.expiresAt, new Date())))
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  if (!row.user.isActive) return null;

  // Sliding expiration: bump lastSeenAt
  await db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, row.session.id));

  return {
    id: row.user.id,
    username: row.user.username,
    displayName: row.user.displayName,
    role: row.user.role,
    avatarColor: row.user.avatarColor,
    sessionId: row.session.id,
    sessionExpiresAt: row.session.expiresAt,
  };
}

export async function revokeSession(sessionId: string): Promise<void> {
  const db = getDb();
  await db.update(sessions).set({ revoked: true }).where(eq(sessions.id, sessionId));
}

export async function revokeAllUserSessions(userId: string, exceptSessionId?: string): Promise<void> {
  const db = getDb();
  const where = exceptSessionId
    ? and(eq(sessions.userId, userId), ne(sessions.id, exceptSessionId))
    : eq(sessions.userId, userId);
  await db.update(sessions).set({ revoked: true }).where(where);
}

export async function listUserSessions(userId: string, currentSessionId: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.userId, userId), eq(sessions.revoked, false), gt(sessions.expiresAt, new Date())))
    .orderBy(desc(sessions.lastSeenAt));
  return rows.map((s) => ({
    id: s.id,
    ip: s.ip,
    userAgent: s.userAgent,
    createdAt: s.createdAt.toISOString(),
    expiresAt: s.expiresAt.toISOString(),
    current: s.id === currentSessionId,
  }));
}

export function sanitizeUser(u: typeof users.$inferSelect) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    totpEnabled: u.totpEnabled,
    avatarColor: u.avatarColor,
    createdAt: u.createdAt.toISOString(),
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
  };
}
