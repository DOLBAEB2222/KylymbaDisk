import { useEffect, useState } from 'react';
import { codeToHtml, type BundledLanguage } from 'shiki';
import { Copy, Check, Loader2 } from 'lucide-react';
import { preview as previewApi } from '../../api/client';
import type { FileEntry } from '@kylymba/shared';
import { Button } from '../ui/Button';
import { Toggle } from '../ui/Toggle';
import { cn } from '../../lib/utils';

const EXT_LANG: Record<string, BundledLanguage> = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx',
  ts: 'typescript', tsx: 'tsx',
  py: 'python', rb: 'ruby', rs: 'rust', go: 'go', java: 'java', kt: 'kotlin',
  c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', hpp: 'cpp',
  cs: 'csharp', php: 'php', swift: 'swift', scala: 'scala', sh: 'bash', bash: 'bash', zsh: 'bash',
  html: 'html', htm: 'html', css: 'css', scss: 'scss', sass: 'sass', less: 'less',
  json: 'json', jsonc: 'jsonc',
  xml: 'xml', svg: 'xml',
  yaml: 'yaml', yml: 'yaml', toml: 'toml', ini: 'ini', conf: 'ini',
  sql: 'sql', graphql: 'graphql', gql: 'graphql',
  md: 'markdown', markdown: 'markdown',
  vue: 'vue', svelte: 'svelte', astro: 'astro',
  dart: 'dart', lua: 'lua', r: 'r', pl: 'perl', ex: 'elixir', erl: 'erlang', hs: 'haskell',
  dockerfile: 'dockerfile', makefile: 'makefile',
};

export function CodeViewer({ file }: { file: FileEntry }) {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const lang = EXT_LANG[ext] ?? 'text';
  const [content, setContent] = useState<string | null>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setContent(null);
    setHtml(null);
    setErr(null);
    (async () => {
      try {
        const r = await previewApi.text(file.id, { maxBytes: 256 * 1024 });
        if (cancelled) return;
        setContent(r.content);
        try {
          const h = await codeToHtml(r.content, { lang, theme: 'github-dark' });
          if (!cancelled) setHtml(h);
        } catch {
          setHtml(null);
        }
      } catch (e: any) {
        if (!cancelled) setErr(e?.message ?? 'Не удалось прочитать файл');
      }
    })();
    return () => { cancelled = true; };
  }, [file.id, lang]);

  const copy = async () => {
    if (!content) return;
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (err) {
    return <div className="flex h-full items-center justify-center text-sm text-red-400">{err}</div>;
  }

  if (!content) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="size-8 animate-spin text-text-dim" />
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center gap-2 border-b border-border bg-surface/50 px-3 py-1.5 text-xs">
        <span className="rounded bg-primary/20 px-1.5 py-0.5 font-mono text-[10px] text-primary">{lang}</span>
        <span className="text-text-dim">{content.length.toLocaleString('ru-RU')} символов</span>
        <div className="ml-auto flex items-center gap-2">
          <Toggle checked={wrap} onChange={setWrap} label="Перенос" size="sm" />
          <Button size="sm" variant="ghost" onClick={copy}>
            {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
            {copied ? 'Скопировано' : 'Копировать'}
          </Button>
        </div>
      </div>
      <div className="flex-1 overflow-auto bg-[#0d1117] p-4">
        {html ? (
          <div
            className={cn('text-xs leading-relaxed', wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre')}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <pre className={cn('text-xs text-text', wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre')}>{content}</pre>
        )}
      </div>
    </div>
  );
}
