interface FsRow {
  mount: string;
  fs: string;
  type: string;
  size: number;
  used: number;
  available: number;
  use: number;
  // Aggregate I/O (whole-system, not per-mount) — only the first row
  // renders it; subsequent rows skip to avoid implying it's per-mount.
  rxSec?: number | null;
  wxSec?: number | null;
}

interface PhysicalDisk {
  device: string;
  smartStatus: string | null;
  temperature: number | null;
  name: string;
  size: number;
}

interface DiskListProps {
  disks: FsRow[];
  staticDisks: PhysicalDisk[];
  /** Aggregate fs I/O — only displayed once, on the first row. */
  aggregateIo?: { rxSec: number | null; wxSec: number | null };
}

export function DiskList({ disks, staticDisks, aggregateIo }: DiskListProps) {
  return (
    <div className="rounded-xl border border-white/5 bg-black/40 p-3 backdrop-blur-md">
      {staticDisks.length > 0 && (
        <>
          <h3 className="mb-2 text-[10px] uppercase tracking-[0.2em] text-white/50">
            Физические диски ({staticDisks.length})
          </h3>
          <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {staticDisks.map((d) => (
              <div
                key={d.device}
                className="flex items-center justify-between rounded-lg border border-white/5 bg-black/30 p-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-white/80" title={d.name}>{d.name || d.device}</div>
                  <div className="text-[10px] text-white/40">{d.device} · {fmt(d.size)}</div>
                </div>
                <div className="ml-2 text-right text-[10px]">
                  <SmartBadge status={d.smartStatus} />
                  {d.temperature != null && (
                    <div className="mt-1 font-mono text-white/60">{d.temperature.toFixed(0)}°C</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      <h3 className="mb-2 text-[10px] uppercase tracking-[0.2em] text-white/50">Файловые системы</h3>
      <div className="space-y-3">
        {disks.length === 0 && (
          <div className="text-xs text-white/40">Нет смонтированных ФС</div>
        )}
        {disks.map((d, i) => {
          const usedPct = Number.isFinite(d.use) ? d.use : 0;
          // Only show aggregate I/O on the first row; otherwise the same
          // number would be stamped onto every row implying per-mount
          // activity that the data doesn't actually describe.
          const showIo = i === 0 && aggregateIo;
          return (
            <div key={`${d.fs}:${d.mount}`}>
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-white/80">{d.mount}</span>
                <span className="text-white/50 tabular-nums">
                  {fmt(d.used)} / {fmt(d.size)} ({usedPct.toFixed(1)}%)
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/5">
                <div
                  className={`h-full transition-all duration-500 ${
                    usedPct > 90 ? 'bg-gradient-to-r from-red-500 to-red-400' :
                    usedPct > 75 ? 'bg-gradient-to-r from-amber-500 to-amber-300' :
                    'bg-gradient-to-r from-neon-violet to-neon-cyan'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, usedPct))}%` }}
                />
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-[10px] text-white/40">
                <span>FS: {d.fs}</span>
                {d.type && <span>· {d.type}</span>}
                {showIo && aggregateIo?.rxSec != null && aggregateIo.rxSec > 0 && (
                  <span>· R: {fmtRate(aggregateIo.rxSec)}</span>
                )}
                {showIo && aggregateIo?.wxSec != null && aggregateIo.wxSec > 0 && (
                  <span>· W: {fmtRate(aggregateIo.wxSec)}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SmartBadge({ status }: { status: string | null }) {
  if (!status) return <span className="rounded bg-white/5 px-1.5 py-0.5 text-white/30">SMART ?</span>;
  const ok = /pass|ok/i.test(status);
  return (
    <span
      className={`rounded px-1.5 py-0.5 ${
        ok ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
      }`}
    >
      SMART {ok ? 'OK' : status}
    </span>
  );
}

function fmt(b: number): string {
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(0)} MB`;
  if (b < 1024 ** 4) return `${(b / 1024 ** 3).toFixed(1)} GB`;
  return `${(b / 1024 ** 4).toFixed(2)} TB`;
}

function fmtRate(b: number): string {
  if (b < 1024) return `${b.toFixed(0)} B/s`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(1)} KB/s`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB/s`;
  return `${(b / 1024 ** 3).toFixed(2)} GB/s`;
}
