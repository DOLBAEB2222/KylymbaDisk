import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Play, Pause, Volume2, VolumeX, SkipBack, SkipForward, Loader2, Mic, BarChart3, Activity, Disc3 } from 'lucide-react';
import { files as filesApi } from '../../api/client';
import type { FileEntry } from '@kylymba/shared';
import { Button } from '../ui/Button';
import { Tooltip } from '../ui/Tooltip';
import { Segmented } from '../ui/Segmented';
import { cn, formatDuration } from '../../lib/utils';

type VizMode = 'spectrum' | 'waveform' | 'vu';

export function AudioPlayer({ file }: { file: FileEntry }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loading, setLoading] = useState(true);
  const [vizMode, setVizMode] = useState<VizMode>('spectrum');
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recStartRef = useRef(0);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    setLoading(true);
    setError(null);
    a.src = filesApi.rawUrl(file.id);
    const onLoaded = () => { setLoading(false); setDuration(a.duration || 0); };
    const onTime = () => setCurrentTime(a.currentTime);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onErr = () => setError('Не удалось загрузить аудио');
    a.addEventListener('loadedmetadata', onLoaded);
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    a.addEventListener('error', onErr);
    return () => {
      a.removeEventListener('loadedmetadata', onLoaded);
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('play', onPlay);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('error', onErr);
    };
  }, [file.id]);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    if (playing && !audioCtxRef.current) {
      try {
        const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const src = ctx.createMediaElementSource(a);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        analyser.connect(ctx.destination);
        audioCtxRef.current = ctx;
        sourceRef.current = src;
        analyserRef.current = analyser;
      } catch (e) {
        console.warn('AudioContext failed', e);
      }
    }
  }, [playing]);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      const an = analyserRef.current;
      if (canvas && an) {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);
        const bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, 'rgba(168, 85, 247, 0.04)');
        bg.addColorStop(1, 'rgba(239, 68, 68, 0.04)');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        if (vizMode === 'spectrum' || vizMode === 'waveform') {
          const buf = new Uint8Array(an.fftSize);
          if (vizMode === 'spectrum') an.getByteFrequencyData(buf);
          else an.getByteTimeDomainData(buf);

          if (vizMode === 'spectrum') {
            const bars = 64;
            const step = Math.floor(buf.length / bars);
            for (let i = 0; i < bars; i++) {
              const v = buf[i * step] / 255;
              const barH = v * h * 0.9;
              const x = (i / bars) * w;
              const barW = w / bars - 2;
              const grd = ctx.createLinearGradient(0, h, 0, h - barH);
              grd.addColorStop(0, 'rgba(168, 85, 247, 1)');
              grd.addColorStop(1, 'rgba(239, 68, 68, 1)');
              ctx.fillStyle = grd;
              ctx.fillRect(x, h - barH, barW, barH);
            }
          } else {
            ctx.beginPath();
            ctx.strokeStyle = 'rgba(168, 85, 247, 1)';
            ctx.lineWidth = 2;
            for (let i = 0; i < buf.length; i++) {
              const v = buf[i] / 128 - 1;
              const x = (i / buf.length) * w;
              const y = h / 2 + v * (h * 0.4);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }
        } else if (vizMode === 'vu') {
          const data = new Uint8Array(an.fftSize);
          an.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i]!;
          const avg = sum / data.length / 255;
          const cx = w / 2;
          const cy = h / 2;
          const r = Math.min(w, h) * 0.4;
          const grd = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
          grd.addColorStop(0, 'rgba(168, 85, 247, 0.9)');
          grd.addColorStop(1, 'rgba(168, 85, 247, 0)');
          ctx.fillStyle = grd;
          ctx.beginPath();
          ctx.arc(cx, cy, r * (0.4 + avg * 0.6), 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.9)';
          ctx.font = 'bold 24px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${(avg * 100).toFixed(0)}`, cx, cy);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    if (playing) raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [playing, vizMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * window.devicePixelRatio;
      canvas.height = rect.height * window.devicePixelRatio;
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  };
  const seek = (t: number) => { if (audioRef.current) audioRef.current.currentTime = t; };
  const onVolume = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = Number(e.target.value);
    setVolume(v);
    if (audioRef.current) audioRef.current.volume = v;
    if (v > 0) setMuted(false);
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => recChunksRef.current.push(e.data);
      rec.onstop = () => {
        const blob = new Blob(recChunksRef.current, { type: 'audio/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `recording-${Date.now()}.webm`;
        a.click();
        URL.revokeObjectURL(url);
        stream.getTracks().forEach((t) => t.stop());
        recChunksRef.current = [];
      };
      recRef.current = rec;
      recStartRef.current = Date.now();
      rec.start();
      setRecording(true);
    } catch (e) {
      console.warn('Mic failed', e);
    }
  };
  const stopRecording = () => {
    if (recRef.current && recRef.current.state !== 'inactive') {
      recRef.current.stop();
      setRecording(false);
    }
  };

  const title = (file.metadata?.title ?? file.name) as string;
  const artist = (file.metadata?.artist ?? '') as string;
  const album = (file.metadata?.album ?? '') as string;

  return (
    <div className="flex h-full w-full flex-col bg-gradient-to-br from-bg to-surface">
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="flex w-full max-w-2xl flex-col items-center gap-6">
          <motion.div
            animate={{ rotate: playing ? 360 : 0 }}
            transition={{ duration: 8, repeat: playing ? Infinity : 0, ease: 'linear' }}
            className="flex size-48 items-center justify-center rounded-full bg-gradient-to-br from-primary/30 to-accent/30 shadow-glow"
          >
            <Disc3 className="size-24 text-primary" />
          </motion.div>
          <div className="text-center">
            <div className="truncate text-xl font-semibold text-text">{title}</div>
            <div className="truncate text-sm text-text-muted">{artist}{album ? ` · ${album}` : ''}</div>
          </div>
          <div className="w-full">
            <canvas ref={canvasRef} className="h-32 w-full rounded-lg border border-border bg-surface-2" />
          </div>
        </div>
      </div>
      <div className="border-t border-border bg-surface/95 px-4 py-3">
        <div className="group/seek relative h-1 cursor-pointer rounded-full bg-surface-3">
          <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-primary to-accent" style={{ width: `${(currentTime / (duration || 1)) * 100}%` }} />
          <input
            type="range" min={0} max={duration || 1} step={0.1} value={currentTime}
            onChange={(e) => seek(Number(e.target.value))}
            className="absolute inset-0 cursor-pointer appearance-none bg-transparent opacity-0"
          />
        </div>
        <div className="mt-2 flex items-center gap-2">
          <span className="font-mono text-xs text-text-dim">{formatDuration(currentTime)}</span>
          <div className="ml-2 flex items-center gap-1">
            <Button size="icon" variant="ghost" onClick={() => seek(Math.max(0, currentTime - 10))}>
              <SkipBack className="size-4" />
            </Button>
            <Button size="icon" variant="primary" onClick={toggle} disabled={loading}>
              {loading ? <Loader2 className="size-4 animate-spin" /> : playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </Button>
            <Button size="icon" variant="ghost" onClick={() => seek(Math.min(duration, currentTime + 10))}>
              <SkipForward className="size-4" />
            </Button>
          </div>
          <span className="ml-2 font-mono text-xs text-text-dim">{formatDuration(duration)}</span>
          <div className="ml-auto flex items-center gap-2">
            <Segmented
              value={vizMode}
              onChange={setVizMode}
              size="sm"
              options={[
                { value: 'spectrum', label: 'Спектр' },
                { value: 'waveform', label: 'Волна' },
                { value: 'vu', label: 'VU' },
              ]}
            />
            <Tooltip content={recording ? 'Остановить запись' : 'Записать с микрофона'}>
              <Button size="icon" variant={recording ? 'accent' : 'ghost'} onClick={recording ? stopRecording : startRecording}>
                <Mic className="size-4" />
              </Button>
            </Tooltip>
            <div className="flex items-center gap-1.5">
              <Button size="icon" variant="ghost" onClick={() => setMuted((m) => !m)}>
                {muted || volume === 0 ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
              </Button>
              <input
                type="range" min={0} max={1} step={0.01}
                value={muted ? 0 : volume}
                onChange={onVolume}
                className="h-1 w-20 cursor-pointer appearance-none rounded-full bg-surface-3 accent-primary"
              />
            </div>
          </div>
        </div>
        {error && <div className="mt-2 text-xs text-red-400">{error}</div>}
      </div>
      <audio ref={audioRef} preload="metadata" />
    </div>
  );
}
