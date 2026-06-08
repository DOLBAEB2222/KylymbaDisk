import { useEffect, useState, useCallback } from 'react';
import { ChevronRight, Home, Upload, FolderPlus, Loader2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { folders as foldersApi } from '../../api/client';
import { Button } from '../ui/Button';
import { Dropdown, MenuItem, MenuSeparator } from '../ui/Dropdown';
import { cn } from '../../lib/utils';
import { toast } from '../../stores/toast.store';
import { useUpload } from '../../stores/upload.store';
import { useQueryClient } from '@tanstack/react-query';

interface TreeNode {
  id: string;
  name: string;
  parentId: string | null;
  path: string;
  color: string;
  icon: string;
  children: TreeNode[];
}

interface TreeState {
  loading: boolean;
  nodes: TreeNode[];
}

const ICONS = ['📁', '📂', '🗂️', '📦', '⭐', '🔥', '🌟', '💎', '🎵', '🎬', '📷', '🎨', '🎮', '📚', '🔒', '🚀'];
const COLORS = ['#a855f7', '#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#ec4899', '#06b6d4', '#8b5cf6', '#10b981', '#f97316'];

function buildTree(items: { id: string; name: string; parentId: string | null; path: string; color: string; icon: string }[]): TreeNode[] {
  const map = new Map<string, TreeNode>();
  const roots: TreeNode[] = [];
  for (const i of items) {
    map.set(i.id, { ...i, children: [] });
  }
  for (const n of map.values()) {
    if (n.parentId && map.has(n.parentId)) {
      map.get(n.parentId)!.children.push(n);
    } else {
      roots.push(n);
    }
  }
  const sortByName = (a: TreeNode, b: TreeNode) => a.name.localeCompare(b.name, 'ru');
  roots.sort(sortByName);
  for (const n of map.values()) n.children.sort(sortByName);
  return roots;
}

export function Tree() {
  const [state, setState] = useState<TreeState>({ loading: true, nodes: [] });
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const navigate = useNavigate();
  const addUpload = useUpload((s) => s.add);
  const qc = useQueryClient();

  const refresh = useCallback(async () => {
    try {
      const data = await foldersApi.tree();
      setState({ loading: false, nodes: buildTree(data) });
    } catch (e) {
      setState((s) => ({ ...s, loading: false }));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const toggle = (id: string) => {
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const onUpload = async (parentId: string | null) => {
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
  };

  const onNewFolder = async (parentId: string | null) => {
    const name = prompt('Имя папки');
    if (!name) return;
    try {
      await foldersApi.create({ name, parentId });
      await refresh();
      qc.invalidateQueries({ queryKey: ['folders'] });
      toast.success('Папка создана');
    } catch (e) {
      toast.error('Не удалось создать папку');
    }
  };

  if (state.loading) {
    return (
      <div className="flex items-center justify-center py-4 text-text-dim">
        <Loader2 className="size-3.5 animate-spin" />
      </div>
    );
  }

  if (state.nodes.length === 0) {
    return (
      <div className="px-2 py-3 text-center text-[10px] text-text-dim">
        Нет папок.{' '}
        <button onClick={() => onNewFolder(null)} className="text-primary hover:underline">
          Создать
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-0.5">
      {state.nodes.map((n) => (
        <TreeBranch
          key={n.id}
          node={n}
          depth={0}
          expanded={expanded}
          toggle={toggle}
          onUpload={onUpload}
          onNewFolder={onNewFolder}
          onOpen={(id) => navigate(`/folder/${id}`)}
        />
      ))}
    </div>
  );
}

function TreeBranch({
  node,
  depth,
  expanded,
  toggle,
  onUpload,
  onNewFolder,
  onOpen,
}: {
  node: TreeNode;
  depth: number;
  expanded: Set<string>;
  toggle: (id: string) => void;
  onUpload: (id: string | null) => void;
  onNewFolder: (id: string | null) => void;
  onOpen: (id: string) => void;
}) {
  const hasChildren = node.children.length > 0;
  const isOpen = expanded.has(node.id);

  return (
    <div>
      <div
        className="group flex items-center gap-1 rounded-md py-1 pr-1.5 text-xs transition-colors hover:bg-surface-2"
        style={{ paddingLeft: 4 + depth * 12 }}
      >
        <button
          onClick={() => toggle(node.id)}
          className={cn(
            'flex size-4 shrink-0 items-center justify-center text-text-dim transition-transform',
            hasChildren ? 'opacity-100' : 'opacity-0 pointer-events-none',
            isOpen && 'rotate-90',
          )}
        >
          <ChevronRight className="size-3" />
        </button>
        <button
          onClick={() => onOpen(node.id)}
          onDoubleClick={() => toggle(node.id)}
          className="flex flex-1 items-center gap-1.5 truncate text-left"
        >
          <span className="shrink-0 text-sm" style={{ color: node.color }}>{node.icon || '📁'}</span>
          <span className="truncate text-text-muted group-hover:text-text">{node.name}</span>
        </button>
        <Dropdown
          align="right"
          trigger={
            <button className="flex size-5 shrink-0 items-center justify-center rounded text-text-dim opacity-0 transition-all hover:bg-surface-3 hover:text-text group-hover:opacity-100">
              <span className="text-base leading-none">⋯</span>
            </button>
          }
        >
          {(close) => (
            <>
              <MenuItem icon={<Upload className="size-3.5" />} onClick={() => { close(); onUpload(node.id); }}>
                Загрузить сюда
              </MenuItem>
              <MenuItem icon={<FolderPlus className="size-3.5" />} onClick={() => { close(); onNewFolder(node.id); }}>
                Новая папка
              </MenuItem>
            </>
          )}
        </Dropdown>
      </div>
      <AnimatePresence>
        {isOpen && hasChildren && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            {node.children.map((c) => (
              <TreeBranch
                key={c.id}
                node={c}
                depth={depth + 1}
                expanded={expanded}
                toggle={toggle}
                onUpload={onUpload}
                onNewFolder={onNewFolder}
                onOpen={onOpen}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
