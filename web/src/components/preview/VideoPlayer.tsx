import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Play, Pause, Volume2, VolumeX, Maximize, SkipBack, SkipForward, Loader2 } from 'lucide-react';
import { files as filesApi } from '../../api/client';
import type { FileEntry } from '@kylymba/shared';
import { Button } from '../ui/Button';
import { Tooltip } from '../ui/Tooltip';
import { cn, formatDuration } from '../../lib/utils';

export function VideoPlayer({ file }: { file: FileEntry }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [buffered, setBuffered] = useState(0);
  const [useHls, setUseHls] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let hls: Hls | null = null;
    const url = filesApi.rawUrl(file.id);
    setError(null);
    setLoading(true);

    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url;
      setUseHls(false);
    } else if (Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hls.loadSource(url);
      hls.attachMedia(video);
      setUseHls(true);
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) {
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls?.startLoad();
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls?.recoverMediaError();
          } else {
            setError('Не удалось воспроизвести видео');
          }
        }
      });
    } else {
      video.src = url;
      setUseHls(false);
    }

    const onLoaded = () => { setLoading(false); setDuration(video.duration || 0); };
    const onTime = () => {
      setCurrentTime(video.currentTime);
      if (video.buffered.length > 0) {
        setBuffered(video.buffered.end(video.buffered.length - 1));
      }
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onErr = () => setError('Ошибка воспроизведения');

    video.addEventListener('loadedmetadata', onLoaded);
    video.addEventListener('timeupdate', onTime);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('error', onErr);

    return () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('timeupdate', onTime);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('error', onErr);
      if (hls) hls.destroy();
    };
  }, [file.id]);

  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };
  const seek = (t: number) => {
    if (videoRef.current) videoRef.current.currentTime = Math.max(0, Math.min(duration, t));
  };
  const onSeek = (e: React.ChangeEvent<HTMLInputElement>) => seek(Number(e.target.value));
  const onVolume = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = Number(e.target.value);
    setVolume(v);
    if (videoRef.current) videoRef.current.volume = v;
    if (v > 0) setMuted(false);
  };
  const fullscreen = () => {
    if (containerRef.current?.requestFullscreen) containerRef.current.requestFullscreen();
  };

  return (
    <div ref={containerRef} className="flex h-full w-full flex-col bg-black">
      <div className="relative flex flex-1 items-center justify-center">
        {file.thumbnailPath && !playing && currentTime === 0 && (
          <img
            src={filesApi.posterUrl(file.id)}
            alt={file.name}
            className="absolute inset-0 size-full object-contain"
          />
        )}
        <video
          ref={videoRef}
          className="relative max-h-full max-w-full"
          poster={file.thumbnailPath ? filesApi.posterUrl(file.id) : undefined}
          playsInline
          onClick={toggle}
        />
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="size-10 animate-spin text-white" />
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/80 text-white">
            <div className="text-center">
              <div className="text-sm">{error}</div>
              <a
                href={filesApi.downloadUrl(file.id)}
                download={file.name}
                className="mt-2 inline-block text-xs text-violet-400 hover:underline"
              >
                Скачать файл
              </a>
            </div>
          </div>
        )}
      </div>
      <div className="bg-surface/95 px-3 py-2">
        <div className="group/seek relative h-1 cursor-pointer rounded-full bg-surface-3">
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-surface-3/60"
            style={{ width: `${(buffered / (duration || 1)) * 100}%` }}
          />
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-primary to-accent"
            style={{ width: `${(currentTime / (duration || 1)) * 100}%` }}
          />
          <input
            type="range"
            min={0}
            max={duration || 1}
            value={currentTime}
            onChange={onSeek}
            step={0.1}
            className="absolute inset-0 cursor-pointer appearance-none bg-transparent opacity-0"
          />
        </div>
        <div className="mt-2 flex items-center gap-2">
          <Tooltip content="-10 сек">
            <Button size="icon" variant="ghost" onClick={() => seek(currentTime - 10)}>
              <SkipBack className="size-4" />
            </Button>
          </Tooltip>
          <Button size="icon" variant="primary" onClick={toggle}>
            {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
          </Button>
          <Tooltip content="+10 сек">
            <Button size="icon" variant="ghost" onClick={() => seek(currentTime + 10)}>
              <SkipForward className="size-4" />
            </Button>
          </Tooltip>
          <div className="flex items-center gap-1.5 text-xs text-text-muted">
            <span className="font-mono">{formatDuration(currentTime)}</span>
            <span>/</span>
            <span className="font-mono">{formatDuration(duration)}</span>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <Button size="icon" variant="ghost" onClick={() => setMuted((m) => !m)}>
              {muted || volume === 0 ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            </Button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              onChange={onVolume}
              className="h-1 w-20 cursor-pointer appearance-none rounded-full bg-surface-3 accent-primary"
            />
            <Tooltip content="Полный экран">
              <Button size="icon" variant="ghost" onClick={fullscreen}>
                <Maximize className="size-4" />
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>
    </div>
  );
}
