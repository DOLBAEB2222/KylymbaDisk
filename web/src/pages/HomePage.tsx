import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { Folder, FileText, Image as ImageIcon, Film, Music, HardDrive, Clock, Star, Trash2, Activity as ActivityIcon, BarChart3, ArrowRight } from 'lucide-react';
import { folders as foldersApi, files as filesApi, disk } from '../api/client';
import { useUI } from '../stores/ui.store';
import { useActivity } from '../stores/activity.store';
import { formatBytes, formatRelative, cn } from '../lib/utils';
import { useNavigate } from 'react-router-dom';
import { FileKindIcon, FileKindLabel } from '../components/files/FileList';

export function HomePage() {
  const navigate = useNavigate();
  const recent = useActivity((s) => s.entries);
  const showNsfw = useUI((s) => s.showNsfw);

  const { data: folders } = useQuery({ queryKey: ['folders-home'], queryFn: () => foldersApi.list(null) });
  const { data: root } = useQuery({ queryKey: ['files-home'], queryFn: () => filesApi.list({ folderId: null, pageSize: 12 }) });
  const { data: usage } = useQuery({ queryKey: ['disk-usage'], queryFn: disk.usage });
  const { data: stats } = useQuery({ queryKey: ['disk-stats'], queryFn: disk.stats });
  const { data: starred } = useQuery({ queryKey: ['starred'], queryFn: () => filesApi.list({ starred: true, pageSize: 8 }) });
  const { data: recents } = useQuery({ queryKey: ['recents'], queryFn: () => filesApi.list({ sortBy: 'updatedAt', sortDir: 'desc', pageSize: 8 }) });
  const { data: top } = useQuery({ queryKey: ['top-downloads'], queryFn: () => filesApi.top('downloads', 5) });

  const totalSize = stats?.totalSize ?? 0;
  const totalFiles = stats?.totalFiles ?? 0;
  const usagePct = usage ? (usage.usedBytes / usage.totalBytes) * 100 : 0;
  const byKind = stats?.byKind ?? [];
  const colorByKind: Record<string, string> = {
    image: 'bg-cyan-500', video: 'bg-rose-500', audio: 'bg-emerald-500', document: 'bg-blue-500',
    code: 'bg-amber-500', archive: 'bg-orange-500', font: 'bg-pink-500', text: 'bg-slate-500', ebook: 'bg-indigo-500', other: 'bg-text-muted',
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-2xl font-bold text-text">Добро пожаловать в Кылымбу</h1>
        <p className="text-sm text-text-muted">Ваш личный диск — всё под рукой</p>
      </motion.div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard icon={<HardDrive className="size-4" />} label="Файлов" value={totalFiles.toLocaleString('ru-RU')} />
        <StatCard icon={<FileText className="size-4" />} label="Объём" value={formatBytes(totalSize)} />
        <StatCard icon={<ActivityIcon className="size-4" />} label="Активность" value={`${recent.length} событий`} />
        <StatCard icon={<Star className="size-4" />} label="Избранное" value={`${starred?.total ?? 0}`} />
      </div>

      {usage && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="rounded-xl border border-border bg-surface/50 p-5"
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <HardDrive className="size-4 text-primary" />
              <span className="text-sm font-semibold text-text">Диск</span>
              <span className="text-[10px] text-text-dim">
                ({usage.source === 'agent' ? 'агент' : usage.source === 'mixed' ? 'смешанный' : 'локально'})
              </span>
            </div>
            <span className="font-mono text-xs text-text-dim">{usagePct.toFixed(1)}%</span>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-surface-3">
            <motion.div
              className="h-full bg-gradient-to-r from-primary to-accent"
              initial={{ width: 0 }}
              animate={{ width: `${usagePct}%` }}
              transition={{ duration: 0.8 }}
            />
          </div>
          <div className="mt-2 flex justify-between text-[10px] text-text-dim">
            <span>Использовано {formatBytes(usage.usedBytes)}</span>
            <span>Свободно {formatBytes(usage.freeBytes)} из {formatBytes(usage.totalBytes)}</span>
          </div>
        </motion.div>
      )}

      {byKind.length > 0 && (
        <div className="rounded-xl border border-border bg-surface/50 p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-text">
            <BarChart3 className="size-4 text-primary" />
            По типам
          </div>
          <div className="space-y-2">
            {byKind.slice(0, 8).map((k) => {
              const pct = totalSize > 0 ? (k.size / totalSize) * 100 : 0;
              return (
                <div key={k.kind} className="flex items-center gap-2 text-xs">
                  <span className="w-20 shrink-0 capitalize text-text-muted">{FileKindLabel(k.kind)}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-3">
                    <div className={cn('h-full', colorByKind[k.kind] ?? 'bg-text-muted')} style={{ width: `${pct}%` }} />
                  </div>
                  <span className="w-16 text-right font-mono text-text-dim">{formatBytes(k.size)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {folders && folders.length > 0 && (
        <Section title="Папки" icon={<Folder className="size-4" />}>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-6">
            {folders.slice(0, 12).map((f) => (
              <Link
                key={f.id}
                to={`/folder/${f.id}`}
                className="group flex items-center gap-2.5 rounded-xl border border-border bg-surface/50 p-3 transition-all hover:border-primary/50 hover:shadow-glow-soft"
              >
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/20">
                  <Folder className="size-5 text-amber-400" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-text">{f.name}</div>
                  <div className="text-[10px] text-text-dim">{f.fileCount ?? 0} файлов</div>
                </div>
              </Link>
            ))}
          </div>
        </Section>
      )}

      {root && root.items.length > 0 && (
        <Section title="Файлы в корне" icon={<FileText className="size-4" />}>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-6">
            {root.items.slice(0, 12).map((f) => (
              <Link
                key={f.id}
                to={`/file/${f.id}`}
                className="group flex items-center gap-2.5 rounded-xl border border-border bg-surface/50 p-3 transition-all hover:border-primary/50 hover:shadow-glow-soft"
              >
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/15">
                  <FileKindIcon kind={f.kind} className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-text">{f.name}</div>
                  <div className="text-[10px] text-text-dim">{formatBytes(f.size)}</div>
                </div>
              </Link>
            ))}
          </div>
        </Section>
      )}

      {recents && recents.items.length > 0 && (
        <Section title="Недавние" icon={<Clock className="size-4" />}>
          <div className="space-y-1">
            {recents.items.slice(0, 6).map((f) => (
              <Link
                key={f.id}
                to={`/file/${f.id}`}
                className="flex items-center gap-3 rounded-lg border border-transparent p-2 transition-colors hover:border-border hover:bg-surface/50"
              >
                <FileKindIcon kind={f.kind} className="size-4" />
                <span className="flex-1 truncate text-sm text-text">{f.name}</span>
                <span className="text-xs text-text-dim">{formatRelative(f.updatedAt)}</span>
              </Link>
            ))}
          </div>
        </Section>
      )}

      {top && top.length > 0 && (
        <Section title="Топ скачиваний" icon={<ActivityIcon className="size-4" />}>
          <div className="space-y-1">
            {top.map((f, i) => (
              <Link
                key={f.id}
                to={`/file/${f.id}`}
                className="flex items-center gap-3 rounded-lg border border-transparent p-2 transition-colors hover:border-border hover:bg-surface/50"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/20 text-xs font-bold text-primary">#{i + 1}</span>
                <FileKindIcon kind={f.kind} className="size-4" />
                <span className="flex-1 truncate text-sm text-text">{f.name}</span>
                <span className="text-xs text-text-dim">{f.downloadCount} скач.</span>
              </Link>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border border-border bg-surface/50 p-4"
    >
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-dim">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-2xl font-bold text-text">{value}</div>
    </motion.div>
  );
}

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-text">
        {icon}
        {title}
      </div>
      {children}
    </section>
  );
}
