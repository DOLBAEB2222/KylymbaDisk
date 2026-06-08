import { useEffect, useState, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight, Home, Search, Loader2, Sun, Moon, Bell } from 'lucide-react';
import { motion } from 'framer-motion';
import { folders as foldersApi, files as filesApi } from '../../api/client';
import { cn, debounce, getInitials } from '../../lib/utils';
import { useAuth } from '../../stores/auth.store';
import { useUI } from '../../stores/ui.store';
import { useActivity } from '../../stores/activity.store';
import { Button } from '../ui/Button';
import { Tooltip } from '../ui/Tooltip';
import { Badge } from '../ui/Badge';
import { GlobalSearch } from './GlobalSearch';
import { Notifications } from './Notifications';

interface Crumb {
  id: string;
  name: string;
  path: string;
}

export function TopBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const user = useAuth((s) => s.user);
  const unread = useActivity((s) => s.unread);
  const markRead = useActivity((s) => s.markRead);

  useEffect(() => {
    if (location.pathname.startsWith('/folder/')) {
      const folderId = location.pathname.split('/folder/')[1]?.split('/')[0];
      if (folderId) {
        foldersApi.get(folderId)
          .then((f) => {
            const trail: Crumb[] = [{ id: f.id, name: f.name, path: `/folder/${f.id}` }];
            const resolve = async (parentId: string | null) => {
              if (!parentId) return;
              try {
                const p = await foldersApi.get(parentId);
                trail.unshift({ id: p.id, name: p.name, path: `/folder/${p.id}` });
                await resolve(p.parentId);
              } catch { /* ignore */ }
            };
            resolve(f.parentId).then(() => setCrumbs(trail));
          })
          .catch(() => setCrumbs([]));
        return;
      }
    }
    setCrumbs([]);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className="glass relative z-20 flex h-14 shrink-0 items-center gap-3 border-b border-border px-4">
      <Breadcrumbs crumbs={crumbs} />

      <div className="ml-auto flex items-center gap-2">
        <button
          onClick={() => setSearchOpen(true)}
          className="flex h-9 w-64 items-center gap-2 rounded-lg border border-border bg-surface-2/50 px-3 text-sm text-text-dim transition-colors hover:border-border-light hover:bg-surface-2"
        >
          <Search className="size-4" />
          <span className="flex-1 text-left">Поиск…</span>
          <kbd className="rounded border border-border bg-surface-3 px-1.5 py-0.5 font-mono text-[10px] text-text-dim">⌘K</kbd>
        </button>

        {user?.role === 'admin' && <HealthPill />}

        <Notifications unread={unread} onOpen={() => markRead()} />

        <div className="flex size-9 items-center justify-center rounded-full bg-gradient-to-br from-primary/40 to-accent/40 text-xs font-bold text-text">
          {getInitials(user?.displayName ?? user?.username ?? '?')}
        </div>
      </div>

      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} navigate={navigate} />
    </header>
  );
}

function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav className="flex min-w-0 flex-1 items-center gap-1 text-sm">
      <Link
        to="/"
        className="flex size-7 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
      >
        <Home className="size-4" />
      </Link>
      {crumbs.map((c, i) => (
        <motion.div
          key={c.id}
          initial={{ opacity: 0, x: -4 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: i * 0.05 }}
          className="flex items-center gap-1"
        >
          <ChevronRight className="size-3.5 text-text-dim" />
          <Link
            to={c.path}
            className={cn(
              'rounded-md px-1.5 py-0.5 text-text-muted transition-colors hover:bg-surface-2 hover:text-text',
              i === crumbs.length - 1 && 'font-semibold text-text',
            )}
          >
            {c.name}
          </Link>
        </motion.div>
      ))}
    </nav>
  );
}

function HealthPill() {
  const [health, setHealth] = useState<{ ok: boolean; siteName: string } | null>(null);
  const refresh = useCallback(async () => {
    try {
      const r = await fetch('/api/health', { credentials: 'include' });
      const d = await r.json();
      setHealth(d);
    } catch {
      setHealth({ ok: false, siteName: 'offline' });
    }
  }, []);
  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 30000);
    return () => clearInterval(id);
  }, [refresh]);
  if (!health) return <Loader2 className="size-4 animate-spin text-text-dim" />;
  return (
    <Tooltip content={health.ok ? 'API в порядке' : 'API недоступно'}>
      <Badge variant={health.ok ? 'success' : 'warning'} className="h-7 px-2.5">
        <span className={cn('size-1.5 rounded-full', health.ok ? 'bg-emerald-400' : 'bg-red-400', 'animate-pulse')} />
        {health.siteName}
      </Badge>
    </Tooltip>
  );
}
