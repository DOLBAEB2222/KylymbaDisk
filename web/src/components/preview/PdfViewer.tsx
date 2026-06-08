import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Loader2, FileText } from 'lucide-react';
import { files as filesApi } from '../../api/client';
import type { FileEntry } from '@kylymba/shared';
import { Button } from '../ui/Button';
import { Tooltip } from '../ui/Tooltip';

let pdfjsLib: any = null;
async function loadPdfjs() {
  if (pdfjsLib) return pdfjsLib;
  const lib = await import('pdfjs-dist');
  // @ts-ignore
  const workerSrc = (await import('pdfjs-dist/build/pdf.worker.mjs?url')).default;
  lib.GlobalWorkerOptions.workerSrc = workerSrc;
  pdfjsLib = lib;
  return lib;
}

export function PdfViewer({ file }: { file: FileEntry }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<any>(null);
  const [page, setPage] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.2);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);
    setPdf(null);
    setPage(1);
    (async () => {
      try {
        const lib = await loadPdfjs();
        const loadingTask = lib.getDocument({ url: filesApi.rawUrl(file.id) });
        const doc = await loadingTask.promise;
        if (cancelled) return;
        setPdf(doc);
        setNumPages(doc.numPages);
        setLoading(false);
      } catch (e: any) {
        if (!cancelled) {
          setErr(e?.message ?? 'Не удалось открыть PDF');
          setLoading(false);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [file.id]);

  useEffect(() => {
    if (!pdf || !containerRef.current) return;
    let cancelled = false;
    containerRef.current.innerHTML = '';
    (async () => {
      try {
        const p = await pdf.getPage(page);
        const viewport = p.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.className = 'shadow-card';
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        containerRef.current?.appendChild(canvas);
        const ctx = canvas.getContext('2d');
        if (!ctx || cancelled) return;
        await p.render({ canvasContext: ctx, viewport, canvas }).promise;
      } catch (e) {
        if (!cancelled) setErr('Не удалось отрисовать страницу');
      }
    })();
    return () => { cancelled = true; };
  }, [pdf, page, scale]);

  return (
    <div className="flex h-full w-full flex-col bg-surface-2/50">
      <div className="flex items-center gap-1 border-b border-border bg-surface/50 px-3 py-1.5 text-xs">
        <Tooltip content="Уменьшить">
          <Button size="icon" variant="ghost" onClick={() => setScale((s) => Math.max(0.5, s - 0.2))}><ZoomOut className="size-3.5" /></Button>
        </Tooltip>
        <span className="min-w-[3rem] text-center font-mono text-text-dim">{Math.round(scale * 100)}%</span>
        <Tooltip content="Увеличить">
          <Button size="icon" variant="ghost" onClick={() => setScale((s) => Math.min(3, s + 0.2))}><ZoomIn className="size-3.5" /></Button>
        </Tooltip>
        <div className="mx-3 h-4 w-px bg-border" />
        <Tooltip content="Предыдущая">
          <Button size="icon" variant="ghost" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
            <ChevronLeft className="size-3.5" />
          </Button>
        </Tooltip>
        <span className="text-text-dim">
          <input
            type="number" min={1} max={numPages || 1}
            value={page}
            onChange={(e) => setPage(Math.max(1, Math.min(numPages, Number(e.target.value) || 1)))}
            className="w-12 rounded bg-surface-3 px-1.5 py-0.5 text-center text-text"
          />
          <span className="mx-1">/</span>
          <span>{numPages}</span>
        </span>
        <Tooltip content="Следующая">
          <Button size="icon" variant="ghost" onClick={() => setPage((p) => Math.min(numPages, p + 1))} disabled={page >= numPages}>
            <ChevronRight className="size-3.5" />
          </Button>
        </Tooltip>
        <div className="ml-auto">
          <a
            href={filesApi.downloadUrl(file.id)}
            download={file.name}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2 py-1 text-xs text-text-muted transition-colors hover:border-primary/50 hover:text-text"
          >
            <FileText className="size-3.5" /> Скачать
          </a>
        </div>
      </div>
      <div className="relative flex flex-1 items-start justify-center overflow-auto p-4">
        {loading && <Loader2 className="mt-12 size-8 animate-spin text-text-dim" />}
        {err && <div className="mt-12 text-sm text-red-400">{err}</div>}
        <div ref={containerRef} className="flex flex-col items-center gap-2" />
      </div>
    </div>
  );
}
