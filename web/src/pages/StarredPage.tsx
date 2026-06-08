import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Star, Trash2 } from 'lucide-react';
import { files as filesApi } from '../api/client';
import { CenterLoader } from '../components/ui/Spinner';
import { FileRow, FileGrid } from '../components/files/FileList';
import { useUI } from '../stores/ui.store';
import { Segmented } from '../components/ui/Segmented';
import { Button } from '../components/ui/Button';
import { toast } from '../stores/toast.store';

export function StarredPage() {
  const view = useUI((s) => s.view);
  const setView = useUI((s) => s.setView);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['starred'], queryFn: () => filesApi.list({ starred: true, pageSize: 200 }) });
  const [bulkBusy, setBulkBusy] = useState(false);

  const unstarAll = async () => {
    if (!data) return;
    if (!confirm('Убрать из избранного всё?')) return;
    setBulkBusy(true);
    try {
      await filesApi.bulkStar(data.items.map((f) => f.id), false);
      qc.invalidateQueries({ queryKey: ['starred'] });
      toast.success('Готово');
    } catch { /* ignore */ }
    setBulkBusy(false);
  };

  if (isLoading) return <CenterLoader />;

  return (
    <div className="flex h-full flex-col">
      <div className="glass sticky top-0 z-10 flex items-center gap-3 border-b border-border px-6 py-3">
        <Star className="size-5 fill-amber-400 text-amber-400" />
        <div>
          <h1 className="text-lg font-semibold">Избранное</h1>
          <div className="text-xs text-text-dim">{data?.total ?? 0} файлов</div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {data && data.total > 0 && (
            <Button variant="ghost" size="sm" onClick={unstarAll} loading={bulkBusy}>Убрать всё</Button>
          )}
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: 'list' as const, label: 'Список' },
              { value: 'grid' as const, label: 'Сетка' },
            ]}
            size="sm"
          />
        </div>
      </div>
      <div className="flex-1 overflow-auto p-6">
        {data && data.items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-text-dim">
            <Star className="size-12 opacity-30" />
            <div className="text-sm">Нет избранных файлов</div>
          </div>
        ) : data && view === 'list' ? (
          <div className="rounded-xl border border-border bg-surface/50">
            <div className="grid grid-cols-[1fr_120px_140px_120px] gap-2 border-b border-border bg-surface-2/40 px-4 py-2 text-[10px] font-semibold uppercase tracking-wider text-text-dim">
              <div>Имя</div>
              <div>Размер</div>
              <div>Тип</div>
              <div>Изменён</div>
            </div>
            {data.items.map((item, i) => <FileRow key={item.id} item={item} index={i} />)}
          </div>
        ) : data ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
            {data.items.map((item, i) => <FileGrid key={item.id} item={item} index={i} />)}
          </div>
        ) : null}
      </div>
    </div>
  );
}
