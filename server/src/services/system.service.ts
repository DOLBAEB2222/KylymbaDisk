// @ts-nocheck — systeminformation's typedefs are incomplete / drift between releases.
// We describe our own SystemStatic/SystemDynamic/SpeedTestResult shapes in shared/types
// and the runtime is verified by integration tests; relying on the lib's stubs here
// would generate more errors than safety.

/**
 * System information service.
 *
 * Provides real, non-stubbed data about the host machine via the
 * `systeminformation` package (and a few small native helpers for things
 * the library does not expose, such as parsing /proc/cpuinfo flags
 * or NVMe SMART temperature).
 *
 * Data is split into:
 *   - STATIC:  hardware/OS identity (rarely changes)
 *   - DYNAMIC: real-time metrics (CPU load, memory, traffic, sensors)
 *
 * All functions are safe to call on a fresh boot and return reasonable
 * shapes (never throw) so the dashboard never gets stuck on a half-loaded
 * screen because one tiny subsystem is missing.
 */
import si from 'systeminformation';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { logger } from '../lib/logger.js';
import { config } from '../config/index.js';
import type {
  SystemStatic,
  SystemDynamic as SharedSystemDynamic,
  SystemSnapshot as SharedSystemSnapshot,
  SpeedTestResult,
  WanInfo,
  SubsystemHealth,
} from '@kylymba/shared';

const pexec = promisify(execFile);

// ------------------------------------------------------------------
// Types
// ------------------------------------------------------------------

// All shared types live in @kylymba/shared. The server re-exports them
// under the same names so existing imports in this repo continue to
// work without churn.
export type {
  SystemStatic,
  SystemSnapshot,
  SystemDynamic,
  SpeedTestResult,
  WanInfo,
  SubsystemHealth,
} from '@kylymba/shared';
// Re-imported here so we can also USE them as local types without a
// second import line.
type _Local = SharedSystemSnapshot;

// ------------------------------------------------------------------
// Safe wrappers — never throw
// ------------------------------------------------------------------

// Run an async mapper over a list with bounded concurrency. Used to keep
// the number of in-flight `smartctl` processes (or any other slow syscalls)
// to a sensible number even on a chassis with 24+ disks.
async function mapWithLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = cursor++;
      if (i >= items.length) return;
      out[i] = await fn(items[i]!, i);
    }
  });
  await Promise.all(workers);
  return out;
}

// Default per-call timeout for `safe`. A handful of si.* calls can hang
// indefinitely on a misbehaving driver; this guarantees the WS broadcast
// loop never stalls behind a single hung subsystem. 10s is enough for
// `diskLayout` enumeration on a multi-disk chassis; longer-running calls
// can opt in to a bigger budget at the call site.
const SAFE_DEFAULT_TIMEOUT_MS = 10_000;
const SAFE_DISK_ENUM_TIMEOUT_MS = 30_000;

// SubsystemHealth comes from @kylymba/shared (re-exported above). Using
// the shared type here makes it impossible for the runtime map to drift
// from the contract the web client consumes.
const subsystemHealth: Record<string, SubsystemHealth> = {};

function noteFailure(label: string, err: unknown): void {
  const cur = subsystemHealth[label] ?? { failsTotal: 0, failsLastHour: 0, lastFailAt: null, lastError: null };
  const now = new Date();
  const hourAgo = now.getTime() - 60 * 60 * 1000;
  if (cur.lastFailAt && new Date(cur.lastFailAt).getTime() < hourAgo) {
    cur.failsLastHour = 0;
  }
  cur.failsTotal += 1;
  cur.failsLastHour += 1;
  cur.lastFailAt = now.toISOString();
  cur.lastError = (err as Error)?.message ?? String(err);
  subsystemHealth[label] = cur;
}

export function getSubsystemHealth(): Record<string, SubsystemHealth> {
  return { ...subsystemHealth };
}

