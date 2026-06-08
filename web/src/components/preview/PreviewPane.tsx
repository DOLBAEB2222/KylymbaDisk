import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, Eye } from 'lucide-react';
import type { FileEntry } from '@kylymba/shared';
import { ImageViewer } from './ImageViewer';
import { VideoPlayer } from './VideoPlayer';
import { AudioPlayer } from './AudioPlayer';
import { PdfViewer } from './PdfViewer';
import { CodeViewer } from './CodeViewer';
import { MarkdownViewer } from './MarkdownViewer';
import { TextViewer } from './TextViewer';
import { ArchiveViewer } from './ArchiveViewer';
import { GenericViewer } from './GenericViewer';
import { useUI } from '../../stores/ui.store';
import { cn } from '../../lib/utils';

export function PreviewPane({ file }: { file: FileEntry }) {
  const showNsfw = useUI((s) => s.showNsfw);
  const isNsfw = (file.nsfwScore ?? 0) >= 0.7;
  const mime = file.mimeType || '';
  const kind = file.kind;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const [forcePreview, setForcePreview] = useState(false);

  const viewer = pickViewer(kind, mime, ext, file);

  return (
    <div className="flex h-full w-full flex-col">
      {isNsfw && !showNsfw && !forcePreview && (
        <NSFWBlurOverlay onShow={() => setForcePreview(true)} fileName={file.name} />
      )}
      <div className={cn('min-h-0 flex-1', isNsfw && !showNsfw && !forcePreview && 'hidden')}>
        <AnimatePresence mode="wait">
          <motion.div
            key={viewer.id}
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className="h-full"
          >
            {viewer.component(file)}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

function NSFWBlurOverlay({ onShow, fileName }: { onShow: () => void; fileName: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center p-6">
      <div className="text-center">
        <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl bg-red-500/20 shadow-glow-accent">
          <AlertTriangle className="size-8 text-red-400" />
        </div>
        <div className="text-lg font-semibold text-text">NSFW-контент</div>
        <div className="mt-1 text-sm text-text-dim">Содержимое скрыто во избежание непреднамеренного просмотра</div>
        <button
          onClick={onShow}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-xs text-text-muted transition-colors hover:border-red-500/50 hover:text-text"
        >
          <Eye className="size-3.5" />
          Показать «{fileName}»
        </button>
      </div>
    </div>
  );
}

interface ViewerDescriptor {
  id: string;
  component: (f: FileEntry) => React.ReactNode;
}

function pickViewer(kind: string, mime: string, ext: string, file: FileEntry): ViewerDescriptor {
  if (kind === 'image') return { id: 'image', component: (f) => <ImageViewer file={f} /> };
  if (kind === 'video') return { id: 'video', component: (f) => <VideoPlayer file={f} /> };
  if (kind === 'audio') return { id: 'audio', component: (f) => <AudioPlayer file={f} /> };
  if (kind === 'archive') return { id: 'archive', component: (f) => <ArchiveViewer file={f} /> };
  if (mime === 'application/pdf' || ext === 'pdf') return { id: 'pdf', component: (f) => <PdfViewer file={f} /> };
  if (kind === 'code' || ['js', 'ts', 'tsx', 'jsx', 'json', 'py', 'rs', 'go', 'java', 'c', 'cpp', 'h', 'hpp', 'css', 'html', 'xml', 'yaml', 'yml', 'toml', 'sh', 'bash', 'zsh', 'sql', 'rb', 'php'].includes(ext)) {
    return { id: 'code', component: (f) => <CodeViewer file={f} /> };
  }
  if (ext === 'md' || ext === 'markdown' || mime === 'text/markdown') {
    return { id: 'md', component: (f) => <MarkdownViewer file={f} /> };
  }
  if (kind === 'text' || mime.startsWith('text/') || ['log', 'csv', 'tsv', 'ini', 'env', 'conf'].includes(ext)) {
    return { id: 'text', component: (f) => <TextViewer file={f} /> };
  }
  if (['epub', 'mobi', 'azw', 'azw3', 'fb2'].includes(ext)) {
    return { id: 'ebook', component: (f) => <TextViewer file={f} /> };
  }
  if (['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp'].includes(ext)) {
    return { id: 'doc', component: (f) => <GenericViewer file={f} /> };
  }
  return { id: 'generic', component: (f) => <GenericViewer file={f} /> };
}
