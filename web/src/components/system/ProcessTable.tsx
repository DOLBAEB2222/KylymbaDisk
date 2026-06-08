import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

interface Proc {
  pid: number;
  ppid?: number;
  name: string;
  cmd: string;
  cpu: number;
  mem: number;
  memRss?: number;
  user: string;
  state: string;
  started: string;
  priority?: number;
}

interface ProcessTableProps {
  processes: Proc[];
}

const MAX_ROWS = 25;

function safeCmd(cmd: string): string {
  // /proc/*/cmdline uses NUL separators; React strips them but newlines
  // / tabs survive — sanitize for the title attribute.
  return cmd.replace(/[\x00\r\n\t]+/g, ' ').slice(0, 500);
}

export function ProcessTable({ processes }: ProcessTableProps) {
  const [sort, setSort] = useState<'cpu' | 'mem'>('cpu');
  const sorted = useMemo(() => {
    return [...processes]
      .filter((p) => p.pid > 0)
      .map((p) => ({ ...p, _mem: p.mem ?? 0, _cpu: p.cpu ?? 0 }))
      .sort((a, b) => (sort === 'cpu' ? b._cpu - a._cpu : b._mem - a._mem))
      .slice(0, MAX_ROWS);
  }, [processes, sort]);

  const maxCpu = useMemo(() => Math.max(...sorted.map((x) => x._cpu), 1), [sorted]);
  const maxMem = useMemo(() => Math.max(...sorted.map((x) => x._mem), 1), [sorted]);

  return (
    <div className="rounded-xl border border-white/5 bg-black/40 p-3 backdrop-blur-md">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[10px] uppercase tracking-[0.2em] text-white/50">
          Топ процессов <span className="text-white/30">({processes.length})</span>
        </h3>
        <div className="flex gap-1" role="group" aria-label="Сортировка процессов">
          {(['cpu', 'mem'] as const).map((k) => (
            <button
              key={k}
              onClick={() => setSort(k)}
              aria-pressed={sort === k}
              aria-label={`Сортировать по ${k.toUpperCase()}`}
              className={`rounded px-2 py-0.5 text-[10px] uppercase tracking-wider transition ${
                sort === k
                  ? 'bg-neon-violet/20 text-neon-violet ring-1 ring-neon-violet/40'
                  : 'text-white/40 hover:text-white/70'
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
      <div className="max-h-72 overflow-y-auto pr-1">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-black/80 text-[9px] uppercase tracking-wider text-white/40 backdrop-blur">
            <tr>
              <th className="py-1 text-left font-normal" aria-sort={sort === 'cpu' ? 'descending' : 'none'}>PID</th>
              <th className="py-1 text-left font-normal">Команда</th>
              <th className="py-1 text-right font-normal" aria-sort="none">CPU</th>
              <th className="py-1 text-right font-normal" aria-sort={sort === 'mem' ? 'descending' : 'none'}>MEM</th>
              <th className="py-1 text-right font-normal">RSS</th>
            </tr>
          </thead>
          <tbody>
            <AnimatePresence initial={false}>
              {sorted.map((p) => (
                <motion.tr
                  key={p.pid}
                  initial={false}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="border-t border-white/5"
                >
                  <td className="py-1 text-white/40 tabular-nums">{p.pid}</td>
                  <td className="max-w-0 truncate py-1 text-white/80" title={safeCmd(p.cmd)}>
                    {p.name}
                  </td>
                  <td className="py-1 text-right tabular-nums">
                    <Bar value={p._cpu} max={maxCpu} color="violet" suffix="%" />
                  </td>
                  <td className="py-1 text-right tabular-nums">
                    <Bar value={p._mem} max={maxMem} color="cyan" suffix="%" />
                  </td>
                  <td className="py-1 text-right tabular-nums text-white/50">
                    {p.memRss && p.memRss > 0 ? fmtBytes(p.memRss * 1024) : '—'}
                  </td>
                </motion.tr>
              ))}
            </AnimatePresence>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Bar({ value, max, color, suffix }: { value: number; max: number; color: 'violet' | 'cyan'; suffix: string }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  const cls = color === 'violet' ? 'bg-neon-violet' : 'bg-neon-cyan';
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="relative inline-block h-1.5 w-12 overflow-hidden rounded-full bg-white/5 align-middle">
        <span
          className={`absolute inset-y-0 left-0 ${cls} transition-[width]`}
          style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
        />
      </span>
      <span className="w-10 text-right text-white/70">{value.toFixed(1)}{suffix}</span>
    </span>
  );
}

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