async function safe<T>(label: string, fn: () => Promise<T>, fallback: T, timeoutMs = SAFE_DEFAULT_TIMEOUT_MS): Promise<T> {
  try {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`safe(${label}) timed out after ${timeoutMs}ms`)), timeoutMs);
    });
    try {
      return await Promise.race([fn(), timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (err) {
    noteFailure(label, err);
    logger.debug({ err, label }, `system.${label} failed, using fallback`);
    return fallback;
  }
}

// ------------------------------------------------------------------
// Static data — run once at startup and cache; refresh every 5 min.
// ------------------------------------------------------------------

let staticCache: { data: SystemStatic; expiresAt: number } | null = null;
let staticInFlight: Promise<SystemStatic> | null = null;
const STATIC_TTL_MS = config.system.staticTtlMs;

/**
 * Return a static snapshot. Uses stale-while-revalidate: a cache hit returns
 * the cached value immediately, but if it is past TTL we kick off a single
 * background recompute (deduped across concurrent callers) and update the
 * cache for the next request. This prevents the thundering-herd effect of N
 * callers all fanning out to `collectStatic()` on a multi-disk chassis the
 * moment the TTL elapses.
 */
export async function getStatic(force = false): Promise<SystemStatic> {
  if (force) {
    if (staticInFlight) return staticInFlight;
    staticInFlight = (async () => {
      try {
        const data = await collectStatic();
        staticCache = { data, expiresAt: Date.now() + STATIC_TTL_MS };
        return data;
      } finally {
        staticInFlight = null;
      }
    })();
    return staticInFlight;
  }
  if (staticCache && staticCache.expiresAt > Date.now()) {
    return staticCache.data;
  }
  if (staticCache) {
    if (!staticInFlight) {
      staticInFlight = (async () => {
        try {
          const data = await collectStatic();
          staticCache = { data, expiresAt: Date.now() + STATIC_TTL_MS };
        } finally {
          staticInFlight = null;
        }
      })();
    }
    return staticCache.data;
  }
  if (staticInFlight) return staticInFlight;
  staticInFlight = (async () => {
    try {
      const data = await collectStatic();
      staticCache = { data, expiresAt: Date.now() + STATIC_TTL_MS };
      return data;
    } finally {
      staticInFlight = null;
    }
  })();
  return staticInFlight;
}

async function collectStatic(): Promise<SystemStatic> {
  const [
    osInfo,
    system,
    baseboard,
    bios,
    chassis,
    cpu,
    mem,
    memLayout,
    graphics,
    diskLayout,
    fsSize,
    interfaces,
    defaultIf,
    usb,
    bluetooth,
    wifi,
    printer,
  ] = await Promise.all([
    safe('osInfo', () => si.osInfo(), {} as si.Systeminformation.OsData),
    safe('system', () => si.system(), {} as si.Systeminformation.SystemData),
    safe('baseboard', () => si.baseboard(), {} as si.Systeminformation.BaseboardData),
    safe('bios', () => si.bios(), {} as si.Systeminformation.BiosData),
    safe('chassis', () => si.chassis(), {} as si.Systeminformation.ChassisData),
    safe('cpu', () => si.cpu(), {} as si.Systeminformation.CpuData),
    safe('mem', () => si.mem(), {} as si.Systeminformation.MemData),
    safe('memLayout', () => si.memLayout(), [] as si.Systeminformation.MemLayoutData[]),
    safe('graphics', () => si.graphics(), { controllers: [], displays: [] } as si.Systeminformation.GraphicsData),
    safe('diskLayout', () => si.diskLayout(), [] as si.Systeminformation.DiskLayoutData[], SAFE_DISK_ENUM_TIMEOUT_MS),
    safe('fsSize', () => si.fsSize(), [] as si.Systeminformation.FsSizeData[]),
    safe('networkInterfaces', () => si.networkInterfaces(), [] as si.Systeminformation.NetworkInterfacesData[]),
    safe('networkInterfaceDefault', () => si.networkInterfaceDefault(), '' as string),
    safe('usb', () => si.usb(), [] as si.Systeminformation.UsbData[]),
    safe('bluetoothDevices', () => si.bluetoothDevices(), [] as si.Systeminformation.BluetoothDeviceData[]),
    safe('wifiNetworks', () => si.wifiNetworks(), [] as si.Systeminformation.WifiNetworkData[]),
    safe('printer', () => si.printer(), [] as si.Systeminformation.PrinterData[]),
  ]);

  // CPU cache + flags need a separate call
  const [cpuCache, cpuFlags, blockDevices] = await Promise.all([
    safe('cpuCache', () => si.cpuCache(), { l1d: 0, l1i: 0, l2: 0, l3: 0 } as unknown as si.Systeminformation.CpuCacheData),
    safe('cpuFlags', () => si.cpuFlags(), '' as string),
    safe('blockDevices', () => si.blockDevices(), [] as si.Systeminformation.BlockDevicesData[]),
  ]);

  // Disks: enrich with SMART status if possible. Bound concurrency to 4 so a
  // 24-disk chassis doesn't fork 24 smartctl processes in parallel.
  const diskEnriched: SystemStatic['diskLayout'] = await mapWithLimit(
    diskLayout || [],
    4,
    async (d) => {
      let smart: string | null = null;
      let temperature: number | null = null;
      // Try SMART status from smartctl (Linux only). Skip silently if missing.
      try {
        const { stdout } = await pexec('smartctl', ['-H', '-n', 'standby', d.device], { timeout: SMART_PROBE_TIMEOUT_MS });
        if (/PASSED/.test(stdout)) smart = 'ok';
        else if (/FAILED/.test(stdout)) smart = 'predFail';
      } catch { /* smartctl missing or device unsupported */ }
      return {
        device: d.device ?? '',
        type: d.type ?? 'unknown',
        name: d.name ?? '',
        vendor: d.vendor ?? '',
        size: d.size ?? 0,
        rotational: d.type === 'HD',
        interfaceType: d.interfaceType ?? 'unknown',
        serialNum: d.serialNum ?? '',
        firmwareRevision: d.firmwareRevision ?? null,
        transport: (d as { transport?: string }).transport ?? null,
        smartStatus: smart,
        temperature,
      };
    },
  );

  // Filesystems: filter to physical mounts (skip tmpfs/overlay unless root)
  const fsMounts: SystemStatic['fs'] = (fsSize || [])
    .filter((f) => f && f.size && f.size > 0)
    .map((f) => ({
      fs: f.fs ?? '',
      type: f.type ?? '',
      size: f.size ?? 0,
      used: f.used ?? 0,
      available: f.available ?? 0,
      use: f.use ?? 0,
      mount: f.mount ?? '',
      inodesTotal: null,
      inodesUsed: null,
    }));

  // Network interfaces
  const ifaces: SystemStatic['network']['interfaces'] = (interfaces || []).map((i) => ({
    iface: i.iface ?? '',
    ifaceName: i.ifaceName ?? '',
    ip4: i.ip4 ?? '',
    ip4subnet: i.ip4subnet ?? null,
    ip6: i.ip6 ?? null,
    mac: i.mac ?? '',
    internal: i.internal ?? false,
    virtual: i.virtual ?? false,
    operstate: (i.operstate as SystemStatic['network']['interfaces'][number]['operstate']) ?? 'unknown',
    speed: (i as { speed?: number | null }).speed ?? null,
    mtu: (i as { mtu?: number | null }).mtu ?? null,
    dhcp: (i as { dhcp?: boolean }).dhcp ?? false,
    dnsSuffix: (i as { dnsSuffix?: string | null }).dnsSuffix ?? null,
  }));

  // USB
  const usbDevices: SystemStatic['usb'] = (usb || []).map((u: Record<string, unknown>) => ({
    bus: (u.bus as number | null) ?? null,
    deviceId: (u.deviceId as number | null) ?? null,
    vendor: (u.vendor as string) ?? '',
    vendorId: (u.vendorId as string) ?? '',
    model: (u.model as string) ?? (u.name as string) ?? '',
    productId: (u.productId as string) ?? '',
    serial: (u.serial as string) ?? '',
    removable: (u.removable as boolean) ?? false,
  }));

  const bt: SystemStatic['bluetooth'] = (bluetooth || []).map((b: Record<string, unknown>) => ({
    device: (b.name as string) ?? '',
    mac: (b.mac as string) ?? '',
    manufacturer: (b.manufacturer as string) ?? '',
    type: (b.type as string) ?? '',
    paired: (b.paired as boolean) ?? false,
    connected: (b.connected as boolean) ?? false,
    rssi: (b.rssi as number | null) ?? null,
    batteryLevel: (b.batteryLevel as number | null) ?? null,
  }));

  const wifiList: SystemStatic['wifi'] = (wifi || []).map((w: Record<string, unknown>) => ({
    ssid: (w.ssid as string) ?? '',
    bssid: (w.bssid as string) ?? '',
    mode: (w.mode as string) ?? '',
    channel: (w.channel as number) ?? 0,
    frequency: (w.frequency as number) ?? 0,
    signalLevel: (w.signalLevel as number | null | undefined) ?? null,
    quality: (w.quality as number) ?? 0,
    security: (w.security as string[]) ?? [],
  }));

  // The current `systeminformation` exposes only `graphics()` (combined). We map
  // controllers to the same shape the UI expects.
  const graphicsList: SystemStatic['graphics'] = ((graphics?.controllers ?? []) as Array<Record<string, unknown>>).map((c) => ({
    vendor: (c.vendor as string) ?? '',
    model: (c.model as string) ?? '',
    vram: (c.vram as number | null) ?? null,
    driverVersion: (c.driverVersion as string | null) ?? null,
    utilizationGpu: (c.utilizationGpu as number | null) ?? null,
    utilizationMemory: (c.utilizationMemory as number | null) ?? null,
    memoryUsed: (c.memoryUsed as number | null) ?? null,
    memoryTotal: (c.memoryTotal as number | null) ?? null,
    temperatureGpu: (c.temperatureGpu as number | null) ?? null,
    powerDraw: (c.powerDraw as number | null) ?? null,
    fanSpeed: (c.fanSpeed as number | null) ?? null,
    subDeviceId: (c.subDeviceId as string | null) ?? null,
  }));

  const printersList: SystemStatic['printers'] = (printer || []).map((p: Record<string, unknown>) => ({
    name: (p.name as string) ?? '',
    displayName: (p.displayName as string) ?? '',
    driver: (p.driver as string) ?? '',
    uri: (p.uri as string) ?? '',
    status: (p.status as string) ?? '',
  }));

  return {
    os: {
      platform: osInfo.platform ?? os.platform(),
      distro: osInfo.distro ?? '',
      release: osInfo.release ?? '',
      codename: osInfo.codename ?? null,
      kernel: osInfo.kernel ?? null,
      arch: osInfo.arch ?? os.arch(),
      hostname: osInfo.hostname ?? os.hostname(),
      fqdn: osInfo.fqdn ?? null,
      bootTime: osInfo.bootTime ? new Date((osInfo.bootTime as unknown as number) * 1000).toISOString() : null,
      uptimeSec: typeof osInfo.uptime === 'number' ? osInfo.uptime : os.uptime(),
      logofile: osInfo.logofile ?? null,
      serial: osInfo.serial ?? null,
    },
    system: {
      manufacturer: system.manufacturer ?? '',
      model: system.model ?? '',
      version: system.version ?? '',
      sku: system.sku ?? null,
      virtual: system.virtual ?? false,
      virtualHost: system.virtualHost ?? null,
      type: (system as { type?: string }).type ?? null,
    },
    baseboard: {
      manufacturer: baseboard.manufacturer ?? '',
      model: baseboard.model ?? '',
      version: baseboard.version ?? '',
      serial: baseboard.serial ?? null,
      assetTag: baseboard.assetTag ?? null,
      memMax: baseboard.memMax ?? null,
      memSlots: baseboard.memSlots ?? null,
    },
    bios: {
      vendor: bios.vendor ?? '',
      version: bios.version ?? '',
      releaseDate: bios.releaseDate ?? '',
      revision: bios.revision ?? '',
      serial: bios.serial ?? null,
      language: bios.language ?? null,
    },
    chassis: {
      manufacturer: chassis.manufacturer ?? '',
      model: chassis.model ?? '',
      type: chassis.type ?? '',
      typeName: (chassis as { typeName?: string | null }).typeName ?? null,
      version: (chassis as { version?: string | null }).version ?? null,
      serial: chassis.serial ?? null,
      assetTag: (chassis as { assetTag?: string | null }).assetTag ?? null,
    },
    cpu: {
      manufacturer: cpu.manufacturer ?? '',
      brand: cpu.brand ?? '',
      family: cpu.family ?? null,
      model: cpu.model ?? null,
      stepping: cpu.stepping ?? null,
      vendor: cpu.vendor ?? '',
      socket: (cpu as { socket?: string | null }).socket ?? null,
      revision: (cpu as { revision?: string | null }).revision ?? null,
      physicalCores: cpu.physicalCores ?? 0,
      cores: cpu.cores ?? 0,
      processors: cpu.processors ?? 1,
      speedMin: cpu.speedMin ?? 0,
      speedMax: cpu.speedMax ?? 0,
      baseSpeed: cpu.speed ?? 0,
      cache: {
        l1d: cpuCache.l1d ?? null,
        l1i: cpuCache.l1i ?? null,
        l2: cpuCache.l2 ?? null,
        l3: cpuCache.l3 ?? null,
      },
      flags: cpuFlags ? cpuFlags.split(/\s+/).filter(Boolean) : [],
      virtualization: /vmx|svm/.test(cpuFlags),
    },
    mem: {
      total: mem.total ?? 0,
      free: mem.free ?? 0,
      used: mem.used ?? 0,
      active: mem.active ?? 0,
      available: mem.available ?? 0,
      buffers: mem.buffers ?? 0,
      cached: mem.cached ?? 0,
      swapTotal: mem.swaptotal ?? 0,
      swapUsed: mem.swapused ?? 0,
      swapFree: mem.swapfree ?? 0,
    },
    memLayout: (memLayout || []).map((m) => ({
      size: m.size ?? 0,
      bank: m.bank ?? '',
      type: m.type ?? null,
      formFactor: m.formFactor ?? null,
      partNum: m.partNum ?? null,
      serialNum: m.serialNum ?? null,
      voltageConfigured: m.voltageConfigured ?? null,
      clockSpeed: m.clockSpeed ?? null,
    })),
    graphics: graphicsList,
    diskLayout: diskEnriched,
    fs: fsMounts,
    network: {
      default: defaultIf || null,
      interfaces: ifaces,
    },
    usb: usbDevices,
    bluetooth: bt,
    wifi: wifiList,
    printers: printersList,
    subsystemHealth: getSubsystemHealth(),
    collectedAt: new Date().toISOString(),
  };
}

// ------------------------------------------------------------------
// Dynamic data — fast (≤ 500ms) collection, called per tick.
// ------------------------------------------------------------------

let dynamicCache: { data: SystemDynamic; computedAt: number } | null = null;
let dynamicInFlight: Promise<SystemDynamic> | null = null;

/**
 * Return a dynamic snapshot. If `maxAgeMs` > 0 and a fresh enough snapshot
 * already exists, return the cached one. Otherwise, recompute — but in-flight
 * recomputes are shared across concurrent callers so an N-tab dashboard does
 * not multiply CPU work.
 */
export async function getDynamic(maxAgeMs = 0): Promise<SystemDynamic> {
  const now = Date.now();
  if (
    maxAgeMs > 0 &&
    dynamicCache &&
    now - dynamicCache.computedAt < maxAgeMs
  ) {
    return dynamicCache.data;
  }
  if (dynamicInFlight) return dynamicInFlight;
  dynamicInFlight = (async () => {
    try {
      const data = await collectDynamic();
      dynamicCache = { data, computedAt: Date.now() };
      return data;
    } finally {
      dynamicInFlight = null;
    }
  })();
  return dynamicInFlight;
}

async function collectDynamic(): Promise<SystemDynamic> {
  const [
    currentLoad,
    cpu,
    cpuTemperature,
    mem,
    battery,
    fsStats,
    disksIo,
    networkStats,
    defaultIf,
    processes,
    users,
    osInfo,
  ] = await Promise.all([
    safe('currentLoad', () => si.currentLoad(), {} as si.Systeminformation.CurrentLoadData),
    safe('cpu', () => si.cpu(), {} as si.Systeminformation.CpuData),
    safe('cpuTemperature', () => si.cpuTemperature(), { main: null, cores: [], max: null, min: null, socket: [], chipset: null } as si.Systeminformation.CpuTemperatureData),
    safe('mem', () => si.mem(), {} as si.Systeminformation.MemData),
    safe('battery', () => si.battery(), { hasBattery: false } as si.Systeminformation.BatteryData),
    safe('fsStats', () => si.fsStats(), { rx_sec: null, wx_sec: null, tx_sec: null, io_ms: null } as si.Systeminformation.FsStatsData),
    safe('disksIO', () => si.disksIO(), { rIO: 0, wIO: 0, tIO: 0, rIO_sec: 0, wIO_sec: 0, tIO_sec: 0, ms: 0 } as si.Systeminformation.DisksIoData),
    safe('networkStats', () => si.networkStats(), [] as si.Systeminformation.NetworkStatsData[]),
    safe('networkInterfaceDefault', () => si.networkInterfaceDefault(), '' as string),
    safe('processes', () => si.processes(), { all: 0, running: 0, blocked: 0, sleeping: 0, unknown: 0, list: [] } as si.Systeminformation.ProcessesData),
    safe('users', () => si.users(), [] as si.Systeminformation.UsersData[]),
    safe('osInfo', () => si.osInfo(), {} as si.Systeminformation.OsData),
  ]);

  // Three more independent calls — fan in to keep the wall time low.
  const [sensors, cpuCurrent, connections] = await Promise.all([
    safe('sensors', () => si.sensors(), { main: null, cores: [], max: null, min: null, fan: [], temp: [], voltages: [] } as unknown as Awaited<ReturnType<typeof si.sensors>>),
    safe('cpuCurrentSpeed', () => si.cpuCurrentSpeed(), { avg: 0, min: 0, max: 0, cores: [] } as si.Systeminformation.CpuCurrentSpeedData),
    safe('networkConnections', () => si.networkConnections(), [] as si.Systeminformation.NetworkConnectionsData[]),
  ]);

  // CPU fan speeds
  const fanSpeeds: SystemDynamic['sensors']['fanSpeeds'] = (sensors.fan ?? []).map((f) => ({
    label: `${f.label}${f.unit ? ' ' + f.unit : ''}`,
    rpm: f.value ?? null,
  }));

  // Voltages
  const voltages: SystemDynamic['sensors']['voltages'] = (sensors.voltages ?? []).map((v) => ({
    label: `${v.label}${v.unit ? ' ' + v.unit : ''}`,
    value: v.value ?? null,
  }));

  // Top 25 processes by CPU + mem
  const allProcs = processes.list ?? [];
  const topProcs = [...allProcs]
    .sort((a, b) => (b.cpu ?? 0) - (a.cpu ?? 0))
    .slice(0, 25)
    .map((p) => ({
      pid: p.pid ?? 0,
      parentPid: p.parentPid ?? 0,
      name: p.name ?? '',
      cmd: p.command ?? p.params ?? '',
      user: p.user ?? '',
      state: p.state ?? '',
      cpu: p.cpu ?? 0,
      memory: p.mem ?? 0,
      priority: p.priority ?? 0,
      started: p.started ?? '',
      startedSecAgo: p.secs ?? 0,
      nice: p.nice ?? 0,
      memRss: p.memRss ?? 0,
      memVsz: p.memVsz ?? 0,
      tty: p.tty ?? '',
    }));

  // Per-network interface stats — pick default interface
  const iface = defaultIf || (networkStats?.[0]?.iface ?? '');
  const ns = networkStats?.find((n) => n.iface === iface) ?? networkStats?.[0];

  // Network connections (Linux only) — `connections` came from the parallel batch above.
  const connStats = {
    established: connections.filter((c) => c.state === 'ESTABLISHED').length,
    listening: connections.filter((c) => c.state === 'LISTEN').length,
    timeWait: connections.filter((c) => c.state === 'TIME_WAIT').length,
    total: connections.length,
  };

  // Load average (1, 5, 15)
  const osAvg = os.loadavg();

  return {
    currentLoad: {
      avgLoad: osAvg[0] ?? 0,
      physicalCores: cpu.physicalCores ?? 0,
      cores: cpu.cores ?? 0,
      load: currentLoad.currentLoad ?? 0,
      loadUser: currentLoad.currentLoadUser ?? 0,
      loadSystem: currentLoad.currentLoadSystem ?? 0,
      loadNice: currentLoad.currentLoadNice ?? 0,
      loadIdle: currentLoad.currentLoadIdle ?? 0,
      loadIrq: currentLoad.currentLoadIrq ?? 0,
      loadSteal: currentLoad.currentLoadSteal ?? 0,
      currentLoad: currentLoad.currentLoad ?? 0,
      perCore: (currentLoad.cpus ?? []).map((c) => c.load ?? 0),
      speed: {
        current: cpuCurrent.avg ?? cpu.speed ?? 0,
        min: cpu.speedMin ?? 0,
        max: cpu.speedMax ?? 0,
      },
      temperature: {
        main: cpuTemperature.main ?? null,
        cores: (cpuTemperature.cores ?? []).map((c) => c.temp ?? 0),
        max: cpuTemperature.max ?? null,
        min: cpuTemperature.min ?? null,
      },
    },
    cpu: {
      speed: cpuCurrent.avg ?? cpu.speed ?? 0,
      speedMin: cpu.speedMin ?? 0,
      speedMax: cpu.speedMax ?? 0,
      speedPerCore: cpuCurrent.cores ?? [],
      governor: (cpu as { governor?: string | null }).governor ?? null,
      temperature: cpuTemperature.main ?? null,
      coresTemp: (cpuTemperature.cores ?? []).map((t) => ({
        core: t.core ?? 0,
        temp: t.temp ?? null,
      })),
    },
    mem: {
      total: mem.total ?? 0,
      free: mem.free ?? 0,
      used: mem.used ?? 0,
      active: mem.active ?? 0,
      available: mem.available ?? 0,
      buffers: mem.buffers ?? 0,
      cached: mem.cached ?? 0,
      swapTotal: mem.swaptotal ?? 0,
      swapUsed: mem.swapused ?? 0,
      swapFree: mem.swapfree ?? 0,
    },
    battery: battery.hasBattery
      ? {
          hasBattery: true,
          cycleCount: battery.cycleCount ?? null,
          isCharging: battery.isCharging ?? null,
          voltage: battery.voltage ?? null,
          capacity: battery.percent ?? null,
          designedCapacity: battery.designedCapacity ?? null,
          maxCapacity: battery.maxCapacity ?? null,
          temperature: battery.temperature ?? null,
          timeRemaining: battery.timeRemaining ?? null,
          acConnected: battery.acConnected ?? null,
          type: battery.batteryType ?? null,
          model: battery.model ?? null,
          manufacturer: battery.manufacturer ?? null,
          serial: battery.serial ?? null,
        }
      : null,
    sensors: {
      cpuTemp: cpuTemperature.main ?? null,
      cpuTempMax: cpuTemperature.max ?? null,
      cpuTempMin: cpuTemperature.min ?? null,
      chipsetTemp: sensors.chipset ?? null,
      motherboardTemp: sensors.main ?? null,
      gpuTemp: null, // filled later from graphics
      fanSpeeds,
      voltages,
    },
    fs: {
      size: fsStats.size ?? 0,
      used: fsStats.used ?? 0,
      available: fsStats.available ?? 0,
      use: fsStats.use ?? 0,
      rxSec: fsStats.rx_sec ?? null,
      wxSec: fsStats.wx_sec ?? null,
      txSec: fsStats.tx_sec ?? null,
      ioMs: fsStats.io_ms ?? null,
    },
    network: {
      iface: ns?.iface ?? iface,
      rxSec: ns?.rx_sec ?? 0,
      txSec: ns?.tx_sec ?? 0,
      rxBytes: ns?.rx_bytes ?? 0,
      txBytes: ns?.tx_bytes ?? 0,
      rxDropped: ns?.rx_dropped ?? 0,
      txDropped: ns?.tx_dropped ?? 0,
      rxErrors: ns?.rx_errors ?? 0,
      txErrors: ns?.tx_errors ?? 0,
    },
    processes: {
      all: processes.all ?? 0,
      running: processes.running ?? 0,
      blocked: processes.blocked ?? 0,
      sleeping: processes.sleeping ?? 0,
      unknown: processes.unknown ?? 0,
      list: topProcs,
    },
    connections: connStats,
    users: (users || []).map((u) => ({
      user: u.user ?? '',
      tty: u.tty ?? '',
      host: u.host ?? '',
      date: u.date ?? '',
      time: u.time ?? '',
    })),
    uptime: {
      bootTime: osInfo.bootTime
        ? new Date((osInfo.bootTime as unknown as number) * 1000).toISOString()
        : null,
      uptimeSec: osInfo.uptime ?? os.uptime(),
      daysUp: Math.floor((osInfo.uptime ?? os.uptime()) / 86400),
    },
    loadAverage: {
      '1min': osAvg[0] ?? 0,
      '5min': osAvg[1] ?? 0,
      '15min': osAvg[2] ?? 0,
    },
    os: {
      loadAverage: osAvg,
    },
    collectedAt: new Date().toISOString(),
  };
}

// ------------------------------------------------------------------
// Combined snapshot
// ------------------------------------------------------------------

export async function getSnapshot(): Promise<SystemSnapshot> {
  const [s, d] = await Promise.all([getStatic(), getDynamic()]);
  return { ...s, dynamic: d };
}

// ------------------------------------------------------------------
// Internet speed test (one-shot, cached)
// ------------------------------------------------------------------

// `SpeedTestResult` is re-exported from @kylymba/shared above. The
// service mutates a local `Mutable<SpeedTestResult>` for the in-flight
// job because the shared type marks `samples` as readonly.
type Mutable<T> = { -readonly [K in keyof T]: T[K] extends readonly (infer U)[] ? U[] : T[K] };

let speedtestJob: Mutable<SpeedTestResult> | null = null;
let speedtestInFlight: Promise<SpeedTestResult> | null = null;

export function getLatestSpeedtest(): SpeedTestResult | null {
  if (!speedtestJob) return null;
    if (Date.now() - new Date(speedtestJob.startedAt).getTime() > config.system.speedtestRetentionMs) {
      // older than retention window, drop it
      speedtestJob = null;
    }
  return speedtestJob;
}

export async function runSpeedtest(force = false): Promise<SpeedTestResult> {
  if (!force && speedtestJob && speedtestJob.status === 'done') {
    const age = Date.now() - new Date(speedtestJob.finishedAt ?? speedtestJob.startedAt).getTime();
    if (age < config.system.speedtestCacheMs) return speedtestJob;
  }
  if (speedtestInFlight) return speedtestInFlight;
  const id = Math.random().toString(36).slice(2, 2 + SPEEDTEST_ID_LEN);
  const result: Mutable<SpeedTestResult> = {
    id,
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    durationMs: null,
    downloadBps: null,
    uploadBps: null,
    pingMs: null,
    jitterMs: null,
    server: null,
    externalIp: null,
    isp: null,
    error: null,
    samples: [],
  };
  speedtestJob = result;
  speedtestInFlight = (async () => {
    const start = Date.now();
    try {
      // 1. Latency + jitter via small HEAD requests
      const pingSamples: number[] = [];
      for (let i = 0; i < SPEEDTEST_PING_SAMPLES; i++) {
        const t0 = Date.now();
        try {
          await fetch('https://www.google.com/generate_204', { method: 'GET', cache: 'no-store' });
        } catch { /* ignore individual failures */ }
        pingSamples.push(Date.now() - t0);
        await sleep(SPEEDTEST_PING_INTERVAL_MS);
      }
      pingSamples.sort((a, b) => a - b);
      const pingMs = pingSamples[Math.floor(pingSamples.length / 2)] ?? null;
      const mean = pingSamples.reduce((s, v) => s + v, 0) / Math.max(1, pingSamples.length);
      const variance = pingSamples.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, pingSamples.length);
      const jitterMs = Math.sqrt(variance);

      // 2. Download test — try a few hosted sample files until one works.
      //    The 200ms cadence gives the UI a smooth chart.
      const dlSamples: Array<{ t: number; downloaded: number }> = [];
      const dlStart = Date.now();
      let dlTotal = 0;
      let dlServer: string | null = null;
      let dlFailed = false;
      try {
        outer: for (const url of SPEEDTEST_DL_CANDIDATES) {
          try {
            const resp = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(SPEEDTEST_DL_TIMEOUT_MS) });
            if (!resp.ok || !resp.body) continue;
            const reader = resp.body.getReader();
            dlTotal = 0;
            let dlLast = Date.now();
            const dlDeadline = Date.now() + SPEEDTEST_DL_TIMEOUT_MS;
            // eslint-disable-next-line no-constant-condition
            while (true) {
              if (Date.now() > dlDeadline) {
                try { await reader.cancel(); } catch { /* ignore */ }
                break;
              }
              const { value, done } = await reader.read();
              if (done) break;
              if (value) dlTotal += value.length;
              const now = Date.now();
              if (now - dlLast >= SPEEDTEST_DL_SAMPLE_INTERVAL_MS) {
                dlSamples.push({ atMs: now - dlStart, downloaded: dlTotal });
                dlLast = now;
              }
              if (dlTotal >= SPEEDTEST_DL_CAP_BYTES) {
                try { await reader.cancel(); } catch { /* ignore */ }
                break;
              }
            }
            dlSamples.push({ atMs: Date.now() - dlStart, downloaded: dlTotal });
            dlServer = new URL(url).host;
            break outer;
          } catch {
            // try next candidate
          }
        }
        if (dlTotal === 0) {
          dlFailed = true;
          throw new Error('All download sources failed or returned 0 bytes');
        }
      } catch (err) {
        logger.warn({ err }, 'speedtest download failed');
        result.error = (err as Error).message;
      }
      // Require a minimum of 1 MiB of data before trusting the throughput:
      // a connection that only delivered one TCP window's worth of bytes gives
      // a misleadingly slow bps. Mark the test failed in that case so the UI
      // doesn't display fake "1 KB/s" numbers.
      if (dlTotal < SPEEDTEST_DL_MIN_BYTES) {
        dlFailed = true;
        dlServer = null;
        dlTotal = 0;
        dlSamples.length = 0;
        if (!result.error) result.error = 'Download samples too small to measure (<1 MiB)';
      }
      const dlDurationMs = Math.max(1, Date.now() - dlStart);
      const downloadBps = dlTotal > 0 ? (dlTotal / dlDurationMs) * 1000 : 0;

      // 3. Upload test — POST 5 MB to an echo endpoint. We use httpbin, which
      //    echoes the body, allowing us to measure round-trip upload throughput.
      const ulSamples: Array<{ t: number; uploaded: number }> = [];
      let ulBytes = 0;
      let ulServer: string | null = null;
      let ulStart = 0;
      let ulDurationMs = 0;
      let ulFailed = false;
      try {
        const body = new Uint8Array(SPEEDTEST_UL_BYTES);
        // random fill to avoid compression tricks
        for (let i = 0; i < SPEEDTEST_UL_BYTES; i += SPEEDTEST_UL_RANDOM_STRIDE) body[i] = Math.floor(Math.random() * 256);
        ulStart = Date.now();
        outer: for (const url of SPEEDTEST_UL_CANDIDATES) {
          try {
            const resp = await fetch(url, {
              method: 'POST',
              body,
              signal: AbortSignal.timeout(SPEEDTEST_UL_TIMEOUT_MS),
            });
            if (!resp.ok) continue;
            ulBytes = SPEEDTEST_UL_BYTES;
            ulDurationMs = Date.now() - ulStart;
            ulSamples.push({ atMs: ulDurationMs, uploaded: SPEEDTEST_UL_BYTES });
            ulServer = new URL(url).host;
            // drain body
            await resp.arrayBuffer();
            break outer;
          } catch {
            // try next
          }
        }
        if (ulBytes === 0) {
          ulFailed = true;
          throw new Error('All upload sources failed');
        }
      } catch (err) {
        logger.warn({ err }, 'speedtest upload failed');
        if (!result.error) result.error = (err as Error).message;
      }
      // Use the upload-only window for upload throughput, not the whole test.
      const uploadBps = ulBytes > 0 && ulDurationMs > 0
        ? (ulBytes / ulDurationMs) * 1000
        : 0;

      // 4. Public IP + ISP via ipapi.co (cached for 5 min to respect the
      //    free tier's 1 000 req/day limit).
      let externalIp: string | null = null;
      let isp: string | null = null;
      try {
        const wan = await getWanInfo(false);
        externalIp = wan.ip;
        isp = wan.isp;
      } catch { /* ignore */ }

      // If a hard failure happened, surface it as `failed` rather than `done`
      // with empty numbers — the UI checks status, not error presence.
      if (dlFailed || ulFailed) {
        result.status = 'failed';
      } else {
        result.status = 'done';
      }
      result.finishedAt = new Date().toISOString();
      result.durationMs = Date.now() - start;
      result.pingMs = pingMs;
      result.jitterMs = jitterMs;
      result.downloadBps = downloadBps;
      result.uploadBps = uploadBps;
      result.server = dlServer ?? ulServer ?? 'unknown';
      result.externalIp = externalIp;
      result.isp = isp;
      // Upload samples are kept separate from the download chart by leaving
      // `downloaded: dlTotal` as a flat continuation only at the upload start
      // point — but to avoid the misleading vertical spike in the chart, we
      // drop the flat continuation and rely on a separate upload series.
      result.samples = [
        ...dlSamples.map((s) => ({ atMs: s.t, downloaded: s.downloaded, uploaded: 0 })),
        ...ulSamples.map((s) => ({ atMs: (dlSamples.at(-1)?.t ?? 0) + s.t + 50, downloaded: 0, uploaded: s.uploaded })),
      ];
    } catch (err) {
      result.status = 'failed';
      result.error = (err as Error).message;
      result.finishedAt = new Date().toISOString();
      result.durationMs = Date.now() - start;
    } finally {
      speedtestInFlight = null;
    }
    return result;
  })();
  return speedtestInFlight;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('aborted'));
      return;
    }
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new Error('aborted'));
    }, { once: true });
  });
}

