import { Download, FileType2 } from 'lucide-react';
import { files as filesApi } from '../../api/client';
import type { FileEntry } from '@kylymba/shared';
import { Button } from '../ui/Button';
import { formatBytes } from '../../lib/utils';

export function GenericViewer({ file }: { file: FileEntry }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-8 text-center">
      <div className="flex size-24 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/20 to-accent/20">
        <FileType2 className="size-12 text-primary" />
      </div>
      <div>
        <div className="text-lg font-semibold text-text">{file.name}</div>
        <div className="mt-1 text-sm text-text-muted">{file.mimeType ?? 'Неизвестный тип'}</div>
        <div className="mt-0.5 text-xs text-text-dim">{formatBytes(file.size)}</div>
      </div>
      <div className="text-sm text-text-muted max-w-md">
        Встроенный предпросмотр для этого типа недоступен. Скачайте файл, чтобы открыть его на своём устройстве.
      </div>
      <Button
        variant="primary"
        size="lg"
        glow
        onClick={() => {
          const a = document.createElement('a');
          a.href = filesApi.downloadUrl(file.id);
          a.download = file.name;
          a.click();
        }}
        leftIcon={<Download className="size-4" />}
      >
        Скачать файл
      </Button>
    </div>
  );
}
