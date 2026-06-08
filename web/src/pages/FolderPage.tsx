import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, FolderPlus, Upload, LayoutGrid, List as ListIcon, ChevronRight, Loader2 } from 'lucide-react';
import { folders as foldersApi, files as filesApi, type ApiError } from '../api/client';
import { Button } from '../components/ui/Button';
import { Segmented } from '../components/ui/Segmented';
import { Modal } from '../components/ui/Modal';
import { Input } from '../components/ui/Input';
import { FileRow, FileGrid, FoldersRow } from '../components/files/FileList';
import { useUI } from '../stores/ui.store';
import { useUpload } from '../stores/upload.store';
import { useSelection } from '../stores/selection.store';
import { toast } from '../stores/toast.store';
import { CenterLoader } from '../components/ui/Spinner';
import { Folder } from '@kylymba/shared';

export function FolderPage() {
  const { id = null } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const view = useUI((s) => s.view);
  const setView = useUI((s) => s.setView);
  const addUpload = useUpload((s) => s.add);
  const clearSel = useSelection((s) => s.clear);
  const qc = useQueryClient();
  const [newFolder, setNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  useEffect(() => { clearSel(); }, [id]);

  const folder = useQuery({
    queryKey: ['folder', id],
    queryFn: () => id ? foldersApi.get(id) : Promise.resolve(null),
    enabled: !!id,
  });

  const subfolders = useQuery({
    queryKey: ['folders', id],
    queryFn: () => foldersApi.list(id ?? null),
  });

  const list = useQuery({
    queryKey: ['files', id],
    queryFn: () => filesApi.list({ folderId: id }),
  });

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    try {
      await foldersApi.create({ name: newFolderName, parentId: id });
      setNewFolder(false);
      setNewFolderName('');
      qc.invalidateQueries({ queryKey: ['files', id] });
      qc.invalidateQueries({ queryKey: ['folders'] });
      toast.success('Папка создана');
    } catch (e) {
      toast.error('Ошибка создания папки');
    }
  };

  const onUpload = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.onchange = () => {
      if (input.files && input.files.length > 0) addUpload(Array.from(input.files));
    };
    input.click();
  }, [addUpload, id]);

  const data = list.data;
  const isLoading = list.isLoading;

  return (
    <div className="flex h-full flex-col">
      <div className="glass sticky top-0 z-10 flex items-center gap-3 border-b border-border px-6 py-3">
        <div>
          <div className="text-lg font-semibold text-text">
            {folder.data?.name ?? 'Мой диск'}
          </div>
          {data && (
            <div className="text-xs text-text-dim">
              {data.total} {data.total === 1 ? 'элемент' : 'элементов'}
            </div>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: 'list', label: 'Список', icon: <ListIcon className="size-3.5" /> },
              { value: 'grid', label: 'Сетка', icon: <LayoutGrid className="size-3.5" /> },
            ]}
            size="sm"
          />
          <Button variant="ghost" size="sm" onClick={() => setNewFolder(true)} leftIcon={<FolderPlus className="size-4" />}>
            Папка
          </Button>
          <Button variant="primary" size="sm" onClick={onUpload} leftIcon={<Upload className="size-4" />} glow>
            Загрузить
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-auto px-6 py-4">
        {isLoading ? (
          <CenterLoader />
        ) : data && data.items.length === 0 && (!subfolders.data || subfolders.data.length === 0) ? (
          <EmptyFolder onUpload={onUpload} onNewFolder={() => setNewFolder(true)} />
        ) : (
          <CombinedView
            files={data?.items ?? []}
            folders={subfolders.data ?? []}
            view={view}
          />
        )}
      </div>

      <Modal
        open={newFolder}
        onClose={() => setNewFolder(false)}
        title="Новая папка"
        footer={
          <>
            <Button variant="ghost" onClick={() => setNewFolder(false)}>Отмена</Button>
            <Button variant="primary" onClick={handleCreateFolder} disabled={!newFolderName.trim()}>Создать</Button>
          </>
        }
      >
        <Input
          label="Имя"
          autoFocus
          value={newFolderName}
          onChange={(e) => setNewFolderName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleCreateFolder()}
          placeholder="Моя папка"
        />
      </Modal>
    </div>
  );
}

function ListView({ data }: { data: any[] }) {
  return (
    <div className="rounded-xl border border-border bg-surface/50">
      <div className="grid grid-cols-[1fr_120px_140px_120px] gap-2 border-b border-border bg-surface-2/40 px-4 py-2 text-[10px] font-semibold uppercase tracking-wider text-text-dim">
        <div>Имя</div>
        <div>Размер</div>
        <div>Тип</div>
        <div>Изменён</div>
      </div>
      <div>
        {data.map((item, i) => (
          <FileRow key={item.id} item={item} index={i} />
        ))}
      </div>
    </div>
  );
}

function GridView({ data }: { data: any[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
      {data.map((item, i) => (
        <FileGrid key={item.id} item={item} index={i} />
      ))}
    </div>
  );
}

function CombinedView({ files, folders, view }: { files: any[]; folders: any[]; view: 'list' | 'grid' }) {
  const combined = [
    ...folders.map((f) => ({ ...f, _isFolder: true, size: 0, kind: 'folder' })),
    ...files,
  ];
  if (combined.length === 0) return null;
  if (view === 'list') return <ListView data={combined} />;
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
      {combined.map((item, i) => <FileGrid key={item.id} item={item} index={i} />)}
    </div>
  );
}

function EmptyFolder({ onUpload, onNewFolder }: { onUpload: () => void; onNewFolder: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 py-12">
      <motion.div
        animate={{ y: [0, -8, 0] }}
        transition={{ duration: 3, repeat: Infinity }}
        className="flex size-20 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/20 to-accent/20"
      >
        <Upload className="size-10 text-primary" />
      </motion.div>
      <div className="text-center">
        <div className="text-base font-semibold text-text">Здесь пусто</div>
        <div className="mt-1 text-sm text-text-dim">Перетащите файлы сюда или нажмите «Загрузить»</div>
      </div>
      <div className="flex gap-2">
        <Button variant="primary" onClick={onUpload} leftIcon={<Upload className="size-4" />}>Загрузить</Button>
        <Button variant="secondary" onClick={onNewFolder} leftIcon={<FolderPlus className="size-4" />}>Папка</Button>
      </div>
    </div>
  );
}