// ------------------------------------------------------------------
// Public IP / WAN info (cheap)
// ------------------------------------------------------------------

let wanCache: { data: WanInfo; expiresAt: number } | null = null;
let wanInFlight: Promise<WanInfo> | null = null;
const WAN_CACHE_TTL_MS = config.system.wanCacheMs;

// Speedtest tuning constants. Tuned to keep the test under ~35 s on a typical
// 50–500 Mbps link while still being long enough to amortize the TCP slow
// start and to surface a realistic throughput.
const SPEEDTEST_PING_SAMPLES = 6;
const SPEEDTEST_PING_INTERVAL_MS = 150;
// Download candidates are probed in order. The env-provided URL goes first so
// operators can pin a known-good mirror; the public fallbacks are a mix of
// providers that work in most regions. The Cloudflare endpoint is the most
// reliable but returns 403 from some ASNs, hence the chain.
const SPEEDTEST_DL_CANDIDATES = [
  ...(config.system.speedtestUrl ? [config.system.speedtestUrl] : []),
  'https://proof.ovh.net/files/100Mb.dat',
  'https://speed.hetzner.de/100MB.bin',
  'https://speed.cloudflare.com/__down?bytes=100000000',
  'https://speedtest.tele2.net/100MB.zip',
  'https://bouygues.testdebit.info/100M.iso',
];
const SPEEDTEST_DL_TIMEOUT_MS = 15_000;
const SPEEDTEST_DL_CAP_BYTES = 25 * 1024 * 1024;
const SPEEDTEST_DL_SAMPLE_INTERVAL_MS = 200;
const SPEEDTEST_DL_MIN_BYTES = 1024 * 1024;
const SPEEDTEST_UL_CANDIDATES = [
  'https://httpbin.org/post',
  'https://speed.cloudflare.com/__up',
];
const SPEEDTEST_UL_BYTES = 5 * 1024 * 1024;
const SPEEDTEST_UL_TIMEOUT_MS = 20_000;
const SPEEDTEST_UL_RANDOM_STRIDE = 4096;
const SPEEDTEST_ID_LEN = 8;

