import 'dotenv/config';
import { z } from 'zod';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Walk up from this file looking for the directory that contains the
// monorepo `package.json` (the one with `workspaces`). This works for
// both `tsx src/...` (dev) and `node dist/server/src/...` (prod) without
// hardcoding a relative path that differs between layouts.
function findProjectRoot(start: string): string {
  let cur = start;
  for (let i = 0; i < 8; i++) {
    const pkg = path.join(cur, 'package.json');
    if (existsSync(pkg)) {
      try {
        const txt = readFileSync(pkg, 'utf8');
        if (JSON.parse(txt).workspaces) return cur;
      } catch {
        // ignore unreadable / unparseable package.json
      }
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  // Fallback to process.cwd() if no workspace root found
  return process.cwd();
}
const projectRoot = findProjectRoot(__dirname);
const serverRoot = path.join(projectRoot, 'server');

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),

  STORAGE_PATH: z.string().default('./storage'),
  STORAGE_PROBE_URL: z.string().url().optional().or(z.literal('')).transform((v) => (v ? v : undefined)),
  STORAGE_PROBE_INTERVAL_MS: z.coerce.number().int().min(1000).default(30_000),
  STORAGE_PROBE_AUTH: z.string().optional().or(z.literal('')).transform((v) => (v ? v : undefined)),

  DATABASE_URL: z.string().default('./data/kylymba.db'),

  SESSION_SECRET: z
    .string()
    .min(32, 'SESSION_SECRET must be at least 32 characters')
    .default('change-me-please-this-is-a-development-default-key-32+chars'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).default(168),
  COOKIE_SECURE: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),

  ARGON2_MEMORY_COST: z.coerce.number().int().min(1024).default(65_536),
  ARGON2_TIME_COST: z.coerce.number().int().min(1).default(3),
  ARGON2_PARALLELISM: z.coerce.number().int().min(1).default(2),
  MAX_LOGIN_ATTEMPTS: z.coerce.number().int().min(1).default(10),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).default(15),
  TOTP_CHALLENGE_TTL_SEC: z.coerce.number().int().min(30).default(300),
  TOTP_CHALLENGE_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(5),
  LOGIN_ATTEMPT_RETENTION_HOURS: z.coerce.number().int().min(1).default(168),
  AUTH_CLEANUP_INTERVAL_MS: z.coerce.number().int().min(1_000).default(60_000),

  MAX_FILE_SIZE: z.coerce.number().int().min(1024).default(10 * 1024 * 1024 * 1024),
  MAX_CHUNK_SIZE: z.coerce.number().int().min(1024 * 1024).default(32 * 1024 * 1024),
  UPLOAD_TMP_DIR: z.string().default('./tmp'),

  THUMBNAILS_DIR: z.string().default('./thumbnails'),
  ENABLE_HLS: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
  HLS_SEGMENT_TIME: z.coerce.number().int().min(2).max(60).default(6),
  PREVIEW_MAX_IMAGE_DIM: z.coerce.number().int().min(256).default(2048),
  ENABLE_NSFW_FILTER: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),

  RATE_LIMIT_LOGIN_PER_MIN: z.coerce.number().int().min(1).default(5),
  RATE_LIMIT_LOGIN_WINDOW_MIN: z.coerce.number().int().min(1).default(15),
  RATE_LIMIT_UPLOAD_PER_MIN: z.coerce.number().int().min(1).default(30),
  RATE_LIMIT_GLOBAL_PER_MIN: z.coerce.number().int().min(10).default(600),

  // System dashboard (/api/system)
  SYSTEM_DASHBOARD_HOST: z.string().default('api.localhost'),
  SYSTEM_DYNAMIC_TICK_MS: z.coerce.number().int().min(500).max(60_000).default(2_000),
  SYSTEM_SPEEDTEST_CACHE_MS: z.coerce.number().int().min(60_000).default(10 * 60_000),
  SYSTEM_SPEEDTEST_URL: z
    .string()
    .url()
    .optional()
    .or(z.literal(''))
    .default('https://speed.cloudflare.com/__down?bytes=100000000'),
  SYSTEM_STATIC_TTL_MS: z.coerce.number().int().min(60_000).default(5 * 60_000),
  SYSTEM_WAN_CACHE_MS: z.coerce.number().int().min(60_000).default(5 * 60_000),
  SYSTEM_WAN_CACHE_FAIL_MS: z.coerce.number().int().min(1_000).default(60_000),
  SYSTEM_SPEEDTEST_RETENTION_MS: z.coerce.number().int().min(60_000).default(24 * 60 * 60_000),

  // Comma-separated list of trusted reverse-proxy IPs/CIDRs. X-Forwarded-For
  // is only honored from these. With `true` (legacy) every client can spoof
  // its IP, which would also break TOTP IP binding — defaults to loopback +
  // linklocal + uniquelocal so it Just Works in dev and behind a typical
  // reverse proxy on the same host.
  TRUST_PROXY: z
    .string()
    .default('loopback, linklocal, uniquelocal')
    .transform((v) => v === 'true' ? true : v.split(',').map((s) => s.trim()).filter(Boolean)),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  console.error(parsed.error.format());
  process.exit(1);
}

