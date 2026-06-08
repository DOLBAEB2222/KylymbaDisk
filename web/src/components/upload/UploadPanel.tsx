import { useState, useRef, useCallback, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Upload, X, Pause, Play, RotateCcw, ChevronUp, ChevronDown, Check, AlertCircle, Trash2, Loader2 as SpinnerIcon } from 'lucide-react';
import { useUpload, type UploadItem, type UploadStatus } from '../../stores/upload.store';
import { initUpload, uploadChunk, finalizeUpload, cancelUpload } from '../../api/client';
import { Button } from '../ui/Button';
import { Progress } from '../ui/Progress';
import { cn, formatBytes, formatSpeed, formatDuration } from '../../lib/utils';
import { toast } from '../../stores/toast.store';

const STATUS_LABELS: Record<UploadStatus, string> = {
  queued: 'В очереди',
  hashing: 'Хеширование',
  uploading: 'Загрузка',
  processing: 'Обработка',
  done: 'Готово',
  error: 'Ошибка',
  cancelled: 'Отменено',
  paused: 'Пауза',
};

const STATUS_COLORS: Record<UploadStatus, 'primary' | 'accent' | 'success' | 'warning'> = {
  queued: 'primary',
  hashing: 'primary',
  uploading: 'primary',
  processing: 'warning',
  done: 'success',
  error: 'accent',
  cancelled: 'primary',
  paused: 'warning',
};