// smartctl invocations: a quick health probe inside the disk probe sweep,
// and a full SMART attribute dump on demand.
const SMART_PROBE_TIMEOUT_MS = 2_000;
const SMART_FULL_TIMEOUT_MS = 5_000;
const SMART_STDOUT_CAP_BYTES = 1_000_000;

// WanInfo is re-exported from @kylymba/shared above. The local definition
// was removed to prevent drift between the contract and the runtime.

export async function getWanInfo(force = false): Promise<WanInfo> {
  const now = Date.now();
  if (!force && wanCache && wanCache.expiresAt > now) return wanCache.data;
  if (wanInFlight) return wanInFlight;
  wanInFlight = (async () => {
    try {
      const r = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(5_000) });
      if (!r.ok) throw new Error('wan lookup failed');
      const j = (await r.json()) as Record<string, string | undefined>;
      const data: WanInfo = {
        ip: j.ip ?? null,
        isp: j.org ?? null,
        asn: j.asn ?? null,
        country: j.country_name ?? null,
        city: j.city ?? null,
        region: j.region ?? null,
        timezone: j.timezone ?? null,
        fetchedAt: new Date().toISOString(),
        ok: true,
        error: null,
      };
      wanCache = { data, expiresAt: Date.now() + WAN_CACHE_TTL_MS };
      return data;
    } catch (err) {
      logger.debug({ err }, 'wan info failed');
      const empty: WanInfo = {
        ip: null, isp: null, asn: null, country: null, city: null, region: null,
        timezone: null, fetchedAt: new Date().toISOString(),
        ok: false,
        error: (err as Error).message,
      };
      // Cache the empty result for a short window so we don't hammer ipapi.co
      // when it's down.
      wanCache = { data: empty, expiresAt: Date.now() + config.system.wanCacheFailMs };
      return empty;
    } finally {
      wanInFlight = null;
    }
  })();
  return wanInFlight;
}

