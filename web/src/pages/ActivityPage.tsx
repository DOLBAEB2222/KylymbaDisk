import { useState, useMemo } from 'react';
import { Activity as ActivityIcon, Upload, Download, Trash2, Edit3, Share2, LogIn, AlertCircle, Filter } from 'lucide-react';
import { useActivity } from '../stores/activity.store';
import { useQuery } from '@tanstack/react-query';
import { disk } from '../api/client';
import { CenterLoader } from '../components/ui/Spinner';
import { Segmented } from '../components/ui/Segmented';
import { Badge } from '../components/ui/Badge';
import { formatRelative, cn } from '../lib/utils';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';

const ACTION_ICONS: Record<string, any> = {
  upload: Upload, download: Download, delete: Trash2, rename: Edit3, move: Edit3,
  share: Share2, login: LogIn, login_failed: AlertCircle,
};
const ACTION_LABELS: Record<string, string> = {
  upload: 'загрузил', download: 'скачал', delete: 'удалил', rename: 'переименовал',
  move: 'переместил', share: 'поделился', login: 'вошёл', login_failed: 'неудачный вход',
};
const ACTION_COLORS: Record<string, string> = {
  upload: 'bg-emerald-500/15 text-emerald-300',
  download: 'bg-blue-500/15 text-blue-300',
  delete: 'bg-red-500/15 text-red-300',
  rename: 'bg-amber-500/15 text-amber-300',
  move: 'bg-violet-500/15 text-violet-300',
  share: 'bg-cyan-500/15 text-cyan-300',
  login: 'bg-slate-500/15 text-slate-300',
  login_failed: 'bg-red-500/20 text-red-300',
};

export function ActivityPage() {
  const live = useActivity((s) => s.entries);
  const { data, isLoading } = useQuery({ queryKey: ['activity-full'], queryFn: () => disk.activity(500) });
  const [filter, setFilter] = useState<string>('all');
  const navigate = useNavigate();
  const entries = data ?? live;

  const filtered = useMemo(() => {
    if (filter === 'all') return entries;
    return entries.filter((e) => e.action === filter);
  }, [entries, filter]);

  if (isLoading && !live.length) return <CenterLoader />;

  return (
    <div className="flex h-full flex-col">
      <div className="glass sticky top-0 z-10 flex items-center gap-3 border-b border-border px-6 py-3">
        <ActivityIcon className="size-5 text-primary" />
        <h1 className="text-lg font-semibold">Активность</h1>
        <div className="ml-auto">
          <Segmented
            value={filter}
            onChange={setFilter}
            size="sm"
            options={[
              { value: 'all', label: 'Всё' },
              { value: 'upload', label: 'Загрузки' },
              { value: 'download', label: 'Скачивания' },
              { value: 'delete', label: 'Удаления' },
              { value: 'share', label: 'Ссылки' },
            ]}
          />
        </div>
      </div>
      <div className="flex-1 overflow-auto p-6">
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-text-dim">
            <ActivityIcon className="size-12 opacity-30" />
            <div className="text-sm">Нет активности</div>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-1">
            {filtered.map((e, i) => {
              const Icon = ACTION_ICONS[e.action] ?? ActivityIcon;
              return (
                <motion.div
                  key={e.id}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.005 }}
                  onClick={() => {
                    if (e.targetType === 'file') navigate(`/file/${e.targetId}`);
                    if (e.targetType === 'folder') navigate(`/folder/${e.targetId}`);
                  }}
                  className="group flex items-start gap-3 rounded-lg border border-transparent p-2.5 transition-colors hover:border-border hover:bg-surface/40"
                >
                  <div className={cn('flex size-8 shrink-0 items-center justify-center rounded-md', ACTION_COLORS[e.action] ?? 'bg-surface-3 text-text-muted')}>
                    <Icon className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-medium text-text">{e.username ?? 'Система'}</span>
                      <span className="text-text-muted">{ACTION_LABELS[e.action] ?? e.action}</span>
                      {e.targetName && <span className="truncate text-text">{e.targetName}</span>}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[10px] text-text-dim">
                      {e.ip && e.ip !== 'unknown' && <Badge variant="default">IP {e.ip}</Badge>}
                      {(e as any).userAgent && <span className="truncate">{String((e as any).userAgent).slice(0, 60)}</span>}
                    </div>
                  </div>
                  <div className="text-xs text-text-dim">{formatRelative(e.createdAt)}</div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
