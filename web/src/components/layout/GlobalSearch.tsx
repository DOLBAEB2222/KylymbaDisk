import { useEffect, useRef, useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, File, Folder, X, Loader2, Hash, Image as ImageIcon, Music, Video, FileText, Code, Archive } from 'lucide-react';
import { search } from '../../api/client';
import type { SearchResult as SearchResultT } from '@kylymba/shared';
import { useNavigate } from 'react-router-dom';

export function GlobalSearch({ open, onClose, navigate }: { open: boolean; onClose: () => void; navigate: (path: string) => void }) {
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SearchResultT | null>(null);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      setQ('');
      setResult(null);
    }
  }, [open]);

  useEffect(() => {
    if (!q || q.length < 2) {
      setResult(null);
      return;
    }
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await search.query(q, { limit: 20 });
        setResult(r);
        setActive(0);
      } catch { /* ignore */ }
      setLoading(false);
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  const items = useMemo(() => {
    if (!result) return [];
    return [
      ...(result.folders ?? []).map((f) => ({ kind: 'folder' as const, id: f.id, name: f.name, path: f.path, subtitle: f.path, icon: <Folder className="size-4" /> })),
      ...(result.files ?? []).map((f) => ({ kind: 'file' as const, id: f.id, name: f.name, subtitle: `${f.kind} · ${(f.size / 1024).toFixed(1)} КБ`, icon: <File className="size-4" /> })),
    ];
  }, [result]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (items.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive((a) => Math.min(items.length - 1, a + 1));
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((a) => Math.max(0, a - 1));
      }
      if (e.key === 'Enter') {
        const it = items[active];
        if (it) {
          if (it.kind === 'folder') navigate(`/folder/${it.id}`);
          else navigate(`/file/${it.id}`);
          onClose();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, items, active, navigate, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[10vh]">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 300, damping: 28 }}
            className="glass-strong relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl border border-border shadow-glass"
          >
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <Search className="size-5 text-text-dim" />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Поиск файлов и папок…"
                className="flex-1 bg-transparent text-base text-text outline-none placeholder:text-text-dim"
              />
              {loading && <Loader2 className="size-4 animate-spin text-text-dim" />}
              <button onClick={onClose} className="rounded p-1 text-text-dim hover:bg-surface-3 hover:text-text">
                <X className="size-4" />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-2">
              {items.length === 0 && !loading && q.length >= 2 && (
                <div className="py-12 text-center text-sm text-text-dim">Ничего не найдено</div>
              )}
              {items.length === 0 && q.length < 2 && (
                <div className="py-12 text-center text-sm text-text-dim">
                  Введите минимум 2 символа · ↑↓ для навигации · Enter для открытия
                </div>
              )}
              {items.map((it, i) => (
                <button
                  key={`${it.kind}-${it.id}`}
                  onClick={() => {
                    if (it.kind === 'folder') navigate(`/folder/${it.id}`);
                    else navigate(`/file/${it.id}`);
                    onClose();
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors ${active === i ? 'bg-primary/15' : 'hover:bg-surface-2'}`}
                >
                  <div className={`flex size-8 shrink-0 items-center justify-center rounded-md ${it.kind === 'folder' ? 'bg-amber-500/20 text-amber-400' : 'bg-primary/20 text-primary'}`}>
                    {it.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm text-text">{it.name}</div>
                    <div className="truncate text-xs text-text-dim">{it.subtitle}</div>
                  </div>
                  {active === i && <kbd className="rounded border border-border bg-surface-3 px-1.5 py-0.5 text-[10px]">↵</kbd>}
                </button>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
