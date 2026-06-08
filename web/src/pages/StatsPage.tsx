import { useQuery } from '@tanstack/react-query';
import { BarChart3, Hash, Eye, Download as DownloadIcon, Calendar } from 'lucide-react';
import { disk, files as filesApi } from '../api/client';
import { CenterLoader } from '../components/ui/Spinner';
import { formatBytes } from '../lib/utils';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { FileKindIcon, FileKindLabel } from '../components/files/FileList';
import type { HeatmapData } from '@kylymba/shared';
import { useState } from 'react';
import { Segmented } from '../components/ui/Segmented';
import { cn } from '../lib/utils';

export function StatsPage() {
  const [days, setDays] = useState(30);
  const { data: usage, isLoading: u } = useQuery({ queryKey: ['disk-usage'], queryFn: disk.usage });
  const { data: stats, isLoading: s } = useQuery({ queryKey: ['disk-stats'], queryFn: disk.stats });
  const { data: heatmap, isLoading: h } = useQuery({ queryKey: ['heatmap', days], queryFn: () => disk.heatmap(days) });
  const { data: top, isLoading: t } = useQuery({ queryKey: ['top'], queryFn: () => filesApi.top('downloads', 10) });
  const { data: topViews, isLoading: tv } = useQuery({ queryKey: ['top-views'], queryFn: () => filesApi.top('views', 10) });
  const { data: dupes, isLoading: d } = useQuery({ queryKey: ['dupes'], queryFn: filesApi.duplicates });

  if (u || s || h || t || tv || d) return <CenterLoader />;

  const totalSize = stats?.totalSize ?? 0;
  const byKind = stats?.byKind ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">Статистика</h1>
        <p className="text-sm text-text-muted">Обзор вашего хранилища</p>
      </div>

      {usage && (
        <div className="rounded-xl border border-border bg-surface/50 p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <BarChart3 className="size-4 text-primary" /> Использование диска
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Card label="Всего" value={formatBytes(usage.totalBytes)} />
            <Card label="Использовано" value={formatBytes(usage.usedBytes)} accent />
            <Card label="Свободно" value={formatBytes(usage.freeBytes)} />
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2/60">
            <div className="h-full bg-gradient-to-r from-primary to-accent" style={{ width: `${(usage.usedBytes / usage.totalBytes) * 100}%` }} />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface/50 p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Hash className="size-4 text-primary" /> По типам
          </div>
          <div className="space-y-2">
            {byKind.map((k) => (
              <div key={k.kind} className="flex items-center gap-2 text-xs">
                <FileKindIcon kind={k.kind} className="size-3.5" />
                <span className="w-24 shrink-0 text-text-muted">{FileKindLabel(k.kind)}</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                  <div className="h-full bg-gradient-to-r from-primary to-accent" style={{ width: `${totalSize ? (k.size / totalSize) * 100 : 0}%` }} />
                </div>
                <span className="w-20 text-right font-mono text-text-dim">{formatBytes(k.size)}</span>
                <span className="w-12 text-right text-text-dim">{k.count}</span>
              </div>
            ))}
          </div>
        </div>

        {heatmap && (
          <div className="rounded-xl border border-border bg-surface/50 p-5">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Calendar className="size-4 text-primary" /> Активность · последние {days} дн.
            </div>
            <Heatmap data={heatmap} />
            <div className="mt-2 flex justify-end">
              <Segmented
                value={days}
                onChange={(v) => setDays(v as number)}
                size="sm"
                options={[
                  { value: 7, label: '7' },
                  { value: 30, label: '30' },
                  { value: 90, label: '90' },
                  { value: 365, label: '365' },
                ]}
              />
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <TopList title="Топ скачиваний" items={top ?? []} icon={<DownloadIcon className="size-3.5" />} field="downloadCount" />
        <TopList title="Топ просмотров" items={topViews ?? []} icon={<Eye className="size-3.5" />} field="viewCount" />
      </div>

      {dupes && dupes.length > 0 && (
        <div className="rounded-xl border border-border bg-surface/50 p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Hash className="size-4 text-amber-400" /> Дубликаты ({dupes.length} групп)
          </div>
          <div className="space-y-2">
            {dupes.map((d, i) => (
              <div key={i} className="flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-2.5 text-xs">
                <div className="flex-1">
                  <div className="font-mono text-amber-300">{d.hash.slice(0, 12)}…</div>
                  <div className="text-text-dim">{d.names.join(', ')}</div>
                </div>
                <span className="text-text-dim">{d.count} копий</span>
                <span className="font-mono">{formatBytes(d.size)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Card({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={cn('rounded-lg border border-border p-3', accent && 'bg-primary/5')}>
      <div className="text-[10px] uppercase tracking-wider text-text-dim">{label}</div>
      <div className={cn('mt-0.5 text-xl font-bold', accent && 'gradient-text')}>{value}</div>
    </div>
  );
}

function TopList({ title, items, icon, field }: { title: string; items: any[]; icon: React.ReactNode; field: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface/50 p-5">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
        {icon} {title}
      </div>
      <div className="space-y-1">
        {items.length === 0 ? (
          <div className="text-xs text-text-dim">Пока пусто</div>
        ) : items.map((f, i) => (
          <Link key={f.id} to={`/file/${f.id}`} className="flex items-center gap-2 rounded-md p-1.5 text-xs hover:bg-surface-2/40">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-primary/20 text-[10px] font-bold text-primary">#{i + 1}</span>
            <FileKindIcon kind={f.kind} className="size-3.5" />
            <span className="flex-1 truncate text-text">{f.name}</span>
            <span className="text-text-dim">{f[field]}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function Heatmap({ data }: { data: HeatmapData }) {
  const max = Math.max(1, data.maxCount);
  const hoursPerDay = 24;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-24 gap-1" style={{ gridTemplateColumns: `repeat(${hoursPerDay}, minmax(0, 1fr))` }}>
        {Array.from({ length: hoursPerDay }, (_, h) => (
          <div key={h} className="text-center text-[9px] text-text-dim">{h}</div>
        ))}
      </div>
      {Array.from({ length: data.days }, (_, day) => {
        const dayCells = data.cells.filter((c) => c.day === day);
        return (
          <div key={day} className="grid gap-1" style={{ gridTemplateColumns: `repeat(${hoursPerDay}, minmax(0, 1fr))` }}>
            {dayCells.map((c) => {
              const intensity = c.count / max;
              return (
                <motion.div
                  key={`${c.day}-${c.hour}`}
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="aspect-square rounded-sm"
                  style={{ background: `rgba(168, 85, 247, ${0.08 + intensity * 0.85})` }}
                  title={`День ${data.days - c.day}, час ${c.hour}: ${c.count} событий`}
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