const env = parsed.data;

function resolvePath(p: string): string {
  if (path.isAbsolute(p)) return p;
  return path.resolve(projectRoot, p);
}

export const config = {
  env: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  isDevelopment: env.NODE_ENV === 'development',
  isTest: env.NODE_ENV === 'test',
  host: env.HOST,
  port: env.PORT,
  webOrigin: env.WEB_ORIGIN,

  storage: {
    path: resolvePath(env.STORAGE_PATH),
    probeUrl: env.STORAGE_PROBE_URL,
    probeIntervalMs: env.STORAGE_PROBE_INTERVAL_MS,
    probeAuth: env.STORAGE_PROBE_AUTH,
  },

  database: {
    url: env.DATABASE_URL.startsWith('file:') ? env.DATABASE_URL : `file:${resolvePath(env.DATABASE_URL)}`,
  },

  session: {
    secret: env.SESSION_SECRET,
    ttlMs: env.SESSION_TTL_HOURS * 60 * 60 * 1000,
    cookieSecure: env.COOKIE_SECURE,
  },

  auth: {
    argon2: {
      memoryCost: env.ARGON2_MEMORY_COST,
      timeCost: env.ARGON2_TIME_COST,
      parallelism: env.ARGON2_PARALLELISM,
    },
    maxLoginAttempts: env.MAX_LOGIN_ATTEMPTS,
    lockoutMs: env.LOGIN_LOCKOUT_MINUTES * 60 * 1000,
    totpChallengeTtlMs: env.TOTP_CHALLENGE_TTL_SEC * 1000,
    totpChallengeMaxAttempts: env.TOTP_CHALLENGE_MAX_ATTEMPTS,
    loginAttemptRetentionMs: env.LOGIN_ATTEMPT_RETENTION_HOURS * 60 * 60 * 1000,
    cleanupIntervalMs: env.AUTH_CLEANUP_INTERVAL_MS,
  },

  upload: {
    maxFileSize: env.MAX_FILE_SIZE,
    maxChunkSize: env.MAX_CHUNK_SIZE,
    tmpDir: resolvePath(env.UPLOAD_TMP_DIR),
  },

  media: {
    thumbnailsDir: resolvePath(env.THUMBNAILS_DIR),
    enableHls: env.ENABLE_HLS,
    hlsSegmentTime: env.HLS_SEGMENT_TIME,
    previewMaxImageDim: env.PREVIEW_MAX_IMAGE_DIM,
    enableNsfw: env.ENABLE_NSFW_FILTER,
  },

  rateLimit: {
    loginPerMin: env.RATE_LIMIT_LOGIN_PER_MIN,
    loginWindowMs: env.RATE_LIMIT_LOGIN_WINDOW_MIN * 60 * 1000,
    uploadPerMin: env.RATE_LIMIT_UPLOAD_PER_MIN,
    globalPerMin: env.RATE_LIMIT_GLOBAL_PER_MIN,
  },

  system: {
    dashboardHost: env.SYSTEM_DASHBOARD_HOST,
    dynamicTickMs: env.SYSTEM_DYNAMIC_TICK_MS,
    speedtestCacheMs: env.SYSTEM_SPEEDTEST_CACHE_MS,
    speedtestUrl: env.SYSTEM_SPEEDTEST_URL,
    staticTtlMs: env.SYSTEM_STATIC_TTL_MS,
    wanCacheMs: env.SYSTEM_WAN_CACHE_MS,
    wanCacheFailMs: env.SYSTEM_WAN_CACHE_FAIL_MS,
    speedtestRetentionMs: env.SYSTEM_SPEEDTEST_RETENTION_MS,
  },

  trustProxy: env.TRUST_PROXY,

  logging: {
    level: env.LOG_LEVEL,
  },

  root: projectRoot,
  serverRoot,
} as const;

export type Config = typeof config;