export function UploadPanel() {
  const items = useUpload((s) => s.items);
  const remove = useUpload((s) => s.remove);
  const setItem = useUpload((s) => s.setItem);
  const cancel = useUpload((s) => s.cancel);
  const clearDone = useUpload((s) => s.clearDone);
  const progress = useUpload((s) => s.progress);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | 'active' | 'done'>('active');

  const active = items.filter((i) => i.status === 'uploading' || i.status === 'hashing' || i.status === 'processing' || i.status === 'queued' || i.status === 'paused').length;
  const done = items.filter((i) => i.status === 'done').length;
  const errors = items.filter((i) => i.status === 'error').length;

  const totalSpeed = items.reduce((s, i) => s + (i.status === 'uploading' ? i.speed : 0), 0);

  const filtered = items.filter((i) => {
    if (filter === 'active') return i.status !== 'done' && i.status !== 'cancelled';
    if (filter === 'done') return i.status === 'done' || i.status === 'cancelled' || i.status === 'error';
    return true;
  });

  return (
    <>
      {items.length > 0 && (
        <motion.button
          initial={{ y: 100, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 100, opacity: 0 }}
          onClick={() => setOpen(!open)}
          className="fixed bottom-4 right-4 z-40 flex items-center gap-3 rounded-full border border-border bg-surface-2/90 px-4 py-2.5 text-sm shadow-glass backdrop-blur-md"
        >
          <div className="relative flex size-8 items-center justify-center rounded-full bg-primary/20">
            {active > 0 ? (
              <SpinnerIcon className="size-4 animate-spin text-primary" />
            ) : (
              <Check className="size-4 text-emerald-400" />
            )}
            {active > 0 && (
              <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-white">
                {active}
              </span>
            )}
          </div>
          <div className="flex flex-col items-start text-left">
            <span className="text-xs font-medium text-text">
              {active > 0 ? `Загружается ${active}` : done > 0 ? `Готово: ${done}` : 'Загрузки'}
            </span>
            {totalSpeed > 0 && (
              <span className="text-[10px] text-text-dim">{formatSpeed(totalSpeed)}</span>
            )}
          </div>
          {open ? <ChevronDown className="size-4 text-text-dim" /> : <ChevronUp className="size-4 text-text-dim" />}
        </motion.button>
      )}

      <AnimatePresence>
        {open && items.length > 0 && (
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 260, damping: 28 }}
            className="fixed bottom-0 right-0 z-40 flex h-[60vh] w-full max-w-xl flex-col rounded-t-2xl border border-b-0 border-border bg-surface shadow-glass"
          >
            <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
              <Upload className="size-4 text-primary" />
              <span className="text-sm font-semibold">Загрузки</span>
              <span className="text-xs text-text-dim">{items.length}</span>
              <div className="ml-auto flex items-center gap-1">
                <FilterButtons filter={filter} onChange={setFilter} active={active} done={done + errors} />
                {(done + errors) > 0 && (
                  <Button size="sm" variant="ghost" onClick={clearDone}>Очистить</Button>
                )}
                <Button size="icon" variant="ghost" onClick={() => setOpen(false)}>
                  <X className="size-4" />
                </Button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              {filtered.length === 0 ? (
                <div className="flex h-full items-center justify-center text-sm text-text-dim">
                  Нет загрузок
                </div>
              ) : (
                filtered.map((it) => <UploadRow key={it.id} item={it} onUpdate={setItem} onRemove={remove} onCancel={cancel} onProgress={progress} />)
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function FilterButtons({ filter, onChange, active, done }: { filter: string; onChange: (f: any) => void; active: number; done: number }) {
  return (
    <div className="flex items-center gap-0.5 rounded-md border border-border bg-surface-2 p-0.5 text-[10px]">
      {[
        { id: 'active', label: `${active}`, title: 'Активные' },
        { id: 'done', label: `${done}`, title: 'Завершённые' },
        { id: 'all', label: 'Все', title: 'Все' },
      ].map((b) => (
        <button
          key={b.id}
          onClick={() => onChange(b.id)}
          className={cn(
            'rounded px-2 py-0.5 transition-colors',
            filter === b.id ? 'bg-primary/20 text-text' : 'text-text-dim hover:text-text',
          )}
          title={b.title}
        >
          {b.label}
        </button>
      ))}
    </div>
  );
}

function UploadRow({ item, onUpdate, onRemove, onCancel, onProgress }: { item: UploadItem; onUpdate: any; onRemove: any; onCancel: any; onProgress: any }) {
  const [retry, setRetry] = useState(false);

  useEffect(() => {
    if (item.status !== 'queued' || item.paused) return;
    let cancelled = false;
    const controller = new AbortController();

    const run = async () => {
      try {
        // Server finalizes the BLAKE3 hash from the assembled tmp file when
        // we call /api/upload/:id/finalize. We just init, send chunks, finalize.
        const { uploadId, chunkSize } = await initUpload({
          filename: item.name,
          size: item.size,
          folderId: null,
        });
        if (cancelled) { await cancelUpload(uploadId).catch(() => {}); return; }
        onUpdate(item.id, { uploadId, status: 'uploading' });

        const total = Math.max(1, Math.ceil(item.size / chunkSize));
        let lastTick = Date.now();
        let lastLoaded = 0;
        for (let i = 0; i < total; i++) {
          if (cancelled) break;
          const start = i * chunkSize;
          const end = Math.min(item.size, start + chunkSize);
          const blob = item.file.slice(start, end);
          await uploadChunk(uploadId, i, blob);
          const loaded = end;
          const now = Date.now();
          if (now - lastTick > 250) {
            const speed = (loaded - lastLoaded) / ((now - lastTick) / 1000);
            onProgress(item.id, loaded, speed);
            lastTick = now;
            lastLoaded = loaded;
          }
        }
        if (cancelled) {
          await cancelUpload(uploadId).catch(() => {});
          return;
        }
        onUpdate(item.id, { uploaded: item.size, status: 'processing' });
        const { file, deduplicated } = await finalizeUpload(uploadId);
        onUpdate(item.id, { status: 'done', fileId: file.id, deduplicated, uploaded: item.size });
        if (deduplicated) toast.info('Дедуплицирован', item.name);
      } catch (err: any) {
        if (cancelled) return;
        onUpdate(item.id, { status: 'error', error: err?.message ?? 'Ошибка' });
      }
    };

    run();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [item.id, item.status, item.paused, retry]);

  const handleCancel = () => onCancel(item.id);
  const handlePause = () => {
    if (item.paused) onUpdate(item.id, { paused: false, status: 'uploading' });
    else onUpdate(item.id, { paused: true });
  };
  const handleRetry = () => {
    onUpdate(item.id, { status: 'queued', paused: false, error: undefined });
    setRetry(!retry);
  };

  return (
    <div className="mb-1.5 rounded-lg border border-border bg-surface-2/40 p-2.5">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-xs font-medium text-text">{item.name}</span>
            {item.deduplicated && <span className="rounded bg-amber-500/20 px-1 text-[9px] text-amber-300">дедуп</span>}
          </div>
          <div className="mt-1 flex items-center gap-2 text-[10px] text-text-dim">
            <span>{formatBytes(item.uploaded)} / {formatBytes(item.size)}</span>
            {item.status === 'uploading' && item.speed > 0 && (
              <>
                <span>·</span>
                <span>{formatSpeed(item.speed)}</span>
                <span>·</span>
                <span>{formatDuration(item.eta)}</span>
              </>
            )}
            {item.error && <span className="text-red-400">· {item.error}</span>}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {item.status === 'uploading' && (
            <Button size="icon" variant="ghost" onClick={handlePause}><Pause className="size-3.5" /></Button>
          )}
          {item.paused && (
            <Button size="icon" variant="ghost" onClick={handlePause}><Play className="size-3.5" /></Button>
          )}
          {item.status === 'error' && (
            <Button size="icon" variant="ghost" onClick={handleRetry}><RotateCcw className="size-3.5" /></Button>
          )}
          {item.status !== 'done' && (
            <Button size="icon" variant="ghost" onClick={handleCancel}><X className="size-3.5" /></Button>
          )}
          {item.status === 'done' && (
            <Button size="icon" variant="ghost" onClick={() => onRemove(item.id)}><Trash2 className="size-3.5" /></Button>
          )}
        </div>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <Progress
          value={item.status === 'done' ? item.size : item.uploaded}
          max={item.size}
          variant={item.error ? 'accent' : STATUS_COLORS[item.status]}
          size="sm"
          className="flex-1"
          indeterminate={item.status === 'hashing' || item.status === 'processing'}
        />
        <span className={cn(
          'shrink-0 text-[10px] font-medium',
          item.status === 'done' && 'text-emerald-400',
          item.status === 'error' && 'text-red-400',
          (item.status === 'uploading' || item.status === 'hashing' || item.status === 'processing') && 'text-primary',
        )}>
          {STATUS_LABELS[item.status]}
        </span>
      </div>
    </div>
  );
}
