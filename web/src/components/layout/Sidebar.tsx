import { NavLink, useNavigate } from 'react-router-dom';
import {
  Home,
  Star,
  Trash2,
  Clock,
  Activity,
  BarChart3,
  Settings,
  Shield,
  FolderOpen,
  LogOut,
  ChevronsLeft,
  ChevronsRight,
  Sparkles,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../../lib/utils';
import { useUI } from '../../stores/ui.store';
import { useAuth } from '../../stores/auth.store';
import { auth as authApi } from '../../api/client';
import { toast } from '../../stores/toast.store';
import { Tooltip } from '../ui/Tooltip';
import { Tree } from '../folders/Tree';

interface NavItem {
  to: string;
  icon: typeof Home;
  label: string;
  end?: boolean;
}

const PRIMARY: NavItem[] = [
  { to: '/', icon: Home, label: 'Главная', end: true },
  { to: '/recent', icon: Clock, label: 'Недавние' },
  { to: '/starred', icon: Star, label: 'Избранное' },
  { to: '/trash', icon: Trash2, label: 'Корзина' },
  { to: '/activity', icon: Activity, label: 'Активность' },
  { to: '/stats', icon: BarChart3, label: 'Статистика' },
];

export function Sidebar() {
  const collapsed = useUI((s) => s.sidebarCollapsed);
  const toggle = useUI((s) => s.toggleSidebar);
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await authApi.logout();
      setUser(null);
      navigate('/login');
    } catch (e) {
      toast.error('Не удалось выйти');
    }
  };

  return (
    <motion.aside
      initial={false}
      animate={{ width: collapsed ? 64 : 264 }}
      transition={{ type: 'spring', stiffness: 260, damping: 28 }}
      className="glass relative z-10 flex h-full shrink-0 flex-col border-r border-border"
    >
      <div className="flex h-14 items-center gap-2 border-b border-border px-4">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent shadow-glow">
          <Sparkles className="size-4 text-white" />
        </div>
        <AnimatePresence>
          {!collapsed && (
            <motion.div
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -8 }}
              className="flex-1 truncate text-base font-bold gradient-text"
            >
              Кылымба
            </motion.div>
          )}
        </AnimatePresence>
        <button
          onClick={toggle}
          className="ml-auto flex size-7 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface-3 hover:text-text"
          title={collapsed ? 'Развернуть' : 'Свернуть'}
        >
          {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
        </button>
      </div>

      <nav className="flex flex-col gap-0.5 p-2">
        {PRIMARY.map((item) => (
          <NavItemLink key={item.to} item={item} collapsed={collapsed} />
        ))}
      </nav>

      <AnimatePresence>
        {!collapsed && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="min-h-0 flex-1 overflow-hidden"
          >
            <div className="border-t border-border p-2">
              <div className="mb-1 flex items-center gap-1.5 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-text-dim">
                <FolderOpen className="size-3" />
                Папки
              </div>
              <Tree />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="border-t border-border p-2">
        {user?.role === 'admin' && (
          <NavItemLink item={{ to: '/admin', icon: Shield, label: 'Админ' }} collapsed={collapsed} />
        )}
        <NavItemLink item={{ to: '/settings', icon: Settings, label: 'Настройки' }} collapsed={collapsed} />
        {!collapsed && user && (
          <div className="mt-2 flex items-center gap-2 rounded-lg bg-surface-2/50 p-2">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/40 to-accent/40 text-xs font-bold text-text">
              {user.displayName?.slice(0, 1).toUpperCase() ?? '?'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-text">{user.displayName}</div>
              <div className="truncate text-[10px] text-text-dim">@{user.username}</div>
            </div>
            <Tooltip content="Выйти">
              <button
                onClick={handleLogout}
                className="flex size-7 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface-3 hover:text-red-400"
              >
                <LogOut className="size-3.5" />
              </button>
            </Tooltip>
          </div>
        )}
      </div>
    </motion.aside>
  );
}

function NavItemLink({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const Icon = item.icon;
  const link = (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        cn(
          'group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-all',
          isActive
            ? 'bg-primary/15 text-text shadow-glow-soft'
            : 'text-text-muted hover:bg-surface-2 hover:text-text',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span
              layoutId="sidebar-active"
              className="absolute inset-y-1 left-0 w-0.5 rounded-r bg-gradient-to-b from-primary to-accent"
            />
          )}
          <Icon className={cn('size-4 shrink-0', isActive && 'text-primary')} />
          <AnimatePresence>
            {!collapsed && (
              <motion.span
                initial={{ opacity: 0, x: -4 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -4 }}
                className="flex-1 truncate"
              >
                {item.label}
              </motion.span>
            )}
          </AnimatePresence>
        </>
      )}
    </NavLink>
  );
  if (collapsed) {
    return <Tooltip content={item.label} side="right">{link}</Tooltip>;
  }
  return link;
}
