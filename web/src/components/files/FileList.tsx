import { memo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Folder,
  File,
  Image as ImageIcon,
  Film,
  Music,
  FileText,
  Code,
  Archive,
  FileType,
  Eye,
  Download,
  Share2,
  Star,
  Pencil,
  Trash2,
  Info,
  MoreVertical,
  RotateCcw,
  Link2,
  EyeOff,
  History,
  Hash,
} from 'lucide-react';
import type { Folder as FolderT } from '@kylymba/shared';
import { files as filesApi } from '../../api/client';
import { useSelection } from '../../stores/selection.store';
import { useUI } from '../../stores/ui.store';
import { useQueryClient } from '@tanstack/react-query';
import { Dropdown, MenuItem, MenuSeparator } from '../ui/Dropdown';
import { Badge } from '../ui/Badge';
import { cn, formatBytes, formatRelative } from '../../lib/utils';
import { toast } from '../../stores/toast.store';

const KIND_ICON: Record<string, { icon: any; color: string; label: string }> = {
  image: { icon: ImageIcon, color: 'text-cyan-400', label: 'Изображение' },
  video: { icon: Film, color: 'text-rose-400', label: 'Видео' },
  audio: { icon: Music, color: 'text-emerald-400', label: 'Аудио' },
  document: { icon: FileText, color: 'text-blue-400', label: 'Документ' },
  code: { icon: Code, color: 'text-amber-400', label: 'Код' },
  archive: { icon: Archive, color: 'text-orange-400', label: 'Архив' },
  font: { icon: FileType, color: 'text-pink-400', label: 'Шрифт' },
  text: { icon: FileText, color: 'text-slate-400', label: 'Текст' },
  ebook: { icon: BookIcon, color: 'text-indigo-400', label: 'Книга' },
  other: { icon: File, color: 'text-text-muted', label: 'Файл' },
};

function BookIcon({ className }: { className?: string }) {
  return <FileText className={className} />;
}

export function FileKindIcon({ kind, className, mime }: { kind: string; mime?: string; className?: string }) {
  const config = KIND_ICON[kind] ?? KIND_ICON.other;
  const Icon = config.icon;
  return <Icon className={cn(config.color, className)} />;
}

export function FileKindLabel(kind: string) {
  return KIND_ICON[kind]?.label ?? 'Файл';
}

interface RowProps {
  item: any;
  index: number;
}

export const FileRow = memo(function FileRow({ item, index }: RowProps) {
  const navigate = useNavigate();
  const selected = useSelection((s) => s.selectedIds.has(item.id));
  const toggle = useSelection((s) => s.toggle);
  const selectOnly = useSelection((s) => s.selectOnly);
  const qc = useQueryClient();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(item.name);

  const onClick = (e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      toggle(item.id);
    } else {
      selectOnly(item.id);
    }
  };

  const onDoubleClick = () => {
    if (item.kind === 'folder' || item._isFolder) {
      navigate(`/folder/${item.id}`);
    } else {
      navigate(`/file/${item.id}`);
    }
  };

  const handleRename = async () => {
    if (name.trim() === '' || name === item.name) {
      setRenaming(false);
      setName(item.name);
      return;
    }
    try {
      await (item._isFolder ? import('../../api/client').then(m => m.folders.rename(item.id, name)) : filesApi.rename(item.id, name));
      qc.invalidateQueries({ queryKey: ['files'] });
      qc.invalidateQueries({ queryKey: ['folders'] });
      setRenaming(false);
    } catch (e) {
      toast.error('Ошибка переименования');
      setName(item.name);
    }
  };

  const isFolder = item._isFolder || item.kind === 'folder';

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.01 }}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      className={cn(
        'group relative grid grid-cols-[1fr_120px_140px_120px_40px] items-center gap-2 border-b border-border/40 px-4 py-2 text-sm transition-colors last:border-0',
        selected ? 'bg-primary/10' : 'hover:bg-surface-2/40',
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-surface-3/60">
          {isFolder ? <Folder className="size-4 text-amber-400" /> : <FileKindIcon kind={item.kind} className="size-4" />}
        </div>
        {renaming ? (
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={handleRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleRename();
              if (e.key === 'Escape') { setRenaming(false); setName(item.name); }
            }}
            onClick={(e) => e.stopPropagation()}
            className="flex-1 rounded border border-primary/40 bg-surface-3 px-1.5 py-0.5 text-sm outline-none"
          />
        ) : (
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-text">{item.name}</span>
            {item.nsfwScore != null && item.nsfwScore >= 0.7 && <Badge variant="nsfw">NSFW</Badge>}
            {item.isStarred && <Star className="size-3 fill-amber-400 text-amber-400" />}
            {item.isShared && <Link2 className="size-3 text-cyan-400" />}
          </div>
        )}
      </div>
      <div className="text-xs text-text-muted">{formatBytes(item.size ?? 0)}</div>
      <div className="text-xs text-text-muted">{isFolder ? 'Папка' : FileKindLabel(item.kind)}</div>
      <div className="text-xs text-text-muted">{formatRelative(item.updatedAt)}</div>
      <div className="opacity-0 transition-opacity group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
        <FileContextMenu item={item} isFolder={isFolder} onRename={() => setRenaming(true)} />
      </div>
    </motion.div>
  );
});

