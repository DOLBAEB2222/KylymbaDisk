import { useEffect, useState } from 'react';
import { Folder, File, Archive, Download, Loader2, ChevronRight, FileText, FileArchive } from 'lucide-react';
import { preview as previewApi } from '../../api/client';
import type { FileEntry } from '@kylymba/shared';
import { Button } from '../ui/Button';
import { formatBytes } from '../../lib/utils';

interface Entry { name: string; path: string; size: number; isDir: boolean; }

export function ArchiveViewer({ file }: { file: FileEntry }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    previewApi.archive(file.id)
      .then((r) => { if (!cancelled) setEntries(r.listing?.entries ?? []); })
      .catch((e) => { if (!cancelled) setErr(e?.message ?? 'Не удалось прочитать архив'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [file.id]);

  if (loading) return <div className="flex h-full items-center justify-center"><Loader2 className="size-8 animate-spin text-text-dim" /></div>;
  if (err) return <div className="flex h-full items-center justify-center text-sm text-red-400">{err}</div>;
  if (!entries) return null;

  const filtered = filter
    ? entries.filter((e) => e.path.toLowerCase().includes(filter.toLowerCase()))
    : entries;

  const dirCount = entries.filter((e) => e.isDir).length;
  const fileCount = entries.length - dirCount;
  const totalSize = entries.filter((e) => !e.isDir).reduce((s, e) => s + e.size, 0);

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center gap-2 border-b border-border bg-surface/50 px-3 py-1.5 text-xs">
        <FileArchive className="size-3.5 text-text-dim" />
        <span className="text-text-dim">{fileCount} файлов, {dirCount} папок, {formatBytes(totalSize)}</span>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Фильтр…"
          className="ml-2 h-7 w-32 rounded-md border border-border bg-surface-2 px-2 text-xs text-text outline-none focus:border-primary/40"
        />
        <a
          href={previewApi.extractArchive(file.id, 'x')}
          download
          className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2 py-1 text-xs text-text-muted transition-colors hover:border-primary/50 hover:text-text"
        >
          <Download className="size-3.5" /> Скачать
        </a>
      </div>
      <div className="flex-1 overflow-auto">
        <div className="grid grid-cols-[1fr_120px] gap-2 border-b border-border bg-surface-2/40 px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-dim">
          <div>Путь</div>
          <div className="text-right">Размер</div>
        </div>
        {filtered.map((e) => (
          <div key={e.path} className="grid grid-cols-[1fr_120px] gap-2 border-b border-border/40 px-4 py-1.5 text-xs transition-colors hover:bg-surface-2/40">
            <div className="flex min-w-0 items-center gap-1.5">
              {e.isDir ? <Folder className="size-3.5 text-amber-400" /> : <File className="size-3.5 text-text-muted" />}
              <span className="truncate font-mono text-text">{e.path}</span>
            </div>
            <div className="text-right text-text-dim">{e.isDir ? '—' : formatBytes(e.size)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
