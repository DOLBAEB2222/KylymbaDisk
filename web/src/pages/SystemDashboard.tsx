import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { useAuth } from '../stores/auth.store';
import type {
  SpeedTestResult,
  SystemDynamic,
  SystemSnapshot,
  SystemStatic,
  WanInfo,
} from '@kylymba/shared';
import { system as systemApi } from '../api/system';
import { useSystemSocket } from '../hooks/useSystemSocket';
import { StatCard } from '../components/system/StatCard';
import { Gauge } from '../components/system/Gauge';
import { Sparkline } from '../components/system/Sparkline';
import { ProcessTable } from '../components/system/ProcessTable';
import { DiskList } from '../components/system/DiskList';

const HISTORY = 60;

function fmtUptime(s: number | null | undefined): string {
  if (s == null) return '—';
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (d > 0) return `${d}д ${h}ч`;
  if (h > 0) return `${h}ч ${m}м`;
  if (m > 0) return `${m}м ${sec}с`;
  return `${sec}с`;
}

function fmtBytes(b: number | null | undefined): string {
  if (b == null || !Number.isFinite(b)) return '—';
  if (b < 1024) return `${b} B`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  if (b < 1024 ** 4) return `${(b / 1024 ** 3).toFixed(2)} GB`;
  return `${(b / 1024 ** 4).toFixed(2)} TB`;
}

function fmtRate(b: number | null | undefined): string {
  if (b == null || !Number.isFinite(b)) return '—';
  if (b < 1024) return `${b.toFixed(0)} B/s`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(1)} KB/s`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB/s`;
  return `${(b / 1024 ** 3).toFixed(2)} GB/s`;
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ru');
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('ru');
}

