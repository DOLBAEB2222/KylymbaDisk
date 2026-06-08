import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2, AlertTriangle, Loader2, RotateCcw } from 'lucide-react';
import { files as filesApi } from '../api/client';
import { CenterLoader } from '../components/ui/Spinner';
import { Button } from '../components/ui/Button';
import { toast } from '../stores/toast.store';
import { formatBytes, formatRelative } from '../lib/utils';
import { useState } from 'react';
import { FileKindIcon } from '../components/files/FileList';
import { motion } from 'framer-motion';

export function TrashPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['trash'], queryFn: () => filesApi.list({ trashed: true, pageSize: 200 }) });
  const [busy, setBusy] = useState(false);

  const empty = async () => {
    if (!confirm('Удалить все файлы из корзины безвозвратно?')) return;
    setBusy(true);
    try {
      const r = await filesApi.emptyTrash();
      qc.invalidateQueries({ queryKey: ['trash'] });
      qc.invalidateQueries({ queryKey: ['disk-stats'] });
      toast.success(`Удалено: ${r.purged}`);
    } catch { /* ignore */ }
    setBusy(false);
  };

  if (isLoading) return <CenterLoader />;

  return (
    <div className="flex h-full flex-col">
      <div className="glass sticky top-0 z-10 flex items-center gap-3 border-b border-border px-6 py-3">
        <Trash2 className="size-5 text-red-400" />
        <div>
          <h1 className="text-lg font-semibold">Корзина</h1>
          <div className="text-xs text-text-dim">
            {data?.total ?? 0} файлов · {formatBytes(data?.items.reduce((s, i) => s + (i.size ?? 0), 0) ?? 0)}
          </div>
        </div>
        <div className="ml-auto">
          {data && data.total > 0 && (
            <Button variant="danger" size="sm" onClick={empty} loading={busy} leftIcon={<AlertTriangle className="size-4" />}>
              Очистить корзину
            </Button>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-auto p-6">
        {data && data.items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-text-dim">
            <Trash2 className="size-12 opacity-30" />
            <div className="text-sm">Корзина пуста</div>
          </div>
        ) : (
          <div className="space-y-1">
            {data?.items.map((f, i) => (
              <motion.div
                key={f.id}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.01 }}
                className="flex items-center gap-3 rounded-lg border border-border bg-surface/50 p-3 transition-colors hover:bg-surface-2/50"
              >
                <FileKindIcon kind={f.kind} className="size-4" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-text">{f.name}</div>
                  <div className="text-[10px] text-text-dim">
                    Удалено {formatRelative(f.deletedAt)} · {formatBytes(f.size)}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<RotateCcw className="size-3.5" />}
                  onClick={async () => {
                    await filesApi.restore(f.id);
                    qc.invalidateQueries({ queryKey: ['trash'] });
                    qc.invalidateQueries({ queryKey: ['files'] });
                    toast.success('Восстановлено');
                  }}
                >
                  Восстановить
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  leftIcon={<Trash2 className="size-3.5" />}
                  onClick={async () => {
                    if (!confirm('Удалить навсегда?')) return;
                    await filesApi.permanentDelete(f.id);
                    qc.invalidateQueries({ queryKey: ['trash'] });
                    toast.success('Удалено навсегда');
                  }}
                >
                  Удалить
                </Button>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
