import { useEffect, useState, useCallback, useRef } from 'react';
import { Copy, Check, Loader2, FileText, ArrowDown } from 'lucide-react';
import { preview as previewApi } from '../../api/client';
import type { FileEntry } from '@kylymba/shared';
import { Button } from '../ui/Button';
import { Toggle } from '../ui/Toggle';
import { cn } from '../../lib/utils';

const CHUNK = 128 * 1024;

export function TextViewer({ file }: { file: FileEntry }) {
  const [content, setContent] = useState('');
  const [totalSize, setTotalSize] = useState(0);
  const [offset, setOffset] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [wrap, setWrap] = useState(true);
  const [copied, setCopied] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async (off: number) => {
    setLoading(true);
    setErr(null);
    try {
      const r = await previewApi.text(file.id, { offset: off, maxBytes: CHUNK });
      setContent(r.content);
      setTotalSize(r.totalSize);
      setTruncated(r.truncated);
      setOffset(r.offset);
    } catch (e: any) {
      setErr(e?.message ?? 'Ошибка');
    }
    setLoading(false);
  }, [file.id]);

  useEffect(() => { load(0); }, [load]);

  const gotoOffset = (off: number) => {
    load(off);
  };

  const copy = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const goPrev = () => gotoOffset(Math.max(0, offset - CHUNK));
  const goNext = () => gotoOffset(Math.min(totalSize, offset + CHUNK));

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center gap-2 border-b border-border bg-surface/50 px-3 py-1.5 text-xs">
        <FileText className="size-3.5 text-text-dim" />
        <span className="text-text-dim">
          {totalSize > 0 ? `${(offset).toLocaleString('ru-RU')} – ${(offset + content.length).toLocaleString('ru-RU')} из ${totalSize.toLocaleString('ru-RU')} байт` : '—'}
        </span>
        <div className="ml-2 flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={goPrev} disabled={offset === 0}>←</Button>
          <Button size="sm" variant="ghost" onClick={goNext} disabled={!truncated}>→</Button>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Найти…"
            className="h-7 w-32 rounded-md border border-border bg-surface-2 px-2 text-xs text-text outline-none focus:border-primary/40"
          />
          <Toggle checked={wrap} onChange={setWrap} label="Перенос" size="sm" />
          <Button size="sm" variant="ghost" onClick={copy}>
            {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
            {copied ? 'OK' : 'Копировать'}
          </Button>
        </div>
      </div>
      <div ref={containerRef} className="flex-1 overflow-auto bg-[#0d1117] p-4">
        {loading && <div className="flex items-center justify-center py-12"><Loader2 className="size-6 animate-spin text-text-dim" /></div>}
        {err && <div className="text-sm text-red-400">{err}</div>}
        {!loading && !err && (
          <pre
            className={cn('whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-text', !wrap && 'whitespace-pre')}
            dangerouslySetInnerHTML={{
              __html: search
                ? highlightSearch(content, search)
                : content,
            }}
          />
        )}
      </div>
    </div>
  );
}

function highlightSearch(text: string, search: string): string {
  if (!search) return escape(text);
  const safe = escape(text);
  const re = new RegExp(`(${escape(search)})`, 'gi');
  return safe.replace(re, '<mark class="bg-amber-500/40 text-text rounded px-0.5">$1</mark>');
}
function escape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