export function SystemDashboard() {
  const qc = useQueryClient();
  const [cpuHistory, setCpuHistory] = useState<number[]>(() => Array.from({ length: HISTORY }, () => 0));
  const [memHistory, setMemHistory] = useState<number[]>(() => Array.from({ length: HISTORY }, () => 0));
  const [netHistory, setNetHistory] = useState<{ rx: number; tx: number }[]>(() =>
    Array.from({ length: HISTORY }, () => ({ rx: 0, tx: 0 })),
  );
  const lastBytesRef = useRef<{ rx: number; tx: number; t: number } | null>(null);
  const [speedtest, setSpeedtest] = useState<SpeedTestResult | null>(null);
  const [speedtestLoading, setSpeedtestLoading] = useState(false);
  // Tracks whether the component is still mounted so async speedtest
  // resolutions don't setState on a torn-down tree.
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  const user = useAuth((s) => s.user);
  const enabled = !!user;

  const snapshotQuery = useQuery({
    queryKey: ['system', 'snapshot'],
    queryFn: ({ signal }) => systemApi.snapshot(signal),
    enabled,
    staleTime: 60_000,
    refetchInterval: enabled ? 60_000 : false,
  });

  const wanQuery = useQuery({
    queryKey: ['system', 'wan'],
    queryFn: ({ signal }) => systemApi.wan(signal),
    enabled,
    staleTime: 5 * 60_000,
    refetchInterval: enabled ? 10 * 60_000 : false,
  });

  const kernelQuery = useQuery({
    queryKey: ['system', 'kernel'],
    queryFn: ({ signal }) => systemApi.kernel(signal),
    enabled,
    staleTime: 60_000,
    refetchInterval: enabled ? 5 * 60_000 : false,
  });

  const { connected: wsConnected, error: wsError } = useSystemSocket<SystemDynamic>({
    enabled,
    onTick: (raw) => {
      // useSystemSocket already validates that `raw` is a non-null object
      // with at least one of the SystemDynamic fields, so the cast is
      // sound here. Belt-and-braces: re-check before use.
      if (!raw || typeof raw !== 'object') return;
      const d = raw as SystemDynamic;
      qc.setQueryData(['system', 'dynamic'], d);
      qc.setQueryData<SystemSnapshot | undefined>(['system', 'snapshot'], (prev) =>
        prev ? { ...prev, dynamic: d } : prev,
      );
      const cpuLoad = d.currentLoad?.currentLoad ?? 0;
      setCpuHistory((h) => [...h.slice(1), cpuLoad]);
      const memUsePct = d.mem?.total > 0 ? (d.mem.used / d.mem.total) * 100 : 0;
      setMemHistory((h) => [...h.slice(1), memUsePct]);

      const net = d.network;
      if (net) {
        const now = Date.now();
        const prev = lastBytesRef.current;
        let rx = 0, tx = 0;
        // Reset to 0 if *either* counter regressed (32-bit wrap, NIC
        // bounce, etc.) — otherwise a single wrapped counter would
        // poison the rate for the next minute.
        if (prev && net.rxBytes >= prev.rx && net.txBytes >= prev.tx) {
          const dt = (now - prev.t) / 1000;
          if (dt > 0) {
            rx = Math.max(0, (net.rxBytes - prev.rx) / dt);
            tx = Math.max(0, (net.txBytes - prev.tx) / dt);
          }
        }
        lastBytesRef.current = { rx: net.rxBytes, tx: net.txBytes, t: now };
        setNetHistory((h) => [...h.slice(1), { rx, tx }]);
      }
    },
  });

  // Reset rate ref AND the history buffers on logout/login so the next
  // session doesn't briefly display the previous user's last values.
  useEffect(() => {
    lastBytesRef.current = null;
    if (!enabled) {
      setCpuHistory(Array.from({ length: HISTORY }, () => 0));
      setMemHistory(Array.from({ length: HISTORY }, () => 0));
      setNetHistory(Array.from({ length: HISTORY }, () => ({ rx: 0, tx: 0 })));
    }
  }, [wsConnected, enabled]);

  // Initial speedtest status — but only when authenticated.
  useEffect(() => {
    if (!enabled) return;
    const ac = new AbortController();
    systemApi.speedtestLatest(ac.signal)
      .then((r) => { if (!ac.signal.aborted && mountedRef.current) setSpeedtest(r); })
      .catch(() => { if (!ac.signal.aborted && mountedRef.current) setSpeedtest(null); });
    return () => ac.abort();
  }, [enabled]);

  // While a speedtest is running, poll for progress (server doesn't
  // push WS updates for it). The AbortController cancels any in-flight
  // fetch if the effect tears down (component unmount or run finished).
  useEffect(() => {
    if (speedtest?.status !== 'running' || !enabled) return undefined;
    const ac = new AbortController();
    const id = window.setInterval(async () => {
      try {
        const r = await systemApi.speedtestLatest(ac.signal);
        if (ac.signal.aborted) return;
        setSpeedtest(r);
        if (r?.status !== 'running') window.clearInterval(id);
      } catch { /* ignore — next tick will retry */ }
    }, 1500);
    return () => { window.clearInterval(id); ac.abort(); };
  }, [speedtest?.status, enabled]);

  const s = snapshotQuery.data;
  const staticData: SystemStatic | undefined = s;
  const dynamicData: SystemDynamic | undefined = s?.dynamic;

  const runSpeedtest = async (force = true) => {
    setSpeedtestLoading(true);
    try {
      const result = await systemApi.speedtestStart(force);
      if (!mountedRef.current) return;
      setSpeedtest(result);
    } catch (e) {
      if (!mountedRef.current) return;
      setSpeedtest({
        id: '',
        status: 'failed',
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        durationMs: 0,
        server: null,
        pingMs: null,
        jitterMs: null,
        downloadBps: null,
        uploadBps: null,
        externalIp: null,
        isp: null,
        country: null,
        asn: null,
        city: null,
        error: (e as Error).message,
        samples: [],
      });
    } finally {
      if (mountedRef.current) setSpeedtestLoading(false);
    }
  };

  // 401 → redirect to /login (moved out of the render body so it
  // doesn't fire in React strict-mode double-invokes).
  useEffect(() => {
    const err = snapshotQuery.error as { status?: number } | undefined;
    if (err?.status === 401) {
      window.location.assign('/login');
    }
  }, [snapshotQuery.error]);

  if (snapshotQuery.isLoading) {
    return (
      <div className="flex h-full items-center justify-center bg-bg text-white/60">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="text-center"
        >
          <div className="mx-auto mb-3 h-10 w-10 animate-spin rounded-full border-2 border-neon-violet border-t-transparent" />
          <div className="text-xs uppercase tracking-[0.3em] text-white/40">Сканирование хоста…</div>
        </motion.div>
      </div>
    );
  }

  if (snapshotQuery.isError || !staticData || !dynamicData) {
    const err = snapshotQuery.error as { status?: number } | undefined;
    if (err?.status === 401) return null;
    return (
      <div className="flex h-full items-center justify-center bg-bg p-6 text-white">
        <div className="max-w-md rounded-xl border border-red-500/30 bg-red-500/10 p-6">
          <h2 className="mb-2 font-display text-lg">Не удалось получить снимок системы</h2>
          <p className="text-sm text-white/70">
            {(snapshotQuery.error as Error | undefined)?.message ?? 'Неизвестная ошибка'}
          </p>
          <button
            onClick={() => snapshotQuery.refetch()}
            className="mt-4 rounded-lg bg-neon-violet/20 px-4 py-2 text-sm text-neon-violet ring-1 ring-neon-violet/40 hover:bg-neon-violet/30"
          >
            Повторить
          </button>
        </div>
      </div>
    );
  }

  const cpuTempC = dynamicData.cpu?.temperature ?? null;
  const cpuTempAccent =
    cpuTempC != null && cpuTempC > 80 ? 'red' :
    cpuTempC != null && cpuTempC > 65 ? 'amber' :
    'lime';
  const memUsePct = dynamicData.mem.total > 0 ? (dynamicData.mem.used / dynamicData.mem.total) * 100 : 0;
  const swapPct = dynamicData.mem.swapTotal > 0 ? (dynamicData.mem.swapUsed / dynamicData.mem.swapTotal) * 100 : 0;

  return (
    <div className="min-h-screen bg-bg text-white">
      <BackgroundGrid />

      <div className="relative mx-auto max-w-[1600px] space-y-4 p-4 lg:p-6">
        <Header
          staticData={staticData}
          dynamicData={dynamicData}
          wan={wanQuery.data ?? null}
          wsConnected={wsConnected}
          wsError={wsError}
        />

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <StatCard
            label="Загрузка CPU"
            value={(dynamicData.currentLoad?.currentLoad ?? 0).toFixed(0)}
            unit="%"
            hint={`${staticData.cpu.cores} потоков · ${staticData.cpu.physicalCores} ядер`}
            accent="violet"
            delay={0.05}
          />
          <StatCard
            label="Температура CPU"
            value={cpuTempC != null ? cpuTempC.toFixed(0) : '—'}
            unit="°C"
            hint={cpuTempC != null ? `критично > 80°C` : 'нет датчика'}
            accent={cpuTempAccent}
            delay={0.1}
          />
          <StatCard
            label="Частота"
            value={dynamicData.cpu?.speed ? dynamicData.cpu.speed.toFixed(2) : '—'}
            unit="GHz"
            hint={`макс ${staticData.cpu.speedMax?.toFixed(2) ?? '—'} GHz`}
            accent="cyan"
            delay={0.15}
          />
          <StatCard
            label="ОЗУ"
            value={memUsePct.toFixed(0)}
            unit="%"
            hint={`${fmtBytes(dynamicData.mem.used)} / ${fmtBytes(dynamicData.mem.total)}`}
            accent="magenta"
            delay={0.2}
          />
          <StatCard
            label="Swap"
            value={dynamicData.mem.swapTotal > 0 ? swapPct.toFixed(0) : '—'}
            unit={dynamicData.mem.swapTotal > 0 ? '%' : ''}
            hint={dynamicData.mem.swapTotal > 0
              ? `${fmtBytes(dynamicData.mem.swapUsed)} / ${fmtBytes(dynamicData.mem.swapTotal)}`
              : 'не используется'}
            accent={swapPct > 50 ? 'amber' : 'lime'}
            delay={0.25}
          />
          <StatCard
            label="Аптайм"
            value={fmtUptime(dynamicData.uptime?.uptimeSec)}
            hint={dynamicData.uptime?.bootTime ? `с ${fmtDate(dynamicData.uptime.bootTime)}` : ''}
            accent="lime"
            delay={0.3}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <Panel title="Процессор" className="lg:col-span-2">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[140px_1fr]">
              <Gauge
                value={dynamicData.currentLoad?.currentLoad ?? 0}
                label="общая нагрузка"
                color="#a855f7"
              />
              <div className="space-y-2">
                <Sparkline data={cpuHistory} color="#a855f7" fill="rgba(168,85,247,0.25)" height={70} label="Загрузка CPU" />
                <div className="grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4">
                  <Mini label="user" value={`${(dynamicData.currentLoad?.loadUser ?? 0).toFixed(1)}%`} />
                  <Mini label="system" value={`${(dynamicData.currentLoad?.loadSystem ?? 0).toFixed(1)}%`} />
                  <Mini label="idle" value={`${(dynamicData.currentLoad?.loadIdle ?? 0).toFixed(1)}%`} />
                  <Mini label="irq" value={`${(dynamicData.currentLoad?.loadIrq ?? 0).toFixed(1)}%`} />
                </div>
              </div>
            </div>
            <PerCoreGrid perCore={dynamicData.currentLoad?.perCore} />
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <KV k="Модель" v={staticData.cpu.brand || '—'} />
              <KV k="Ядра / Потоки" v={`${staticData.cpu.physicalCores} ядер · ${staticData.cpu.cores} потоков`} />
              <KV k="Сокет" v={staticData.cpu.socket || '—'} />
              <KV k="Губернатор" v={dynamicData.cpu?.governor ?? '—'} />
            </div>
          </Panel>

          <Panel title="Память">
            <div className="flex items-center gap-4">
              <Gauge value={memUsePct} label="использовано" color="#ec4899" warn={70} crit={90} />
              <div className="flex-1 space-y-2">
                <Sparkline data={memHistory} color="#ec4899" height={70} label="Память" />
                <BarRow label="Использовано" value={dynamicData.mem.used} max={dynamicData.mem.total} color="magenta" />
                <BarRow
                  label="Кэш / буферы"
                  value={(dynamicData.mem.cached ?? 0) + (dynamicData.mem.buffers ?? 0)}
                  max={dynamicData.mem.total}
                  color="cyan"
                />
                <BarRow
                  label="Swap"
                  value={dynamicData.mem.swapUsed}
                  max={Math.max(1, dynamicData.mem.swapTotal)}
                  color="amber"
                />
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <KV k="Всего" v={fmtBytes(staticData.mem.total)} />
              <KV k="Планок" v={staticData.memLayout.length > 0 ? String(staticData.memLayout.length) : '—'} />
            </div>
          </Panel>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <Panel title="Сеть" className="lg:col-span-2">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[180px_1fr]">
              <div className="space-y-2">
                <div className="rounded-lg border border-white/5 bg-black/30 p-2">
                  <div className="text-[9px] uppercase tracking-wider text-white/40">Загрузка ↓</div>
                  <div className="font-display text-lg text-neon-cyan">{fmtRate(netHistory.at(-1)?.rx ?? 0)}</div>
                </div>
                <div className="rounded-lg border border-white/5 bg-black/30 p-2">
                  <div className="text-[9px] uppercase tracking-wider text-white/40">Отдача ↑</div>
                  <div className="font-display text-lg text-neon-magenta">{fmtRate(netHistory.at(-1)?.tx ?? 0)}</div>
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-[9px] uppercase tracking-wider text-neon-cyan/70">↓ in</div>
                <Sparkline data={netHistory.map((h) => h.rx)} color="#22d3ee" height={50} label="Загрузка сети" />
                <div className="text-[9px] uppercase tracking-wider text-neon-magenta/70">↑ out</div>
                <Sparkline data={netHistory.map((h) => h.tx)} color="#f472b6" height={50} label="Отдача сети" />
              </div>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
              {staticData.network.interfaces.filter((i) => !i.internal).map((i) => (
                <div key={i.iface} className="flex items-center justify-between rounded bg-white/[0.02] px-2 py-1">
                  <span className="font-mono">
                    {i.iface}
                    {staticData.network.default === i.iface && (
                      <span className="ml-1 rounded bg-neon-violet/20 px-1 text-[9px] text-neon-violet">default</span>
                    )}
                  </span>
                  <span className="text-white/50 tabular-nums">
                    {i.ip4 || '—'} · {i.operstate} · {i.speed ? `${i.speed} Mb/s` : '—'}
                  </span>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Графика">
            {staticData.graphics.length === 0 ? (
              <div className="text-sm text-white/40">Нет данных о GPU</div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {staticData.graphics.map((g, i) => (
                  <div key={`${g.vendor ?? 'gpu'}-${g.subDeviceId ?? g.model ?? i}`} className="rounded-lg border border-white/5 bg-black/30 p-2">
                    <div className="text-[10px] uppercase tracking-wider text-white/40">{g.vendor || 'GPU'}</div>
                    <div className="text-xs text-white/80" title={g.model}>{g.model || '—'}</div>
                    <div className="mt-1 grid grid-cols-3 gap-1 text-[10px]">
                      <Mini label="VRAM" value={g.memoryTotal ? `${(g.memoryTotal / 1024 ** 3).toFixed(1)}G` : '—'} />
                      <Mini label="T°" value={g.temperatureGpu != null ? `${g.temperatureGpu.toFixed(0)}°C` : '—'} />
                      <Mini label="Power" value={g.powerDraw != null ? `${g.powerDraw.toFixed(0)}W` : '—'} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <Panel title="Диски и ФС">
          <DiskList
            disks={staticData.fs.map((f) => ({
              mount: f.mount,
              fs: f.fs,
              type: f.type,
              size: f.size,
              used: f.used,
              available: f.available,
              use: f.use,
            }))}
            staticDisks={staticData.diskLayout.map((d) => ({
              device: d.device,
              smartStatus: d.smartStatus ?? null,
              temperature: d.temperature ?? null,
              name: d.name ?? '',
              size: d.size ?? 0,
            }))}
            aggregateIo={{
              rxSec: dynamicData.fs?.rxSec ?? null,
              wxSec: dynamicData.fs?.wxSec ?? null,
            }}
          />
        </Panel>

        <Panel
          title="Скорость интернета"
          action={
            <button
              disabled={speedtestLoading || speedtest?.status === 'running'}
              onClick={() => void runSpeedtest(true)}
              className="rounded-lg bg-neon-violet/20 px-3 py-1.5 text-xs text-neon-violet ring-1 ring-neon-violet/40 transition hover:bg-neon-violet/30 disabled:opacity-50"
            >
              {speedtest?.status === 'running' || speedtestLoading ? 'Измеряем…' : speedtest ? 'Перезапустить' : 'Запустить'}
            </button>
          }
        >
          <SpeedtestPanel result={speedtest} />
        </Panel>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <Panel title="Процессы">
            <ProcessTable
              processes={(dynamicData.processes?.list ?? [])
                .filter((p) => Number(p.pid ?? 0) > 0)
                .map((p) => ({
                  pid: Number(p.pid ?? 0),
                  ppid: Number(p.parentPid ?? 0),
                  name: String(p.name ?? ''),
                  cmd: String(p.cmd ?? ''),
                  cpu: Number(p.cpu ?? 0),
                  mem: Number(p.memory ?? 0),
                  memRss: Number(p.memRss ?? 0),
                  user: String(p.user ?? ''),
                  state: String(p.state ?? ''),
                  started: String(p.started ?? ''),
                  priority: Number(p.priority ?? 0),
                }))}
            />
          </Panel>

          <Panel title="Сенсоры и периферия">
            <SensorsPanel staticData={staticData} dynamicData={dynamicData} />
          </Panel>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          <IdentityCard title="Материнская плата" data={staticData.baseboard as unknown as Record<string, string | number | null>} />
          <IdentityCard title="BIOS / UEFI" data={staticData.bios as unknown as Record<string, string | number | null>} />
          <IdentityCard title="Корпус" data={staticData.chassis as unknown as Record<string, string | number | null>} />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Panel title="Wi-Fi сети">
            {staticData.wifi.length === 0 ? (
              <div className="text-sm text-white/40">Нет Wi-Fi адаптера</div>
            ) : (
              <ul className="space-y-1 text-xs">
                {staticData.wifi.slice(0, 12).map((w) => (
                  <li key={w.bssid ?? `${w.ssid}-${w.frequency}-${w.channel}`} className="flex items-center justify-between border-b border-white/5 py-1">
                    <span className="truncate text-white/80">{w.ssid || '<hidden>'}</span>
                    <span className="text-white/50 tabular-nums">
                      ch{w.channel ?? '—'} · {w.frequency ?? '—'}MHz · {w.signalLevel != null ? `${w.signalLevel}dBm` : '—'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Bluetooth">
            {staticData.bluetooth.length === 0 ? (
              <div className="text-sm text-white/40">Адаптер выключен или устройств нет</div>
            ) : (
              <ul className="space-y-1 text-xs">
                {staticData.bluetooth.map((b, i) => (
                  <li key={b.mac ?? b.device ?? `bt-${i}`} className="flex items-center justify-between border-b border-white/5 py-1">
                    <span className="truncate text-white/80">{b.device || b.mac}</span>
                    <span className="text-white/50 tabular-nums">
                      {b.connected ? '🟢 connected' : b.paired ? '🟡 paired' : '⚪'} · {b.type}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <Panel title="Подключения">
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <StatCard
              small
              label="ESTABLISHED"
              value={(dynamicData.connections?.established ?? 0).toLocaleString('ru')}
              accent="lime"
            />
            <StatCard
              small
              label="LISTEN"
              value={(dynamicData.connections?.listening ?? 0).toLocaleString('ru')}
              accent="cyan"
            />
            <StatCard
              small
              label="TIME_WAIT"
              value={(dynamicData.connections?.timeWait ?? 0).toLocaleString('ru')}
              accent="amber"
            />
            <StatCard
              small
              label="Всего"
              value={(dynamicData.connections?.total ?? 0).toLocaleString('ru')}
              accent="violet"
            />
          </div>
        </Panel>

        <footer className="pt-2 text-center text-[10px] text-white/30" role="contentinfo">
          Снимок статики: {fmtDate(staticData.collectedAt)} ·
          Динамика: {fmtTime(dynamicData.collectedAt)} ·
          Ядро: {kernelQuery.data?.cmdline ? truncate(kernelQuery.data.cmdline, 76) : '—'}
        </footer>
      </div>
    </div>
  );
}

const BackgroundGrid = memo(function BackgroundGrid() {
  return (
    <div className="pointer-events-none fixed inset-0 z-0" aria-hidden="true">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(168,85,247,0.10),transparent_60%)]" />
      <div
        className="absolute inset-0 opacity-30"
        style={{
          backgroundImage:
            'linear-gradient(rgba(168,85,247,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(34,211,238,0.06) 1px, transparent 1px)',
          backgroundSize: '40px 40px',
          WebkitMaskImage: 'radial-gradient(ellipse at center, black 30%, transparent 80%)',
          maskImage: 'radial-gradient(ellipse at center, black 30%, transparent 80%)',
        }}
      />
    </div>
  );
});

const Header = memo(function Header({
  staticData,
  dynamicData,
  wan,
  wsConnected,
  wsError,
}: {
  staticData: SystemStatic;
  dynamicData: SystemDynamic;
  wan: WanInfo | null;
  wsConnected: boolean;
  wsError: string | null;
}) {
  const la = dynamicData.loadAverage;
  const la1 = la?.['1min'] != null ? la['1min'].toFixed(2) : '—';
  const la5 = la?.['5min'] != null ? la['5min'].toFixed(2) : '—';
  const la15 = la?.['15min'] != null ? la['15min'].toFixed(2) : '—';
  const users = dynamicData.users?.length ?? 0;
  const dotColor = !wsConnected
    ? 'bg-red-500 shadow-red-500/40'
    : wsError
      ? 'bg-amber-400 shadow-amber-400/40'
      : 'bg-neon-lime shadow-neon-lime';
  const dotLabel = !wsConnected
    ? 'WS отключён'
    : wsError
      ? `WS: ${wsError}`
      : 'Live';
  return (
    <motion.header
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col gap-2 rounded-2xl border border-white/5 bg-black/40 p-4 backdrop-blur-md md:flex-row md:items-center md:justify-between"
    >
      <div>
        <div className="flex items-center gap-3">
          <div
            className={`h-3 w-3 animate-pulse rounded-full shadow-lg ${dotColor}`}
            role="status"
            aria-label={dotLabel}
          />
          <h1 className="font-display text-2xl tracking-wider text-white md:text-3xl">
            {staticData.os.hostname}
          </h1>
          <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] uppercase tracking-wider text-white/60">
            {staticData.os.distro} {staticData.os.release}
          </span>
        </div>
        <div className="mt-1 text-xs text-white/50">
          {staticData.system.manufacturer} {staticData.system.model} · ядро {staticData.os.kernel} · {staticData.os.arch}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <div className="rounded-lg border border-white/5 bg-black/30 px-3 py-1.5">
          <div className="text-[9px] uppercase tracking-wider text-white/40">Внешний IP</div>
          <div className="font-mono text-white/80">{wan?.ip ?? '—'}</div>
        </div>
        <div className="rounded-lg border border-white/5 bg-black/30 px-3 py-1.5">
          <div className="text-[9px] uppercase tracking-wider text-white/40">ISP</div>
          <div className="text-white/80">{wan?.isp ?? '—'}</div>
        </div>
        <div className="rounded-lg border border-white/5 bg-black/30 px-3 py-1.5">
          <div className="text-[9px] uppercase tracking-wider text-white/40">Load avg</div>
          <div className="font-mono text-white/80">{la1} / {la5} / {la15}</div>
        </div>
        <div className="rounded-lg border border-white/5 bg-black/30 px-3 py-1.5">
          <div className="text-[9px] uppercase tracking-wider text-white/40">Пользователей</div>
          <div className="font-mono text-white/80">{users.toLocaleString('ru')}</div>
        </div>
      </div>
    </motion.header>
  );
});

const Panel = memo(function Panel({
  title,
  children,
  className,
  action,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
  action?: React.ReactNode;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className={`rounded-2xl border border-white/5 bg-black/40 p-4 backdrop-blur-md ${className ?? ''}`}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[10px] uppercase tracking-[0.2em] text-white/50">{title}</h2>
        {action}
      </div>
      {children}
    </motion.section>
  );
});

const Mini = memo(function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded bg-white/[0.03] px-1.5 py-1">
      <div className="text-[8px] uppercase tracking-wider text-white/40">{label}</div>
      <div className="text-[11px] tabular-nums text-white/80">{value}</div>
    </div>
  );
});

const KV = memo(function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded bg-white/[0.03] px-2 py-1">
      <div className="text-[9px] uppercase tracking-wider text-white/40">{k}</div>
      <div className="truncate text-[11px] text-white/80" title={v}>{v}</div>
    </div>
  );
});

const BarRow = memo(function BarRow({
  label,
  value,
  max,
  color,
}: {
  label: string;
  value: number;
  max: number;
  color: 'magenta' | 'cyan' | 'amber' | 'violet';
}) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  const cls = {
    magenta: 'from-neon-magenta to-pink-300',
    cyan: 'from-neon-cyan to-cyan-200',
    amber: 'from-amber-400 to-yellow-200',
    violet: 'from-neon-violet to-purple-300',
  }[color];
  return (
    <div>
      <div className="flex justify-between text-[9px] text-white/50">
        <span>{label}</span>
        <span className="tabular-nums">{fmtBytes(value)} / {fmtBytes(max)}</span>
      </div>
      <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-white/5">
        <div
          className={`h-full bg-gradient-to-r ${cls} transition-[width] duration-500`}
          style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
        />
      </div>
    </div>
  );
});

const PerCoreGrid = memo(function PerCoreGrid({ perCore }: { perCore: number[] | undefined }) {
  const cores = perCore ?? [];
  if (cores.length === 0) return null;
  return (
    <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(28px,1fr))] gap-1">
      {cores.map((load, i) => {
        const safe = Number.isFinite(load) ? load : 0;
        const gradient = safe > 80
          ? 'from-red-500 to-red-400'
          : safe > 60
            ? 'from-amber-400 to-yellow-300'
            : 'from-neon-violet to-neon-magenta';
        return (
          <div key={i} className="flex flex-col items-center gap-1">
            <div className="relative h-14 w-full overflow-hidden rounded-sm bg-white/5">
              <div
                className={`absolute inset-x-0 bottom-0 bg-gradient-to-t ${gradient} transition-[height] duration-500`}
                style={{ height: `${Math.max(0, Math.min(100, safe))}%` }}
              />
            </div>
            <span className="text-[8px] text-white/40 tabular-nums">{safe.toFixed(0)}</span>
          </div>
        );
      })}
    </div>
  );
});

const SpeedtestPanel = memo(function SpeedtestPanel({ result }: { result: SpeedTestResult | null }) {
  if (!result) {
    return <div className="text-sm text-white/40">Нажмите «Запустить» для измерения скорости</div>;
  }
  if (result.status === 'running') {
    const last = result.samples?.at(-1);
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-neon-violet border-t-transparent" />
          <div className="text-sm text-white/70">Идёт измерение…</div>
          {last && (
            <div className="text-xs text-white/40">
              сэмплов: {result.samples.length}
            </div>
          )}
        </div>
        {result.samples && result.samples.length > 1 && (
          <Sparkline
            data={result.samples.filter((s) => s.downloaded > 0).map((s) => s.downloaded)}
            color="#22d3ee"
            height={40}
            label="Прогресс загрузки"
          />
        )}
      </div>
    );
  }
  if (result.status === 'failed') {
    return (
      <div className="rounded border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
        Ошибка: {result.error ?? 'неизвестно'}
      </div>
    );
  }
  // Filter to download samples only — the server emits both download and
  // upload samples in the same array, and a mixed series produces a
  // negative spike when the cumulative-baseline math hits an upload
  // sample. We render the *derivative* (bytes per sample) for a
  // throughput chart instead of the raw cumulative volume.
  const downloadSamples = (result.samples ?? []).filter((s) => s.downloaded > 0);
  const uploadSamples = (result.samples ?? []).filter((s) => s.uploaded > 0);
  const dlRate = computeRate(downloadSamples.map((s) => s.downloaded));
  const ulRate = computeRate(uploadSamples.map((s) => s.uploaded));
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Big label="Ping" value={result.pingMs != null ? result.pingMs.toFixed(0) : '—'} unit="ms" color="lime" />
      <Big label="Jitter" value={result.jitterMs != null ? result.jitterMs.toFixed(1) : '—'} unit="ms" color="amber" />
      <Big
        label="↓ Download"
        value={result.downloadBps != null ? (result.downloadBps / 1_000_000).toFixed(1) : '—'}
        unit="Mb/s"
        color="cyan"
      />
      <Big
        label="↑ Upload"
        value={result.uploadBps != null && result.uploadBps > 0 ? (result.uploadBps / 1_000_000).toFixed(1) : '—'}
        unit="Mb/s"
        color="magenta"
      />
      <dl className="col-span-2 mt-2 grid grid-cols-2 gap-1 text-[10px] sm:col-span-4 sm:grid-cols-4">
        <KV k="Сервер" v={result.server ?? '—'} />
        <KV k="IP" v={result.externalIp ?? '—'} />
        <KV k="ISP" v={result.isp ?? '—'} />
        <KV k="Длительность" v={result.durationMs != null ? `${(result.durationMs / 1000).toFixed(1)}s` : '—'} />
      </dl>
      {dlRate.length > 1 && (
        <div className="col-span-2 sm:col-span-4">
          <div className="text-[9px] uppercase tracking-wider text-neon-cyan/70">↓ throughput</div>
          <Sparkline data={dlRate} color="#22d3ee" height={50} label="Скорость загрузки" />
        </div>
      )}
      {ulRate.length > 1 && (
        <div className="col-span-2 sm:col-span-4">
          <div className="text-[9px] uppercase tracking-wider text-neon-magenta/70">↑ throughput</div>
          <Sparkline data={ulRate} color="#f472b6" height={50} label="Скорость отдачи" />
        </div>
      )}
    </div>
  );
});

const Big = memo(function Big({
  label,
  value,
  unit,
  color,
}: {
  label: string;
  value: string;
  unit: string;
  color: 'cyan' | 'magenta' | 'lime' | 'amber';
}) {
  const textCls = {
    cyan: 'text-neon-cyan',
    magenta: 'text-neon-magenta',
    lime: 'text-neon-lime',
    amber: 'text-amber-300',
  }[color];
  const ringCls = {
    cyan: 'ring-neon-cyan/30',
    magenta: 'ring-neon-magenta/30',
    lime: 'ring-neon-lime/30',
    amber: 'ring-amber-400/30',
  }[color];
  return (
    <div className={`rounded-xl border border-white/5 bg-black/30 p-3 ring-1 ${ringCls}`}>
      <div className="text-[9px] uppercase tracking-wider text-white/50">{label}</div>
      <div className={`mt-1 font-display text-3xl font-semibold tabular-nums ${textCls}`}>
        {value}
        <span className="ml-1 text-sm text-white/40">{unit}</span>
      </div>
    </div>
  );
});

const SensorsPanel = memo(function SensorsPanel({
  staticData,
  dynamicData,
}: {
  staticData: SystemStatic;
  dynamicData: SystemDynamic;
}) {
  const fans = dynamicData.sensors?.fanSpeeds ?? [];
  const volts = dynamicData.sensors?.voltages ?? [];
  const usb = staticData.usb ?? [];
  const printers = staticData.printers ?? [];
  const battery = dynamicData.battery ?? null;
  const hasAny =
    fans.length > 0 ||
    volts.length > 0 ||
    usb.length > 0 ||
    printers.length > 0 ||
    battery != null;
  return (
    <div className="space-y-3 text-xs">
      {fans.length > 0 && (
        <div>
          <div className="mb-1 text-[9px] uppercase tracking-wider text-white/40">Вентиляторы</div>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
            {fans.map((f, i) => (
              <div key={`${f.label ?? 'fan'}-${i}`} className="rounded bg-white/[0.03] px-2 py-1">
                <div className="truncate text-white/60" title={f.label}>{f.label || `Fan ${i + 1}`}</div>
                <div className="font-mono text-white/80">{f.rpm != null ? `${f.rpm} rpm` : '—'}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {volts.length > 0 && (
        <div>
          <div className="mb-1 text-[9px] uppercase tracking-wider text-white/40">Напряжения</div>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
            {volts.map((v, i) => (
              <div key={`${v.label ?? 'v'}-${i}`} className="rounded bg-white/[0.03] px-2 py-1">
                <div className="truncate text-white/60" title={v.label}>{v.label || `V${i + 1}`}</div>
                <div className="font-mono text-white/80">{v.value != null ? `${v.value.toFixed(3)} V` : '—'}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {battery && (
        <div className="rounded-lg border border-white/5 bg-black/30 p-2">
          <div className="text-[9px] uppercase tracking-wider text-white/40">Батарея</div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-white/80">
              {battery.capacity != null ? `${battery.capacity.toFixed(0)}%` : '—'} {battery.isCharging ? '🔌 заряжается' : '🔋 разряд'}
            </span>
            {battery.cycleCount != null && (
              <span className="text-white/40 text-[10px]">{battery.cycleCount} циклов</span>
            )}
          </div>
        </div>
      )}

      {usb.length > 0 && (
        <div>
          <div className="mb-1 text-[9px] uppercase tracking-wider text-white/40">USB ({usb.length})</div>
          <ul className="space-y-0.5 text-[11px]">
            {usb.slice(0, 8).map((u, i) => (
              <li key={`${u.vendorId ?? ''}:${u.productId ?? ''}:${u.serial ?? i}`} className="flex justify-between text-white/60">
                <span className="truncate">{u.vendor} {u.model}</span>
                <span className="text-white/30 font-mono">{u.vendorId}:{u.productId}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {printers.length > 0 && (
        <div>
          <div className="mb-1 text-[9px] uppercase tracking-wider text-white/40">Принтеры ({printers.length})</div>
          <ul className="space-y-0.5 text-[11px]">
            {printers.map((p, i) => (
              <li key={p.name ?? `p${i}`} className="flex justify-between text-white/60">
                <span className="truncate">{p.name}</span>
                <span className="text-white/30">{p.status}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!hasAny && (
        <div className="text-sm text-white/40">
          Нет данных с сенсоров. Возможно, требуются права root для lm_sensors / smartctl.
        </div>
      )}
    </div>
  );
});

const IdentityCard = memo(function IdentityCard({
  title,
  data,
}: {
  title: string;
  data: Record<string, string | number | null>;
}) {
  const entries = Object.entries(data).filter(([, v]) => v != null && v !== '');
  return (
    <Panel title={title}>
      {entries.length === 0 ? (
        <div className="text-xs text-white/40">Нет данных</div>
      ) : (
        <dl className="grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
          {entries.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-2">
              <dt className="truncate text-[9px] uppercase tracking-wider text-white/40">{k}</dt>
              <dd className="truncate text-white/80" title={String(v)}>{String(v)}</dd>
            </div>
          ))}
        </dl>
      )}
    </Panel>
  );
});

function computeRate(cumulative: number[]): number[] {
  if (cumulative.length < 2) return [];
  const out: number[] = [];
  for (let i = 1; i < cumulative.length; i++) {
    const dt = (cumulative[i] - cumulative[i - 1]);
    out.push(Math.max(0, dt));
  }
  return out;
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
