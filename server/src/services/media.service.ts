import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { getDb } from '../db/client.js';
import { files } from '../db/schema.js';
import { joinStoragePath } from './storage.service.js';
import { generateImageThumbnail, generateImagePoster, getImageDimensions, readImageMetadata } from './images.service.js';
import { probeVideo, generateVideoThumbnail, generateVideoHls, generateVideoSprite } from './video.service.js';
import { readAudioMetadata } from './audio-metadata.service.js';
import { readExif } from './exif.service.js';
import { classifyNsfw } from './nsfw.service.js';
import { logger } from '../lib/logger.js';
import { config } from '../config/index.js';
import { stat } from 'node:fs/promises';

export interface MediaProcessResult {
  fileId: string;
  kind: string;
  thumbnailPath: string | null;
  posterPath: string | null;
  hlsPath: string | null;
  width: number | null;
  height: number | null;
  duration: number | null;
  isNsfw: boolean;
  nsfwScore: number;
  metadata: Record<string, unknown>;
}

interface QueueItem {
  fileId: string;
  storagePath: string;
  mimeType: string;
  kind: string;
}

const queue: QueueItem[] = [];
let processing = false;

export function enqueueMediaProcessing(item: QueueItem): void {
  queue.push(item);
  void processQueue();
}

async function processQueue(): Promise<void> {
  if (processing) return;
  processing = true;
  try {
    while (queue.length > 0) {
      const item = queue.shift()!;
      try {
        const result = await processOne(item);
        await applyResult(result);
      } catch (err) {
        logger.error({ err, fileId: item.fileId }, 'Media processing failed');
      }
    }
  } finally {
    processing = false;
  }
}