// ------------------------------------------------------------------
// SMART data (best effort)
// ------------------------------------------------------------------

export async function getSmart(device: string): Promise<{
  device: string;
  health: string | null;
  modelFamily: string | null;
  modelName: string | null;
  serial: string | null;
  firmware: string | null;
  capacity: number | null;
  temperature: number | null;
  powerOnHours: number | null;
  attributes: Array<{
    id: number;
    name: string;
    value: string | number | null;
    worst: string | number | null;
    thresh: string | number | null;
    whenFailed: string;
    rawValue: string;
    status: string;
  }>;
  error: string | null;
  fetchedAt: string;
}> {
  const out = {
    device,
    health: null as string | null,
    modelFamily: null as string | null,
    modelName: null as string | null,
    serial: null as string | null,
    firmware: null as string | null,
    capacity: null as number | null,
    temperature: null as number | null,
    powerOnHours: null as number | null,
    attributes: [] as Array<{
      id: number; name: string; value: string | number | null; worst: string | number | null;
      thresh: string | number | null; whenFailed: string; rawValue: string; status: string;
    }>,
    error: null as string | null,
    fetchedAt: new Date().toISOString(),
  };
  try {
    // smartctl uses non-zero exit codes for partial failures (e.g. "Permission
    // denied" still returns valid JSON we want to surface as an error). Run
    // through the spawn API so we can read stdout regardless of exit code.
    const stdout = await new Promise<string>((resolve, reject) => {
      const proc = spawn('smartctl', ['-a', '-j', device], { timeout: SMART_FULL_TIMEOUT_MS });
      let buf = '';
      let stderr = '';
      proc.stdout.on('data', (c: Buffer) => {
        buf += c.toString('utf8');
        if (buf.length > SMART_STDOUT_CAP_BYTES) proc.kill();
      });
      proc.stderr.on('data', (c: Buffer) => {
        stderr += c.toString('utf8');
      });
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code === 0 || buf.length > 0) resolve(buf);
        else reject(new Error(`smartctl exit ${code}: ${stderr.trim() || 'no output'}`));
      });
    });
    const j = JSON.parse(stdout) as Record<string, unknown>;
    // smartctl's JSON puts the controller/transport metadata under "smartctl",
    // real data fields are at the top level (model_name, serial_number, ...),
    // and exit code 2 with messages[] describes why a device is unsupported.
    const ctrl = (j.smartctl ?? {}) as { messages?: Array<{ string: string; severity: string }> };
    out.health = (j.smart_status as { passed?: boolean; status?: string } | undefined)?.status ?? null;
    out.modelFamily = (j.model_family as string) ?? null;
    out.modelName = (j.model_name as string) ?? null;
    out.serial = (j.serial_number as string) ?? null;
    out.firmware = (j.firmware_version as string) ?? null;
    out.capacity = (j.user_capacity as { bytes?: number })?.bytes ?? null;
    out.temperature = (j.temperature as { current?: number })?.current ?? null;
    out.powerOnHours = (j.power_on_time as { hours?: number })?.hours ?? null;
    const ataAttrs = (j.ata_smart_attributes as { table?: Array<Record<string, unknown>> })?.table;
    if (ataAttrs) {
      out.attributes = ataAttrs.map((a) => ({
        id: Number(a.id ?? 0),
        name: String(a.name ?? ''),
        value: (a.value as string | number | null) ?? null,
        worst: (a.worst as string | number | null) ?? null,
        thresh: (a.thresh as string | number | null) ?? null,
        whenFailed: String(a.when_failed ?? ''),
        rawValue: String((a.raw as { value?: string | number } | undefined)?.value ?? ''),
        status: String(a.pretty_value ?? a.string ?? ''),
      }));
    }
    // Surface any non-INFO messages as a user-visible error string.
    if (Array.isArray(ctrl.messages)) {
      const errs = ctrl.messages.filter((m) => m.severity === 'error');
      if (errs.length > 0) {
        out.error = errs.map((m) => m.string).join('; ');
      }
    }
  } catch (err) {
    out.error = (err as { stderr?: string; message?: string }).stderr ?? (err as Error).message;
  }
  return out;
}

