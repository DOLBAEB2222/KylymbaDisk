import { statfs, stat } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';
import { logger } from '../lib/logger.js';
import { config } from '../config/index.js';
import type { DiskUsage } from '@kylymba/shared';

export interface DiskProbeSource {
  /** human-readable name */
  name: string;
  /** Resolve the current usage */
  probe(): Promise<Omit<DiskUsage, 'source' | 'checkedAt'>>;
}

/**
 * Use Node's native `statfs` to query the filesystem that contains `path`.
 * Works for any mounted FS: ext4, NTFS, NFS, SMB/CIFS, SSHFS, FUSE, etc.
 * (Not supported on Windows.)
 */
export class StatfsProbe implements DiskProbeSource {
  name = 'statfs';
  constructor(private readonly path: string) {}

  async probe(): Promise<Omit<DiskUsage, 'source' | 'checkedAt'>> {
    const target = isAbsolute(this.path) ? this.path : resolve(this.path);
    const s = await statfs(target);
    const bsize = Number(s.bsize) || 4096;
    const totalBytes = Number(s.blocks) * bsize;
    const freeBytes = Number(s.bfree) * bsize;
    const availableBytes = Number(s.bavail) * bsize;
    const usedBytes = totalBytes - freeBytes;
    return {
      totalBytes,
      usedBytes,
      freeBytes,
      availableBytes,
      mountPoints: [
        {
          mount: target,
          fstype: typeof s.type === 'string' ? s.type : 'unknown',
          total: totalBytes,
          used: usedBytes,
          free: availableBytes,
        },
      ],
    };
  }
}

interface AgentResponse {
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  availableBytes: number;
  hostname?: string;
  mountPoints?: Array<{ mount: string; fstype: string; total: number; used: number; free: number }>;
  timestamp?: number;
}

/**
 * Polls an external HTTP agent (running on the storage PC) for disk usage.
 * Use when the storage is on a different machine and there's no mount.
 * See `npm run agent` to start the bundled agent.
 */
export class AgentProbe implements DiskProbeSource {
  name = 'agent';
  private lastError: string | null = null;
  private lastSuccess = 0;

  constructor(
    private readonly url: string,
    private readonly auth?: string,
    private readonly timeoutMs = 5000,
  ) {}

  async probe(): Promise<Omit<DiskUsage, 'source' | 'checkedAt'>> {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (this.auth) headers.Authorization = `Bearer ${this.auth}`;
      const resp = await fetch(this.url, { signal: ctrl.signal, headers });
      if (!resp.ok) {
        throw new Error(`Agent returned HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as AgentResponse;
      this.lastSuccess = Date.now();
      this.lastError = null;
      return {
        totalBytes: data.totalBytes,
        usedBytes: data.usedBytes,
        freeBytes: data.freeBytes,
        availableBytes: data.availableBytes,
        mountPoints: data.mountPoints,
      };
    } catch (err) {
      this.lastError = (err as Error).message;
      throw err;
    } finally {
      clearTimeout(t);
    }
  }

  get health(): { ok: boolean; lastSuccess: number; lastError: string | null } {
    return {
      ok: this.lastSuccess > 0 && Date.now() - this.lastSuccess < 5 * 60_000,
      lastSuccess: this.lastSuccess,
      lastError: this.lastError,
    };
  }
}

export class DiskProbe {
  private current: DiskUsage | null = null;
  private interval: NodeJS.Timeout | null = null;
  private inFlight = false;

  constructor(
    private readonly statfsProbe: StatfsProbe,
    private readonly agentProbe: AgentProbe | null,
  ) {}

  start(): void {
    if (this.interval) return;
    void this.refresh();
    this.interval = setInterval(() => void this.refresh(), config.storage.probeIntervalMs);
    logger.info(
      {
        path: config.storage.path,
        agent: this.agentProbe ? config.storage.probeUrl : null,
        intervalMs: config.storage.probeIntervalMs,
      },
      'DiskProbe started',
    );
  }

  stop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  getCurrent(): DiskUsage | null {
    return this.current;
  }

  async refresh(): Promise<DiskUsage> {
    if (this.inFlight) {
      if (this.current) return this.current;
    }
    this.inFlight = true;
    try {
      const statfsResult = await this.statfsProbe.probe().catch((err) => {
        logger.warn({ err }, 'statfs probe failed');
        return null;
      });

      let agentResult: Omit<DiskUsage, 'source' | 'checkedAt'> | null = null;
      if (this.agentProbe) {
        agentResult = await this.agentProbe.probe().catch((err) => {
          logger.warn({ err: err.message }, 'agent probe failed');
          return null;
        });
      }

      const result: DiskUsage = mergeProbeResults(statfsResult, agentResult);
      this.current = result;
      return result;
    } finally {
      this.inFlight = false;
    }
  }
}

function mergeProbeResults(
  a: Omit<DiskUsage, 'source' | 'checkedAt'> | null,
  b: Omit<DiskUsage, 'source' | 'checkedAt'> | null,
): DiskUsage {
  if (a && b) {
    return {
      ...a,
      source: 'mixed',
      checkedAt: new Date().toISOString(),
      mountPoints: [...(a.mountPoints ?? []), ...(b.mountPoints ?? [])],
    };
  }
  if (a) {
    return { ...a, source: 'statfs', checkedAt: new Date().toISOString() };
  }
  if (b) {
    return { ...b, source: 'agent', checkedAt: new Date().toISOString() };
  }
  return {
    totalBytes: 0,
    usedBytes: 0,
    freeBytes: 0,
    availableBytes: 0,
    source: 'statfs',
    checkedAt: new Date().toISOString(),
  };
}

export function buildDiskProbe(): DiskProbe {
  const statfsProbe = new StatfsProbe(config.storage.path);
  const agentProbe = config.storage.probeUrl
    ? new AgentProbe(config.storage.probeUrl, config.storage.probeAuth)
    : null;
  return new DiskProbe(statfsProbe, agentProbe);
}