async function processOne(item: QueueItem): Promise<MediaProcessResult> {
  const abs = joinStoragePath(item.storagePath);
  let exists = false;
  try {
    await stat(abs);
    exists = true;
  } catch {
    exists = false;
  }
  if (!exists) {
    return {
      fileId: item.fileId,
      kind: item.kind,
      thumbnailPath: null,
      posterPath: null,
      hlsPath: null,
      width: null,
      height: null,
      duration: null,
      isNsfw: false,
      nsfwScore: 0,
      metadata: { error: 'file_not_found' },
    };
  }
  const metadata: Record<string, unknown> = {};
  let thumbnailPath: string | null = null;
  let posterPath: string | null = null;
  let hlsPath: string | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let duration: number | null = null;
  let isNsfw = false;
  let nsfwScore = 0;

  if (item.kind === 'image') {
    try {
      const img = await readImageMetadata(abs);
      width = img.width;
      height = img.height;
      metadata.format = img.format;
      metadata.hasAlpha = img.hasAlpha;
      try {
        const exif = await readExif(abs);
        Object.assign(metadata, exif);
      } catch {
        // ignore EXIF failures
      }
      // Generate thumbnail
      const thumb = await generateImageThumbnail(abs, item.fileId, 512);
      thumbnailPath = thumb.relPath;
      metadata.thumbnailWidth = thumb.width;
      metadata.thumbnailHeight = thumb.height;
      // NSFW on thumbnail
      const jpeg = await sharp(joinStoragePath(thumb.relPath)).jpeg().toBuffer();
      const nsfw = await classifyNsfw(jpeg);
      isNsfw = nsfw.isNsfw;
      nsfwScore = nsfw.score;
      metadata.nsfwClasses = nsfw.classes;
      // Generate poster (full size, capped)
      try {
        const poster = await generateImagePoster(abs, item.fileId);
        posterPath = poster.relPath;
      } catch (err) {
        logger.warn({ err, fileId: item.fileId }, 'Poster generation failed (non-fatal)');
      }
    } catch (err) {
      logger.error({ err, fileId: item.fileId }, 'Image processing failed');
    }
  } else if (item.kind === 'video') {
    try {
      const probe = await probeVideo(abs);
      width = probe.width;
      height = probe.height;
      duration = probe.duration;
      metadata.vcodec = probe.vcodec;
      metadata.acodec = probe.acodec;
      metadata.fps = probe.fps;
      metadata.bitrate = probe.bitrate;
      metadata.rotation = probe.rotation;
      // Thumbnail
      const thumb = await generateVideoThumbnail(abs, item.fileId, probe.duration);
      thumbnailPath = thumb.relPath;
      metadata.thumbTakenAt = thumb.takenAt;
      // HLS
      if (config.media.enableHls) {
        try {
          const hls = await generateVideoHls(abs, item.fileId);
          hlsPath = hls.playlistRelPath;
        } catch (err) {
          logger.warn({ err, fileId: item.fileId }, 'HLS generation failed (non-fatal)');
        }
      }
      // NSFW on thumbnail
      const jpeg = await sharp(joinStoragePath(thumb.relPath)).jpeg().toBuffer();
      const nsfw = await classifyNsfw(jpeg);
      isNsfw = nsfw.isNsfw;
      nsfwScore = nsfw.score;
      metadata.nsfwClasses = nsfw.classes;
      // Sprite
      try {
        const sprite = await generateVideoSprite(abs, item.fileId, probe.duration);
        metadata.sprite = sprite;
      } catch (err) {
        logger.debug({ err }, 'Sprite generation failed (non-fatal)');
      }
    } catch (err) {
      logger.error({ err, fileId: item.fileId }, 'Video processing failed');
    }
  } else if (item.kind === 'audio') {
    try {
      const audio = await readAudioMetadata(abs);
      duration = audio.duration;
      metadata.title = audio.title;
      metadata.artist = audio.artist;
      metadata.album = audio.album;
      metadata.albumArtist = audio.albumArtist;
      metadata.genre = audio.genre;
      metadata.year = audio.year;
      metadata.trackNumber = audio.trackNumber;
      metadata.trackTotal = audio.trackTotal;
      metadata.discNumber = audio.discNumber;
      metadata.sampleRate = audio.sampleRate;
      metadata.channels = audio.channels;
      metadata.codec = audio.codec;
      metadata.container = audio.container;
      metadata.lossless = audio.lossless;
      metadata.bitrate = audio.bitrate;
      // Album art as thumbnail
      if (audio.picture) {
        const dir = joinStoragePath('album-art');
        try {
          const { mkdir } = await import('node:fs/promises');
          await mkdir(joinStoragePath('album-art'), { recursive: true });
          const outPath = joinStoragePath(`album-art/${item.fileId}.${audio.picture.format.split('/')[1] ?? 'jpg'}`);
          const { writeFile } = await import('node:fs/promises');
          await writeFile(outPath, audio.picture.data);
          thumbnailPath = `album-art/${item.fileId}.${audio.picture.format.split('/')[1] ?? 'jpg'}`;
        } catch (err) {
          logger.debug({ err }, 'Failed to save album art');
        }
      }
    } catch (err) {
      logger.error({ err, fileId: item.fileId }, 'Audio metadata failed');
    }
  } else if (item.kind === 'document' || item.kind === 'text' || item.kind === 'code') {
    // For text-like files, no media processing, but extract word count etc.
    if (item.mimeType.startsWith('text/') || item.mimeType === 'application/json') {
      try {
        const { readFile } = await import('node:fs/promises');
        const txt = await readFile(abs, 'utf-8');
        metadata.words = txt.split(/\s+/).filter(Boolean).length;
        metadata.lines = txt.split('\n').length;
        metadata.chars = txt.length;
        metadata.preview = txt.slice(0, 500);
      } catch (err) {
        logger.debug({ err }, 'Text extraction failed');
      }
    }
  }

  return {
    fileId: item.fileId,
    kind: item.kind,
    thumbnailPath,
    posterPath,
    hlsPath,
    width,
    height,
    duration,
    isNsfw,
    nsfwScore,
    metadata,
  };
}

async function applyResult(result: MediaProcessResult): Promise<void> {
  const db = getDb();
  await db
    .update(files)
    .set({
      thumbnailPath: result.thumbnailPath,
      posterPath: result.posterPath,
      hlsPath: result.hlsPath,
      width: result.width,
      height: result.height,
      duration: result.duration,
      isNsfw: result.isNsfw,
      nsfwScore: result.nsfwScore,
      metadata: result.metadata,
      updatedAt: new Date(),
    })
    .where(eq(files.id, result.fileId));
  logger.info({ fileId: result.fileId, kind: result.kind, isNsfw: result.isNsfw }, 'Media processing complete');
}

export function getQueueLength(): number {
  return queue.length;
}
