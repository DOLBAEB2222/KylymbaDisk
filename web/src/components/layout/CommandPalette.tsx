import { useEffect, useState, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, ArrowRight, Home, Star, Clock, Trash2, BarChart3, Activity, Settings, Shield, LogOut, Upload, FolderPlus, FilePlus, Download } from 'lucide-react';
import { useUI } from '../../stores/ui.store';
import { useAuth } from '../../stores/auth.store';
import { useUpload } from '../../stores/upload.store';
import { useSelection } from '../../stores/selection.store';
import { auth as authApi, files as filesApi, folders as foldersApi } from '../../api/client';
import { toast } from '../../stores/toast.store';

interface Command {
  id: string;
  group: string;
  label: string;
  icon: any;
  shortcut?: string;
  run: () => void | Promise<void>;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const toggleNsfw = useUI((s) => s.toggleNsfw);
  const showNsfw = useUI((s) => s.showNsfw);
  const setView = useUI((s) => s.setView);
  const addUpload = useUpload((s) => s.add);
  const clearSelection = useSelection((s) => s.clear);

  useEffect(() => {
    if (open) setTimeout(() => document.getElementById('cmd-input')?.focus(), 50);
    else setQ('');
  }, [open]);

  const onUpload = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.onchange = () => {
      if (input.files && input.files.length > 0) {
        addUpload(Array.from(input.files));
        toast.success(`Добавлено файлов: ${input.files.length}`);
      }
    };
    input.click();
  }, [addUpload]);

  const onNewFolder = useCallback(async () => {
    const name = prompt('Имя папки');
    if (!name) return;
    try {
      await foldersApi.create({ name });
      toast.success('Папка создана');
    } catch {
      toast.error('Не удалось создать папку');
    }
  }, []);

  const onDownloadAll = useCallback(async () => {
    try {
      const r = await filesApi.list({ pageSize: 100 });
      r.items.forEach((f) => {
        const a = document.createElement('a');
        a.href = filesApi.downloadUrl(f.id);
        a.download = f.name;
        a.click();
      });
    } catch { /* ignore */ }
  }, []);

  const commands: Command[] = useMemo(() => [
    { id: 'home', group: 'Навигация', label: 'Главная', icon: Home, run: () => navigate('/') },
    { id: 'recent', group: 'Навигация', label: 'Недавние', icon: Clock, run: () => navigate('/recent') },
    { id: 'starred', group: 'Навигация', label: 'Избранное', icon: Star, run: () => navigate('/starred') },
    { id: 'trash', group: 'Навигация', label: 'Корзина', icon: Trash2, run: () => navigate('/trash') },
    { id: 'activity', group: 'Навигация', label: 'Активность', icon: Activity, run: () => navigate('/activity') },
    { id: 'stats', group: 'Навигация', label: 'Статистика', icon: BarChart3, run: () => navigate('/stats') },
    { id: 'admin', group: 'Навигация', label: 'Админ-панель', icon: Shield, run: () => navigate('/admin') },
    { id: 'settings', group: 'Навигация', label: 'Настройки', icon: Settings, run: () => navigate('/settings') },
    { id: 'upload', group: 'Действия', label: 'Загрузить файлы', icon: Upload, run: onUpload, shortcut: 'U' },
    { id: 'new-folder', group: 'Действия', label: 'Новая папка', icon: FolderPlus, run: onNewFolder, shortcut: '⇧N' },
    { id: 'download-all', group: 'Действия', label: 'Скачать всё (топ-100)', icon: Download, run: onDownloadAll },
    { id: 'view-list', group: 'Вид', label: 'Вид: список', icon: BarChart3, run: () => setView('list') },
    { id: 'view-grid', group: 'Вид', label: 'Вид: сетка', icon: BarChart3, run: () => setView('grid') },
    { id: 'toggle-nsfw', group: 'Вид', label: showNsfw ? 'Скрыть NSFW' : 'Показать NSFW', icon: Shield, run: toggleNsfw },
    { id: 'clear-selection', group: 'Действия', label: 'Снять выбор', icon: Shield, run: clearSelection },
    { id: 'logout', group: 'Аккаунт', label: 'Выйти', icon: LogOut, run: async () => {
      await authApi.logout();
      setUser(null);
      navigate('/login');
    } },
  ], [navigate, showNsfw, toggleNsfw, setView, onUpload, onNewFolder, onDownloadAll, clearSelection, setUser]);

  const filtered = useMemo(() => {
    if (!q) return commands;
    const s = q.toLowerCase();
    return commands.filter((c) => c.label.toLowerCase().includes(s) || c.group.toLowerCase().includes(s));
  }, [q, commands]);

  const grouped = useMemo(() => {
    const map = new Map<string, Command[]>();
    filtered.forEach((c) => {
      if (!map.has(c.group)) map.set(c.group, []);
      map.get(c.group)!.push(c);
    });
    return Array.from(map.entries());
  }, [filtered]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive((a) => Math.min(filtered.length - 1, a + 1));
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((a) => Math.max(0, a - 1));
      }
      if (e.key === 'Enter' && filtered[active]) {
        e.preventDefault();
        filtered[active].run();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, filtered, active, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[15vh]">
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
            className="glass-strong relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-border shadow-glass"
          >
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <Search className="size-5 text-text-dim" />
              <input
                id="cmd-input"
                value={q}
                onChange={(e) => { setQ(e.target.value); setActive(0); }}
                placeholder="Введите команду…"
                className="flex-1 bg-transparent text-base text-text outline-none placeholder:text-text-dim"
              />
            </div>
            <div className="max-h-[55vh] overflow-y-auto p-2">
              {grouped.length === 0 && (
                <div className="py-12 text-center text-sm text-text-dim">Ничего не найдено</div>
              )}
              {grouped.map(([group, items]) => (
                <div key={group} className="mb-1">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-text-dim">{group}</div>
                  {items.map((c) => {
                    const idx = filtered.indexOf(c);
                    const Icon = c.icon;
                    return (
                      <button
                        key={c.id}
                        onClick={() => { c.run(); onClose(); }}
                        onMouseEnter={() => setActive(idx)}
                        className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${active === idx ? 'bg-primary/15 text-text' : 'text-text-muted hover:bg-surface-2 hover:text-text'}`}
                      >
                        <Icon className="size-4 shrink-0" />
                        <span className="flex-1">{c.label}</span>
                        {c.shortcut && <kbd className="rounded border border-border bg-surface-3 px-1.5 py-0.5 text-[10px]">{c.shortcut}</kbd>}
                        {active === idx && <ArrowRight className="size-3.5" />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="border-t border-border bg-surface/50 px-3 py-1.5 text-[10px] text-text-dim">
              ↑↓ навигация · Enter выполнить · Esc закрыть · <kbd className="rounded border border-border bg-surface-3 px-1">⌘⇧P</kbd>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