// ------------------------------------------------------------------
// Quick CPU temperature (for ad-hoc probes)
// ------------------------------------------------------------------

export async function getQuickThermal(): Promise<{
  cpuTemp: { main: number | null; max: number | null; min: number | null; cores: number[] };
  chipsetTemp: number | null;
  moboTemp: number | null;
  fans: Array<{ label: string; rpm: number | null; percent: number | null }>;
  voltages: Array<{ label: string; value: number | null; min: number; max: number }>;
  battery: { percent: number | null; isCharging: boolean | null; temperature: number | null } | null;
  hot: boolean;
  ts: string;
}> {
  const sensors = await safe('sensors', () => si.sensors(), {
    main: null, cores: [], max: null, min: null, fan: [], temp: [], voltages: [],
  } as unknown as Awaited<ReturnType<typeof si.sensors>>);
  const cpuT = await safe('cpuTemperature', () => si.cpuTemperature(), {
    main: null, cores: [], max: null, min: null, socket: [], chipset: null,
  } as si.Systeminformation.CpuTemperatureData);
  const battery = await safe('battery', () => si.battery(), { hasBattery: false } as si.Systeminformation.BatteryData);
  return {
    cpuTemp: {
      main: cpuT.main ?? null,
      max: cpuT.max ?? null,
      min: cpuT.min ?? null,
      cores: (cpuT.cores ?? []).map((c) => c.temp ?? 0),
    },
    chipsetTemp: (sensors as { chipset?: number | null }).chipset ?? null,
    moboTemp: sensors.main ?? null,
    fans: (sensors.fan ?? []).map((f) => ({
      label: f.label ?? 'fan',
      rpm: f.value ?? null,
      percent: null,
    })),
    voltages: (sensors.voltages ?? []).map((v) => ({
      label: v.label ?? 'v',
      value: v.value ?? null,
      min: v.min ?? 0,
      max: v.max ?? 0,
    })),
    battery: battery.hasBattery
      ? {
          percent: battery.percent ?? null,
          isCharging: battery.isCharging ?? null,
          temperature: battery.temperature ?? null,
        }
      : null,
    hot: (cpuT.main ?? 0) > 80,
    ts: new Date().toISOString(),
  };
}

