import { useEffect, useState } from 'react';
import { codeToHtml } from 'shiki';
import { Copy, Check, Loader2, FileText } from 'lucide-react';
import { preview as previewApi } from '../../api/client';
import type { FileEntry } from '@kylymba/shared';
import { Button } from '../ui/Button';

export function MarkdownViewer({ file }: { file: FileEntry }) {
  const [content, setContent] = useState<string | null>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setContent(null);
    setErr(null);
    (async () => {
      try {
        const r = await previewApi.text(file.id, { maxBytes: 1024 * 1024 });
        if (cancelled) return;
        setContent(r.content);
        try {
          const h = await codeToHtml(r.content, { lang: 'markdown', theme: 'github-dark' });
          if (!cancelled) setHtml(h);
        } catch { /* ignore */ }
      } catch (e: any) {
        if (!cancelled) setErr(e?.message ?? 'Ошибка');
      }
    })();
    return () => { cancelled = true; };
  }, [file.id]);

  if (err) return <div className="flex h-full items-center justify-center text-sm text-red-400">{err}</div>;
  if (!content) return <div className="flex h-full items-center justify-center"><Loader2 className="size-8 animate-spin text-text-dim" /></div>;

  const copy = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center gap-2 border-b border-border bg-surface/50 px-3 py-1.5 text-xs">
        <FileText className="size-3.5 text-text-dim" />
        <span className="text-text-dim">Markdown</span>
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={copy}>
            {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
            {copied ? 'Скопировано' : 'Копировать'}
          </Button>
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-0">
        <div className="overflow-auto border-r border-border bg-[#0d1117] p-4">
          <pre className="whitespace-pre-wrap break-words text-xs text-text font-mono">{content}</pre>
        </div>
        <div className="overflow-auto bg-surface p-6">
          {html ? (
            <div className="prose prose-invert max-w-none text-sm" dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            <pre className="whitespace-pre-wrap text-sm text-text">{content}</pre>
          )}
        </div>
      </div>
    </div>
  );
}
