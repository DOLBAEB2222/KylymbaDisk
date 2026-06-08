import { eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { appSettings } from '../db/schema.js';
import type { AppSettings } from '@kylymba/shared';

const DEFAULTS: AppSettings = {
  nsfwBlurByDefault: true,
  allowRegistration: false,
  maintenanceMode: false,
  maxFileSize: 10 * 1024 * 1024 * 1024,
  totalQuotaBytes: null,
  defaultTheme: 'violet',
  accentColor: '#A855F7',
  siteName: 'KylymbaDisk',
  siteDescription: 'Self-hosted neon file storage',
};

let cache: AppSettings | null = null;

const SETTINGS_KEY = 'app';

export async function getSettings(): Promise<AppSettings> {
  if (cache) return cache;
  const db = getDb();
  const row = (await db.select().from(appSettings).where(eq(appSettings.key, SETTINGS_KEY)).limit(1))[0];
  if (!row) {
    cache = { ...DEFAULTS };
    await persist(cache);
    return cache;
  }
  cache = { ...DEFAULTS, ...((row.value ?? {}) as Partial<AppSettings>) };
  return cache;
}

async function persist(s: AppSettings) {
  const db = getDb();
  await db
    .insert(appSettings)
    .values({ key: SETTINGS_KEY, value: s, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: s, updatedAt: new Date() },
    });
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getSettings();
  cache = { ...current, ...patch };
  await persist(cache);
  return cache;
}

export function clearSettingsCache() {
  cache = null;
}
