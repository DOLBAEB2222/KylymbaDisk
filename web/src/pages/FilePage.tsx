import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { ArrowLeft, Download, Share2, Star, Trash2, History, Copy, Calendar, FileType2, HardDrive, Hash, Activity as ActivityIcon, Eye as EyeIcon } from 'lucide-react';
import { files as filesApi } from '../api/client';
import { useSelection } from '../stores/selection.store';
import { useUI } from '../stores/ui.store';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Tooltip } from '../components/ui/Tooltip';
import { Toggle, CopyButton } from '../components/ui/Toggle';
import { PreviewPane } from '../components/preview/PreviewPane';
import { cn, formatBytes, formatDate, formatRelative } from '../lib/utils';
import { toast } from '../stores/toast.store';
import { Spinner, CenterLoader } from '../components/ui/Spinner';

export function FilePage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const showNsfw = useUI((s) => s.showNsfw);
  const toggleNsfw = useUI((s) => s.toggleNsfw);

  const { data: file, isLoading } = useQuery({
    queryKey: ['file', id],
    queryFn: () => filesApi.get(id),
    enabled: !!id,
  });

  if (isLoading) return <CenterLoader />;
  if (!file) return <div className="p-8 text-center text-text-dim">Файл не найден</div>;

  const isNsfw = (file.nsfwScore ?? 0) >= 0.7;

  return (
    <div className="flex h-full flex-col">
      <div className="glass sticky top-0 z-10 flex items-center gap-3 border-b border-border px-6 py-3">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
          <ArrowLeft className="size-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-lg font-semibold text-text">{file.name}</h1>
            {file.isStarred && <Star className="size-4 fill-amber-400 text-amber-400" />}
            {isNsfw && <Badge variant="nsfw">NSFW</Badge>}
          </div>
          <div className="flex items-center gap-3 text-xs text-text-dim">
            <span>{formatBytes(file.size)}</span>
            <span>·</span>
            <span>{file.mimeType}</span>
            <span>·</span>
            <span>{formatDate(file.createdAt)}</span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {isNsfw && (
            <Tooltip content={showNsfw ? 'Скрыть NSFW' : 'Показать NSFW'}>
              <Button variant="ghost" size="icon" onClick={toggleNsfw}>
                <EyeIcon className="size-4" />
              </Button>
            </Tooltip>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={async () => {
              try { await filesApi.star(file.id); qc.invalidateQueries({ queryKey: ['file', id] }); }
              catch { /* ignore */ }
            }}
          >
            <Star className={cn('size-4', file.isStarred && 'fill-amber-400 text-amber-400')} />
          </Button>
          <Button variant="ghost" size="icon" onClick={() => navigate(`/share/${file.id}`)}>
            <Share2 className="size-4" />
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              const a = document.createElement('a');
              a.href = filesApi.downloadUrl(file.id);
              a.download = file.name;
              a.click();
            }}
            leftIcon={<Download className="size-4" />}
          >
            Скачать
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[1fr_320px] gap-0">
        <div className="min-h-0 overflow-hidden bg-gradient-to-br from-surface to-bg">
          <PreviewPane file={file} />
        </div>
        <aside className="min-h-0 overflow-y-auto border-l border-border bg-surface/50 p-4">
          <FileSidebar file={file} />
        </aside>
      </div>
    </div>
  );
}

function FileSidebar({ file }: { file: any }) {
  return (
    <div className="space-y-4 text-sm">
      <Section title="Информация">
        <Row icon={<FileType2 className="size-3.5" />} label="Имя" value={file.name} copyable />
        <Row icon={<HardDrive className="size-3.5" />} label="Размер" value={formatBytes(file.size)} />
        <Row icon={<Hash className="size-3.5" />} label="SHA-256" value={(file.hash ?? '').slice(0, 16) + '…'} mono copyable />
        <Row icon={<Calendar className="size-3.5" />} label="Создан" value={formatDate(file.createdAt)} />
        <Row icon={<Calendar className="size-3.5" />} label="Изменён" value={formatDate(file.updatedAt)} />
        {file.mimeType && <Row icon={<FileType2 className="size-3.5" />} label="MIME" value={file.mimeType} copyable />}
      </Section>

      {file.metadata && Object.keys(file.metadata).length > 0 && (
        <Section title="Метаданные">
          {Object.entries(file.metadata).map(([k, v]) => (
            <Row key={k} label={k} value={String(v)} />
          ))}
        </Section>
      )}

      <Section title="Статистика">
        <Row icon={<ActivityIcon className="size-3.5" />} label="Скачано" value={`${file.downloadCount ?? 0} раз`} />
        <Row icon={<EyeIcon className="size-3.5" />} label="Просмотрено" value={`${file.viewCount ?? 0} раз`} />
      </Section>

      {file.exif && Object.keys(file.exif).length > 0 && (
        <Section title="EXIF">
          {Object.entries(file.exif).map(([k, v]) => (
            <Row key={k} label={k} value={String(v)} />
          ))}
        </Section>
      )}

      {file.nsfwScore != null && (
        <Section title="NSFW">
          <div className="rounded-md bg-surface-2 p-2.5">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span>Score</span>
              <span className={file.nsfwScore >= 0.7 ? 'text-red-400' : file.nsfwScore >= 0.4 ? 'text-amber-400' : 'text-emerald-400'}>
                {(file.nsfwScore * 100).toFixed(0)}%
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
              <div
                className={cn(
                  'h-full',
                  file.nsfwScore >= 0.7 ? 'bg-red-500' : file.nsfwScore >= 0.4 ? 'bg-amber-500' : 'bg-emerald-500',
                )}
                style={{ width: `${file.nsfwScore * 100}%` }}
              />
            </div>
          </div>
        </Section>
      )}

      <Section title="Описание">
        {file.description ? (
          <p className="text-text-muted">{file.description}</p>
        ) : (
          <p className="text-text-dim">—</p>
        )}
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-text-dim">{title}</div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function Row({ icon, label, value, copyable, mono }: { icon?: React.ReactNode; label: string; value: string; copyable?: boolean; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-1.5 text-text-dim">
        {icon}
        <span>{label}</span>
      </div>
      <div className="flex items-center gap-1">
        <span className={cn('truncate text-right text-text', mono && 'font-mono')}>{value}</span>
        {copyable && <CopyButton value={value} />}
      </div>
    </div>
  );
}
