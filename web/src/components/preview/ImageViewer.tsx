import { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCw, Maximize2, Move, Loader2 } from 'lucide-react';
import { files as filesApi } from '../../api/client';
import type { FileEntry } from '@kylymba/shared';
import { Button } from '../ui/Button';
import { Tooltip } from '../ui/Tooltip';
import { useUI } from '../../stores/ui.store';
import { cn } from '../../lib/utils';

export function ImageViewer({ file }: { file: FileEntry }) {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState(false);
  const showNsfw = useUI((s) => s.showNsfw);
  const isNsfw = (file.nsfwScore ?? 0) >= 0.7;
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef({ x: 0, y: 0, posX: 0, posY: 0 });

  useEffect(() => { setZoom(1); setRotation(0); setPos({ x: 0, y: 0 }); }, [file.id]);

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    setZoom((z) => Math.max(0.1, Math.min(10, z + (e.deltaY < 0 ? 0.1 : -0.1))));
  };
  const onMouseDown = (e: React.MouseEvent) => {
    if (zoom <= 1) return;
    setDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY, posX: pos.x, posY: pos.y };
  };
  const onMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return;
    setPos({ x: dragStart.current.posX + (e.clientX - dragStart.current.x), y: dragStart.current.posY + (e.clientY - dragStart.current.y) });
  };
  const onMouseUp = () => setDragging(false);

  const reset = () => { setZoom(1); setRotation(0); setPos({ x: 0, y: 0 }); };
  const fit = () => reset();

  return (
    <div className="relative flex h-full w-full flex-col bg-gradient-to-br from-bg to-surface">
      <div className="flex items-center gap-1 border-b border-border bg-surface/50 px-3 py-1.5 text-xs">
        <Tooltip content="Уменьшить">
          <Button size="icon" variant="ghost" onClick={() => setZoom((z) => Math.max(0.1, z - 0.2))}>
            <ZoomOut className="size-3.5" />
          </Button>
        </Tooltip>
        <span className="min-w-[3.5rem] text-center font-mono text-text-dim">{Math.round(zoom * 100)}%</span>
        <Tooltip content="Увеличить">
          <Button size="icon" variant="ghost" onClick={() => setZoom((z) => Math.min(10, z + 0.2))}>
            <ZoomIn className="size-3.5" />
          </Button>
        </Tooltip>
        <Tooltip content="Повернуть">
          <Button size="icon" variant="ghost" onClick={() => setRotation((r) => (r + 90) % 360)}>
            <RotateCw className="size-3.5" />
          </Button>
        </Tooltip>
        <Tooltip content="По экрану">
          <Button size="icon" variant="ghost" onClick={fit}>
            <Maximize2 className="size-3.5" />
          </Button>
        </Tooltip>
        <Tooltip content="Сбросить">
          <Button size="icon" variant="ghost" onClick={reset}>
            <Move className="size-3.5" />
          </Button>
        </Tooltip>
        <div className="ml-auto text-text-dim">
          {typeof file.metadata?.width === 'number' && typeof file.metadata?.height === 'number' && `${file.metadata.width}×${file.metadata.height}`}
        </div>
      </div>
      <div
        ref={containerRef}
        className="relative flex flex-1 items-center justify-center overflow-hidden"
        onWheel={onWheel}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
        style={{ cursor: zoom > 1 ? (dragging ? 'grabbing' : 'grab') : 'default' }}
      >
        {!loaded && !err && <Loader2 className="size-8 animate-spin text-text-dim" />}
        {err ? (
          <div className="text-text-dim">Не удалось загрузить</div>
        ) : (
          <img
            src={filesApi.rawUrl(file.id)}
            alt={file.name}
            onLoad={() => setLoaded(true)}
            onError={() => setErr(true)}
            className={cn(
              'max-h-full max-w-full select-none transition-opacity duration-300',
              isNsfw && !showNsfw && 'nsfw-blur',
              loaded ? 'opacity-100' : 'opacity-0',
            )}
            style={{
              transform: `translate(${pos.x}px, ${pos.y}px) scale(${zoom}) rotate(${rotation}deg)`,
              transition: dragging ? 'none' : 'transform 0.2s',
            }}
            draggable={false}
          />
        )}
      </div>
    </div>
  );
}