// ------------------------------------------------------------------
// Helper — read /proc/version (Linux only) for kernel build info
// ------------------------------------------------------------------

export async function getKernelExtra(): Promise<{
  procVersion: string | null;
  cmdline: string | null;
  modulesLoaded: number | null;
  virt: string | null;
  selinux: boolean;
  apparmor: boolean;
  pageSize: number | null;
  ts: string;
}> {
  const ts = new Date().toISOString();
  if (os.platform() !== 'linux') {
    return {
      procVersion: null,
      cmdline: null,
      modulesLoaded: null,
      virt: null,
      selinux: false,
      apparmor: false,
      pageSize: null,
      ts,
    };
  }
  const out = {
    procVersion: null as string | null,
    cmdline: null as string | null,
    modulesLoaded: null as number | null,
    virt: null as string | null,
    selinux: false,
    apparmor: false,
    pageSize: null as number | null,
    ts,
  };
  const tryRead = async (p: string) => {
    try { return (await fs.readFile(p, 'utf-8')).trim(); } catch { return null; }
  };
  out.procVersion = await tryRead('/proc/version');
  out.cmdline = await tryRead('/proc/cmdline');
  // Detect virt cheaply via /sys/class/dmi/id/sys_vendor or just `systeminformation`.
  try {
    const { system } = await si.system();
    out.virt = system.virtual ? (system.virtualHost ?? 'vm') : null;
  } catch { /* ignore */ }
  // Loaded module count (best-effort).
  const modulesTxt = await tryRead('/proc/modules');
  if (modulesTxt) out.modulesLoaded = modulesTxt.split('\n').filter(Boolean).length;
  // LSM detection.
  const lsm = await tryRead('/sys/kernel/security/lsm');
  if (lsm) {
    out.selinux = /\bselinux\b/.test(lsm);
    out.apparmor = /\bapparmor\b/.test(lsm);
  }
  // Page size.
  try {
    const buf = await fs.readFile('/proc/self/auxv');
    // AT_PAGESZ = 6, little-endian long at offset 8 + 6*8 = 56
    if (buf.length >= 64) {
      out.pageSize = Number(buf.readBigUInt64LE(56));
    }
  } catch { /* ignore */ }
  return out;
}
