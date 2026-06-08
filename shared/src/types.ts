import type { FileKind, UserRole } from './constants.js';

export interface User {
  id: string;
  username: string;
  displayName: string | null;
  role: UserRole;
  totpEnabled: boolean;
  avatarColor: string;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface Session {
  id: string;
  userId: string;
  ip: string;
  userAgent: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  path: string;
  color: string;
  icon: string;
  ownerId: string;
  ownerName: string;
  fileCount: number;
  totalSize: number;
  createdAt: string;
  updatedAt: string;
}

export interface FileEntry {
  id: string;
  name: string;
  folderId: string | null;
  folderPath: string | null;
  size: number;
  mimeType: string;
  kind: FileKind;
  extension: string;
  hash: string;
  storagePath: string;
  thumbnailPath: string | null;
  posterPath: string | null;
  hlsPath: string | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  isNsfw: boolean;
  nsfwScore: number | null;
  isStarred: boolean;
  isShared: boolean;
  description: string | null;
  ownerId: string;
  ownerName: string;
  ownerColor?: string | null | undefined;
  downloadCount: number;
  viewCount: number;
  versionNumber: number;
  isLatestVersion: boolean;
  metadata?: Record<string, unknown> | null;
  exif?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Share {
  id: string;
  token: string;
  url: string;
  targetType: 'file' | 'folder';
  targetId: string;
  targetName: string;
  passwordProtected: boolean;
  expiresAt: string | null;
  maxDownloads: number | null;
  downloadCount: number;
  createdBy: string;
  createdAt: string;
  isActive: boolean;
}

export interface ActivityEntry {
  id: string;
  userId: string;
  username: string;
  userColor: string;
  action: string;
  targetType: 'file' | 'folder' | 'user' | 'share' | 'system' | 'auth';
  targetId: string | null;
  targetName: string | null;
  metadata: Record<string, unknown> | null;
  ip: string;
  createdAt: string;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
  fileCount: number;
}

export interface FileVersion {
  id: string;
  fileId: string;
  versionNumber: number;
  size: number;
  hash: string;
  storagePath: string;
  changeNote: string | null;
  createdBy: string;
  createdAt: string;
}

export interface AppSettings {
  nsfwBlurByDefault: boolean;
  allowRegistration: boolean;
  maintenanceMode: boolean;
  maxFileSize: number;
  totalQuotaBytes: number | null;
  defaultTheme: string;
  accentColor: string;
  siteName: string;
  siteDescription: string;
}

export interface SearchResult {
  files: FileEntry[];
  folders: Folder[];
  totalFiles: number;
  totalFolders: number;
  took: number;
}

export interface HeatmapData {
  cells: Array<{ day: number; hour: number; count: number; bytes: number }>;
  maxCount: number;
  total: number;
  days: number;
}

export interface TopFile {
  id: string;
  name: string;
  size: number;
  downloadCount: number;
  viewCount: number;
  kind: FileKind;
  thumbnailPath: string | null;
}

export interface SmartFolder {
  id: string;
  name: string;
  icon: string;
  color: string;
  rules: SmartFolderRule[];
  createdBy: string;
  createdAt: string;
}

export type SmartFolderRule =
  | { type: 'kind'; op: 'is' | 'isNot'; value: FileKind }
  | { type: 'size'; op: 'gt' | 'lt'; value: number }
  | { type: 'size'; op: 'between'; min: number; max: number }
  | { type: 'age'; op: 'gt' | 'lt'; value: number; unit: 'h' | 'd' | 'w' | 'mo' }
  | { type: 'name'; op: 'contains' | 'startsWith' | 'endsWith' | 'regex'; value: string }
  | { type: 'tag'; op: 'has' | 'lacks'; value: string }
  | { type: 'starred'; op: 'is'; value: boolean };

// ============================================================
// System info dashboard types (api.<domain>)
// ============================================================

export type SmartStatus = 'ok' | 'predFail' | 'unknown';
export type OperState = 'up' | 'down' | 'unknown' | 'dormant' | 'notPresent' | 'lowerLayerDown' | 'testing';

export interface CpuStatic {
  manufacturer: string;
  brand: string;
  family: string | null;
  model: string | null;
  stepping: string | null;
  vendor: string;
  socket: string | null;
  revision: string | null;
  physicalCores: number;
  cores: number;
  processors: number;
  speedMin: number;
  speedMax: number;
  baseSpeed: number;
  cache: { l1d: number | null; l1i: number | null; l2: number | null; l3: number | null };
  flags: string[];
  virtualization: boolean;
}

export interface CurrentLoadData {
  avgLoad: number;
  physicalCores: number;
  cores: number;
  load: number;
  loadUser: number;
  loadSystem: number;
  loadNice: number;
  loadIdle: number;
  loadIrq: number;
  loadSteal: number;
  currentLoad: number;
  perCore: number[];
  speed: { current: number; min: number; max: number };
  temperature: { main: number | null; cores: number[]; max: number | null; min: number | null };
}

export interface CpuRuntime {
  speed: number;          // GHz
  speedMin: number;
  speedMax: number;
  speedPerCore: number[];
  governor: string | null;
  temperature: number | null;
  coresTemp: Array<{ core: number; temp: number | null }>;
}

export interface MemRuntime {
  total: number;
  free: number;
  used: number;
  active: number;
  available: number;
  buffers: number;
  cached: number;
  swapTotal: number;
  swapUsed: number;
  swapFree: number;
}

export interface BatteryRuntime {
  hasBattery: boolean;
  cycleCount: number | null;
  isCharging: boolean | null;
  voltage: number | null;
  capacity: number | null;
  designedCapacity: number | null;
  maxCapacity: number | null;
  temperature: number | null;
  timeRemaining: number | null;
  acConnected: boolean | null;
  type: string | null;
  model: string | null;
  manufacturer: string | null;
  serial: string | null;
}

export interface SensorsRuntime {
  cpuTemp: number | null;
  cpuTempMax: number | null;
  cpuTempMin: number | null;
  chipsetTemp: number | null;
  motherboardTemp: number | null;
  gpuTemp: number | null;
  fanSpeeds: Array<{ label: string; rpm: number | null }>;
  voltages: Array<{ label: string; value: number | null }>;
}

export interface FsRuntime {
  size: number;
  used: number;
  available: number;
  use: number;
  rxSec: number | null;
  wxSec: number | null;
  txSec: number | null;
  ioMs: number | null;
}

export interface NetworkRuntime {
  iface: string;
  rxSec: number;
  txSec: number;
  rxBytes: number;
  txBytes: number;
  rxDropped: number;
  txDropped: number;
  rxErrors: number;
  txErrors: number;
}

export interface ProcessRuntime {
  pid: number;
  parentPid: number;
  name: string;
  cmd: string;
  user: string;
  state: string;
  cpu: number;
  memory: number;
  priority: number;
  started: string;
  startedSecAgo: number;
  nice: number;
  memRss: number;
  memVsz: number;
  tty: string;
}

export interface ProcessesRuntime {
  all: number;
  running: number;
  blocked: number;
  sleeping: number;
  unknown: number;
  list: ProcessRuntime[];
}

export interface ConnectionsRuntime {
  established: number;
  listening: number;
  timeWait: number;
  total: number;
  // Note: per-connection listing lives behind a separate
  // `getConnections()` endpoint — the runtime tick only carries the
  // aggregate counts above.
}

export interface SystemRuntime {
  // server returns the raw `systeminformation` `currentLoad()` shape:
  //   { currentLoad, currentLoadUser, currentLoadSystem, …, cpus[] }
  currentLoad: CurrentLoadData;
  cpu: CpuRuntime;
  mem: MemRuntime;
  battery: BatteryRuntime | null;
  sensors: SensorsRuntime;
  fs: FsRuntime;
  network: NetworkRuntime;
  processes: ProcessesRuntime;
  connections: ConnectionsRuntime;
  users: Array<{ user: string; tty: string; host: string; date: string; time: string }>;
  uptime: { bootTime: string | null; uptimeSec: number; daysUp: number };
  loadAverage: { '1min': number; '5min': number; '15min': number };
  os: { loadAverage: number[] };
  collectedAt: string;
}

export interface MemStatic {
  total: number;
  free: number;
  used: number;
  active: number;
  available: number;
  buffers: number;
  cached: number;
  swapTotal: number;
  swapUsed: number;
  swapFree: number;
  layout: Array<{
    bank: string;
    size: number;
    type: string;
    clockSpeed: number | null;
    manufacturer: string;
    partNum: string;
    serialNum: string;
  }>;
}

export interface DiskStatic {
  device: string;
  type: 'SSD' | 'HD' | 'NVMe' | 'SCSI' | 'SAS' | 'RAID' | 'virtual' | 'unknown';
  name: string;
  vendor: string;
  size: number;
  rotational: boolean;
  interfaceType: string;
  serialNum: string;
  firmwareRevision: string | null;
  transport: string | null;
  smartStatus: SmartStatus;
  temperature: number | null;
}

export interface FsMount {
  fs: string;
  type: string;
  size: number;
  used: number;
  available: number;
  use: number;
  mount: string;
  inodesTotal: number | null;
  inodesUsed: number | null;
}

export interface NetworkInterface {
  iface: string;
  ifaceName: string;
  ip4: string;
  ip4subnet: string | null;
  ip6: string | null;
  mac: string;
  internal: boolean;
  virtual: boolean;
  operstate: OperState;
  speed: number | null;
  mtu: number | null;
  dhcp: boolean;
  dnsSuffix: string | null;
}

export interface GpuStatic {
  vendor: string;
  model: string;
  vram: number | null;
  driverVersion: string | null;
  utilizationGpu: number | null;
  utilizationMemory: number | null;
  memoryUsed: number | null;
  memoryTotal: number | null;
  temperatureGpu: number | null;
  powerDraw: number | null;
  fanSpeed: number | null;
  subDeviceId: string | null;
}

export interface WifiNetwork {
  ssid: string;
  bssid: string;
  mode: string;
  channel: number;
  frequency: number;
  signalLevel: number;
  quality: number;
  security: string[];
}

export interface BluetoothDevice {
  device: string;
  mac: string;
  manufacturer: string;
  type: string;
  paired: boolean;
  connected: boolean;
  rssi: number | null;
  batteryLevel: number | null;
}

export interface UsbDevice {
  bus: number | null;
  deviceId: number | null;
  vendor: string;
  vendorId: string;
  model: string;
  productId: string;
  serial: string;
  removable: boolean;
}

export interface PrinterInfo {
  name: string;
  displayName: string;
  driver: string;
  uri: string;
  status: string;
}

/** One entry per subsystem in `subsystemHealth` (below). */
export interface SubsystemHealth {
  failsTotal: number;
  failsLastHour: number;
  lastFailAt: string | null;
  lastError: string | null;
}

export interface SystemStatic {
  os: {
    platform: string;
    distro: string;
    release: string;
    codename: string | null;
    kernel: string | null;
    arch: string;
    hostname: string;
    fqdn: string | null;
    bootTime: string | null; // ISO-8601; null when unknown
    uptimeSec: number;
    logofile: string | null;
    serial: string | null;
  };
  system: {
    manufacturer: string;
    model: string;
    version: string | null;
    sku: string | null;
    virtual: boolean;
    virtualHost: string | null;
  };
  baseboard: {
    manufacturer: string;
    model: string;
    version: string;
    serial: string | null;
    assetTag: string | null;
    memMax: number | null; // bytes
    memSlots: number | null;
  };
  bios: {
    vendor: string;
    version: string;
    releaseDate: string;
    revision: string;
    serial: string | null;
    language: string | null;
  };
  chassis: {
    manufacturer: string;
    model: string;
    type: string;
    typeName: string | null;
    version: string | null;
    serial: string | null;
    assetTag: string | null;
  };
  cpu: CpuStatic;
  mem: MemStatic;
  graphics: readonly GpuStatic[];
  diskLayout: readonly DiskStatic[];
  fs: readonly FsMount[];
  network: {
    default: string | null;
    interfaces: readonly NetworkInterface[];
  };
  usb: readonly UsbDevice[];
  bluetooth: readonly BluetoothDevice[];
  wifi: readonly WifiNetwork[];
  printers: readonly PrinterInfo[];
  // server's `memLayout` is a top-level field, not nested under `mem` (the
  // `mem` block holds totals/buffers only; DIMM info is separate).
  memLayout: readonly MemDimm[];
  /** Per-subsystem failure summary — `si.foo()` timeouts, etc. */
  subsystemHealth: Record<string, SubsystemHealth>;
  collectedAt: string;
}

export interface MemDimm {
  size: number; // bytes
  bank: string;
  type: string | null;
  formFactor: string | null;
  partNum: string | null;
  serialNum: string | null;
  voltageConfigured: number | null; // mV
  clockSpeed: number | null; // MHz
}

// `CpuDynamic` and the related ad-hoc types below were the original spec; the
// live service now returns `SystemRuntime` whose `currentLoad` matches
// `CurrentLoadData` above. Keep the aliases for back-compat with any code
// still importing the old names.
export type CpuDynamic = CurrentLoadData;
export type MemDynamic = MemRuntime;
export type BatteryInfo = BatteryRuntime;
export type SensorInfo = SensorsRuntime;
export type DiskDynamic = FsRuntime;
export type NetDynamic = NetworkRuntime;
export type ProcessInfo = ProcessRuntime;
export type ConnectionInfo = {
  protocol: string;
  localAddress: string;
  localPort: number;
  peerAddress: string;
  peerPort: number;
  state: string;
  pid: number | null;
  process: string | null;
};
export type LoggedUser = SystemRuntime['users'][number];

export type SystemDynamic = SystemRuntime;

export interface SystemSnapshot extends SystemStatic {
  dynamic: SystemDynamic;
}

export type SpeedTestStatus = 'idle' | 'running' | 'done' | 'failed';

export interface SpeedTestSample {
  atMs: number;
  downloaded: number;
  uploaded: number;
}

export interface SpeedTestResult {
  id: string;
  status: SpeedTestStatus;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null; // null until the test completes
  server: string | null;
  pingMs: number | null;
  jitterMs: number | null;
  downloadBps: number | null;
  uploadBps: number | null;
  externalIp: string | null;
  isp: string | null;
  // NOTE: country/asn/city are populated on `WanInfo`, not on a
  // speedtest result. Kept here for API stability; the server fills
  // them from the cached WanInfo at completion time. May be `null`.
  country: string | null;
  asn: string | null;
  city: string | null;
  samples: readonly SpeedTestSample[];
  error: string | null;
}

export interface WanInfo {
  ip: string | null;
  isp: string | null;
  asn: string | null;
  country: string | null;
  city: string | null;
  region: string | null;
  timezone: string | null;
  fetchedAt: string;
  ok: boolean;
  error: string | null;
}

export interface SmartAttribute {
  id: number;
  name: string;
  value: string | number | null;
  worst: string | number | null;
  thresh: string | number | null;
  whenFailed: string;
  rawValue: string;
  status: string;
}

export interface SmartReport {
  device: string;
  health: string | null;
  modelFamily: string | null;
  modelName: string | null;
  serial: string | null;
  firmware: string | null;
  capacity: number | null;
  temperature: number | null;
  powerOnHours: number | null;
  attributes: SmartAttribute[];
  error: string | null;
  fetchedAt: string;
}

export interface ThermalSnapshot {
  cpuTemp: { main: number | null; max: number | null; min: number | null; cores: number[] };
  chipsetTemp: number | null;
  moboTemp: number | null;
  fans: Array<{ label: string; rpm: number | null; percent: number | null }>;
  voltages: Array<{ label: string; value: number | null; min: number; max: number }>;
  battery: { percent: number | null; isCharging: boolean | null; temperature: number | null } | null;
  hot: boolean;
  ts: string;
}

export interface KernelExtra {
  procVersion: string | null;
  cmdline: string | null;
  modulesLoaded: number | null;
  virt: string | null;
  fips?: boolean;
  selinux: boolean;
  apparmor: boolean;
  pageSize: number | null;
  ts: string;
}

export interface SystemTick {
  type: 'tick';
  ts: number;
  data: SystemDynamic;
}

export interface SystemDiskTick {
  type: 'disk';
  ts: number;
  data: { usage: DiskDynamic[] };
}

export type SystemWsMessage = SystemTick | SystemDiskTick;