export const FileGrid = memo(function FileGrid({ item, index }: RowProps) {
  const navigate = useNavigate();
  const selected = useSelection((s) => s.selectedIds.has(item.id));
  const toggle = useSelection((s) => s.toggle);
  const qc = useQueryClient();
  const [thumbErr, setThumbErr] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const showNsfw = useUI((s) => s.showNsfw);
  const isFolder = item._isFolder || item.kind === 'folder';
  const isImage = item.kind === 'image';
  const isNsfw = (item.nsfwScore ?? 0) >= 0.7;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: index * 0.01 }}
      onClick={(e) => toggle(item.id)}
      onDoubleClick={() => {
        if (isFolder) navigate(`/folder/${item.id}`);
        else navigate(`/file/${item.id}`);
      }}
      className={cn(
        'group relative flex aspect-square cursor-pointer flex-col overflow-hidden rounded-xl border bg-surface transition-all',
        selected ? 'border-primary shadow-glow' : 'border-border hover:border-border-light',
      )}
    >
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-gradient-to-br from-surface-2 to-surface-3">
        {isFolder ? (
          <Folder className="size-12 text-amber-400" />
        ) : isImage && !thumbErr ? (
          <>
            {!imgLoaded && <div className="skeleton absolute inset-0" />}
            <img
              src={filesApi.thumbnailUrl(item.id)}
              alt={item.name}
              loading="lazy"
              onLoad={() => setImgLoaded(true)}
              onError={() => setThumbErr(true)}
              className={cn(
                'size-full object-cover transition-all duration-300',
                imgLoaded ? 'opacity-100' : 'opacity-0',
                isNsfw && !showNsfw && 'nsfw-blur',
              )}
            />
            {isNsfw && !showNsfw && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <Badge variant="nsfw" className="px-2 py-1"><EyeOff className="size-3" /> NSFW</Badge>
              </div>
            )}
          </>
        ) : (
          <FileKindIcon kind={item.kind} className="size-12" />
        )}
        {isNsfw && showNsfw && (
          <div className="absolute right-1 top-1">
            <Badge variant="nsfw"><EyeOff className="size-3" /> NSFW</Badge>
          </div>
        )}
        {item.isStarred && (
          <div className="absolute left-1 top-1">
            <Star className="size-3.5 fill-amber-400 text-amber-400" />
          </div>
        )}
        {selected && (
          <div className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-primary text-white">
            <Hash className="size-3" />
          </div>
        )}
      </div>
      <div className="border-t border-border bg-surface-2/50 px-2 py-1.5">
        <div className="truncate text-xs text-text">{item.name}</div>
        <div className="flex items-center justify-between text-[10px] text-text-dim">
          <span>{formatBytes(item.size ?? 0)}</span>
          {!isFolder && <span>{FileKindLabel(item.kind)}</span>}
        </div>
      </div>
      <div className="absolute right-1 bottom-1 opacity-0 transition-opacity group-hover:opacity-100">
        <FileContextMenu item={item} isFolder={isFolder} />
      </div>
    </motion.div>
  );
});

export function FoldersRow({ folder, index }: { folder: FolderT; index: number }) {
  return <FileRow item={{ ...folder, _isFolder: true, size: 0, kind: 'folder' }} index={index} />;
}

