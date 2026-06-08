import { spawn } from 'node:child_process';
import { mkdir, stat, readdir, unlink, rmdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { existsSync } from 'node:fs';
import ffmpegPath from 'ffmpeg-static';
import { joinStoragePath, getThumbnailsDir, ensureDir, getStorageRoot } from './storage.service.js';
import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';
import { createHash } from 'node:crypto';

export interface VideoProbe {
  width: number;
  height: number;
  duration: number; // seconds
  bitrate: number;
  vcodec: string;
  acodec: string;
  fps: number;
  rotation: number;
}

export interface VideoThumbnailResult {
  relPath: string;
  width: number;
  height: number;
  takenAt: number; // seconds
}

export interface VideoHlsResult {
  relDir: string; // e.g. "videos/abc123"
  playlistRelPath: string; // e.g. "videos/abc123/index.m3u8"
  segmentTime: number;
}

function runFFmpeg(args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) {
      reject(new Error('ffmpeg-static binary not available'));
      return;
    }
    const bin = typeof ffmpegPath === 'string' ? ffmpegPath : (ffmpegPath as any).path;
    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    proc.stdout?.on('data', (d: Buffer) => (stdout += d.toString()));
    proc.stderr?.on('data', (d: Buffer) => (stderr += d.toString()));
    proc.on('error', reject);
    proc.on('close', (code) => resolve({ stdout, stderr, code: code ?? 0 }));
  });
}

export async function probeVideo(absPath: string): Promise<VideoProbe> {
  const { stdout } = await runFFmpeg(['-i', absPath, '-hide_banner']);
  return parseFFmpegProbe(stdout);
}

export function parseFFmpegProbe(output: string): VideoProbe {
  // Simple regex-based parser for ffprobe-like output
  const result: VideoProbe = {
    width: 0,
    height: 0,
    duration: 0,
    bitrate: 0,
    vcodec: '',
    acodec: '',
    fps: 0,
    rotation: 0,
  };
  const durMatch = /Duration:\s*(\d+):(\d+):(\d+\.\d+)/.exec(output);
  if (durMatch) {
    const [, h, m, s] = durMatch;
    result.duration = Number(h) * 3600 + Number(m) * 60 + Number(s);
  }
  const streamMatches = output.matchAll(/Stream #\d+:\d+.*?\n/g);
  for (const sm of streamMatches) {
    const line = sm[0];
    if (line.includes('Video:') && !result.vcodec) {
      const vMatch = /Video:\s*([^,]+),\s*([^,]+).*?(\d{2,5})x(\d{2,5})/.exec(line);
      if (vMatch) {
        result.vcodec = vMatch[1]!.trim();
        const fpsMatch = /(\d+(?:\.\d+)?)\s*fps/.exec(line);
        if (fpsMatch) result.fps = Number(fpsMatch[1]);
        const rotMatch = /rotation of (-?\d+)/.exec(output);
        if (rotMatch) result.rotation = Number(rotMatch[1]);
      }
    }
    if (line.includes('Audio:') && !result.acodec) {
      const aMatch = /Audio:\s*([^,]+)/.exec(line);
      if (aMatch) result.acodec = aMatch[1]!.trim();
    }
  }
  // Try alternative width/height extraction
  const wMatch = /, (\d{2,5})x(\d{2,5})/.exec(output);
  if (wMatch) {
    result.width = Number(wMatch[1]);
    result.height = Number(wMatch[2]);
  }
  return result;
}

export async function generateVideoThumbnail(
  absSource: string,
  fileId: string,
  durationSec: number,
  atTime?: number,
): Promise<VideoThumbnailResult> {
  const dir = join(getThumbnailsDir(), 'videos');
  await ensureDir(dir);
  const hash = createHash('sha1').update(`${fileId}:poster`).digest('hex').slice(0, 16);
  const outName = `${hash}.jpg`;
  const outAbs = join(dir, outName);
  const relPath = `videos/${outName}`;

  // Take frame at 10% of duration, or at 1s if too short
  const t = atTime ?? Math.min(Math.max(durationSec * 0.1, 0.5), Math.max(durationSec - 0.1, 0.5));
  const args = [
    '-y',
    '-ss', t.toFixed(2),
    '-i', absSource,
    '-frames:v', '1',
    '-vf', "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease",
    '-q:v', '3',
    outAbs,
  ];
  await runFFmpeg(args);
  if (!existsSync(outAbs)) {
    throw new Error('Thumbnail was not generated');
  }
  // Get resulting dimensions
  const re = await probeVideoJpg(outAbs);
  return { relPath, width: re.width, height: re.height, takenAt: t };
}

async function probeVideoJpg(absPath: string): Promise<{ width: number; height: number }> {
  const { stdout } = await runFFmpeg(['-i', absPath, '-hide_banner']);
  const m = /, (\d{2,5})x(\d{2,5})/.exec(stdout);
  if (m) return { width: Number(m[1]), height: Number(m[2]) };
  return { width: 0, height: 0 };
}

export async function generateVideoHls(
  absSource: string,
  fileId: string,
  options?: { segmentTime?: number; crf?: number; preset?: string },
): Promise<VideoHlsResult> {
  const dir = join(getThumbnailsDir(), 'hls', fileId);
  await ensureDir(dir);
  const segmentTime = options?.segmentTime ?? config.media.hlsSegmentTime;
  const crf = options?.crf ?? 23;
  const preset = options?.preset ?? 'veryfast';

  const playlistAbs = join(dir, 'index.m3u8');
  const segmentPattern = join(dir, 'seg_%05d.ts');

  // 720p single rendition (can be extended to ABR ladder)
  const args = [
    '-y',
    '-i', absSource,
    '-c:v', 'libx264',
    '-preset', preset,
    '-crf', String(crf),
    '-vf', "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease",
    '-c:a', 'aac',
    '-b:a', '128k',
    '-ac', '2',
    '-hls_time', String(segmentTime),
    '-hls_list_size', '0',
    '-hls_segment_filename', segmentPattern,
    '-f', 'hls',
    playlistAbs,
  ];
  await runFFmpeg(args);
  if (!existsSync(playlistAbs)) {
    throw new Error('HLS playlist was not generated');
  }
  const relDir = `hls/${fileId}`;
  return {
    relDir,
    playlistRelPath: `${relDir}/index.m3u8`,
    segmentTime,
  };
}

export async function generateVideoSprite(
  absSource: string,
  fileId: string,
  durationSec: number,
  cols = 10,
  rows = 10,
): Promise<string> {
  // Generate a thumbnail sprite (timeline preview) - one big image of N x N frames
  const dir = join(getThumbnailsDir(), 'sprites');
  await ensureDir(dir);
  const hash = createHash('sha1').update(`${fileId}:sprite`).digest('hex').slice(0, 16);
  const outAbs = join(dir, `${hash}.jpg`);
  const interval = Math.max(durationSec / (cols * rows), 0.5);
  // ffmpeg can use the fps filter and tile
  const filter = `fps=1/${interval.toFixed(2)},scale=160:-1,tile=${cols}x${rows}`;
  const args = [
    '-y',
    '-i', absSource,
    '-vf', filter,
    '-frames:v', '1',
    '-q:v', '4',
    outAbs,
  ];
  await runFFmpeg(args);
  return `sprites/${hash}.jpg`;
}
