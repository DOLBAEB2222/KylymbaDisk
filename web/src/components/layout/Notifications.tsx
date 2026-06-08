import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, Upload, Download, Trash2, Edit3, Share2, LogIn, AlertCircle } from 'lucide-react';
import { useActivity } from '../../stores/activity.store';
import { formatRelative, cn } from '../../lib/utils';
import { Dropdown } from '../ui/Dropdown';
import { Badge } from '../ui/Badge';

const ICONS = {
  upload: Upload,
  download: Download,
  delete: Trash2,
  rename: Edit3,
  move: Edit3,
  share: Share2,
  login: LogIn,
  login_failed: AlertCircle,
  default: Bell,
};

interface Props {
  unread: number;
  onOpen: () => void;
}

export function Notifications({ unread, onOpen }: Props) {
  const entries = useActivity((s) => s.entries).slice(0, 10);
  const [hasOpened, setHasOpened] = useState(false);

  return (
    <Dropdown
      align="right"
      trigger={
        <button
          onClick={() => {
            if (!hasOpened) {
              setHasOpened(true);
              onOpen();
            }
          }}
          className="relative flex size-9 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
        >
          <Bell className="size-4" />
          <AnimatePresence>
            {unread > 0 && (
              <motion.span
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0 }}
                className="absolute right-1 top-1 flex size-4 items-center justify-center rounded-full bg-red-500 text-[9px] font-bold text-white shadow-glow-accent"
              >
                {unread > 9 ? '9+' : unread}
              </motion.span>
            )}
          </AnimatePresence>
        </button>
      }
    >
      {() => (
        <div className="w-80 max-h-96 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <div className="text-sm font-semibold">Уведомления</div>
            {unread > 0 && <Badge variant="primary">{unread}</Badge>}
          </div>
          <div className="flex-1 overflow-y-auto">
            {entries.length === 0 ? (
              <div className="px-3 py-8 text-center text-xs text-text-dim">Пока тихо</div>
            ) : (
              entries.map((e) => {
                const Icon = (ICONS as any)[e.action] ?? ICONS.default;
                return (
                  <div key={e.id} className="flex items-start gap-2.5 border-b border-border/40 px-3 py-2 last:border-0 hover:bg-surface-2/50">
                    <div className={cn(
                      'flex size-7 shrink-0 items-center justify-center rounded-md',
                      e.action === 'delete' ? 'bg-red-500/15 text-red-400' : 'bg-primary/15 text-primary',
                    )}>
                      <Icon className="size-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs text-text">
                        <span className="font-medium">{e.username ?? 'Система'}</span>{' '}
                        <span className="text-text-muted">{actionLabel(e.action)}</span>{' '}
                        <span className="font-medium">{e.targetName ?? '—'}</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-text-dim">
                        {formatRelative(e.createdAt)}
                        {e.ip && e.ip !== 'unknown' && <span className="ml-1.5">· {e.ip}</span>}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </Dropdown>
  );
}

function actionLabel(a: string): string {
  return {
    upload: 'загрузил',
    download: 'скачал',
    delete: 'удалил',
    rename: 'переименовал',
    move: 'переместил',
    share: 'поделился',
    login: 'вошёл',
    login_failed: 'не смог войти',
  }[a] ?? a;
}