function FileContextMenu({ item, isFolder, onRename }: { item: any; isFolder: boolean; onRename?: () => void }) {
  const qc = useQueryClient();
  const showNsfw = useUI((s) => s.showNsfw);
  const toggleNsfw = useUI((s) => s.toggleNsfw);
  const setView = useUI((s) => s.setView);
  const navigate = useNavigate();

  const handleOpen = () => {
    if (isFolder) navigate(`/folder/${item.id}`);
    else navigate(`/file/${item.id}`);
  };
  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = filesApi.downloadUrl(item.id);
    a.download = item.name;
    a.click();
  };
  const handlePreview = () => {
    navigate(`/file/${item.id}`);
  };
  const handleStar = async () => {
    try {
      await filesApi.star(item.id);
      qc.invalidateQueries({ queryKey: ['files'] });
    } catch { /* ignore */ }
  };
  const handleTrash = async () => {
    if (!confirm(`Удалить «${item.name}»?`)) return;
    try {
      await filesApi.trash(item.id);
      qc.invalidateQueries({ queryKey: ['files'] });
      toast.success('Перемещено в корзину');
    } catch (e) {
      toast.error('Ошибка удаления');
    }
  };
  const handleRestore = async () => {
    try {
      await filesApi.restore(item.id);
      qc.invalidateQueries({ queryKey: ['files'] });
      qc.invalidateQueries({ queryKey: ['trash'] });
      toast.success('Восстановлено');
    } catch { /* ignore */ }
  };
  const handlePermanentDelete = async () => {
    if (!confirm(`Удалить «${item.name}» навсегда?`)) return;
    try {
      await filesApi.permanentDelete(item.id);
      qc.invalidateQueries({ queryKey: ['trash'] });
      toast.success('Удалено навсегда');
    } catch (e) {
      toast.error('Ошибка удаления');
    }
  };
  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${location.origin}${filesApi.rawUrl(item.id)}`);
      toast.success('Ссылка скопирована');
    } catch { /* ignore */ }
  };
  const isTrashed = !!item.deletedAt;
  const isNsfw = (item.nsfwScore ?? 0) >= 0.7;

  return (
    <Dropdown
      align="right"
      trigger={
        <button className="flex size-7 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface-3 hover:text-text">
          <MoreVertical className="size-3.5" />
        </button>
      }
    >
      {(close) => (
        <>
          <MenuItem icon={<Eye className="size-3.5" />} onClick={() => { close(); handleOpen(); }}>Открыть</MenuItem>
          {!isFolder && (
            <>
              <MenuItem icon={<Eye className="size-3.5" />} onClick={() => { close(); handlePreview(); }}>Предпросмотр</MenuItem>
              <MenuItem icon={<Download className="size-3.5" />} onClick={() => { close(); handleDownload(); }}>Скачать</MenuItem>
              <MenuItem icon={<Link2 className="size-3.5" />} onClick={() => { close(); handleCopyLink(); }}>Копировать ссылку</MenuItem>
            </>
          )}
          <MenuSeparator />
          <MenuItem icon={<Pencil className="size-3.5" />} onClick={() => { close(); onRename?.(); }}>Переименовать</MenuItem>
          <MenuItem icon={<Share2 className="size-3.5" />} onClick={() => { close(); navigate(`/share/${item.id}`); }}>Поделиться</MenuItem>
          {!isFolder && (
            <MenuItem icon={<Star className="size-3.5" />} onClick={() => { close(); handleStar(); }} shortcut={item.isStarred ? 'S' : undefined}>
              {item.isStarred ? 'Убрать из избранного' : 'В избранное'}
            </MenuItem>
          )}
          {!isFolder && (
            <MenuItem icon={<History className="size-3.5" />} onClick={() => { close(); navigate(`/file/${item.id}#versions`); }}>Версии</MenuItem>
          )}
          <MenuSeparator />
          {isNsfw && (
            <MenuItem
              icon={<EyeOff className="size-3.5" />}
              onClick={() => { close(); toggleNsfw(); }}
            >
              {showNsfw ? 'Скрыть NSFW превью' : 'Показать NSFW превью'}
            </MenuItem>
          )}
          <MenuItem icon={<Info className="size-3.5" />} onClick={() => { close(); navigate(`/file/${item.id}#info`); }}>Детали</MenuItem>
          <MenuSeparator />
          {isTrashed ? (
            <>
              <MenuItem icon={<RotateCcw className="size-3.5" />} onClick={() => { close(); handleRestore(); }}>Восстановить</MenuItem>
              <MenuItem icon={<Trash2 className="size-3.5" />} variant="danger" onClick={() => { close(); handlePermanentDelete(); }}>Удалить навсегда</MenuItem>
            </>
          ) : (
            <MenuItem icon={<Trash2 className="size-3.5" />} variant="danger" onClick={() => { close(); handleTrash(); }}>Удалить</MenuItem>
          )}
        </>
      )}
    </Dropdown>
  );
}
