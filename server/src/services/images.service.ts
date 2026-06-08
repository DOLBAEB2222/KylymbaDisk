import sharp from 'sharp';
import { mkdir, stat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { joinStoragePath, getThumbnailsDir, ensureDir } from './storage.service.js';
import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';

export interface ImageMetadata {
  width: number;
  height: number;
  format: string;
  hasAlpha: boolean;
}

export interface ThumbnailResult {
  relPath: string;
  width: number;
  height: number;
}

export async function readImageMetadata(absPath: string): Promise<ImageMetadata> {
  const meta = await sharp(absPath).metadata();
  return {
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    format: meta.format ?? 'unknown',
    hasAlpha: meta.hasAlpha ?? false,
  };
}

export async function generateImageThumbnail(
  sourceAbsPath: string,
  fileId: string,
  size = 512,
): Promise<ThumbnailResult> {
  const dir = join(getThumbnailsDir(), 'images');
  await ensureDir(dir);
  const hash = createHash('sha1').update(`${fileId}:${size}`).digest('hex').slice(0, 16);
  const outName = `${hash}.webp`;
  const outAbs = join(dir, outName);
  const relPath = `images/${outName}`;

  const pipeline = sharp(sourceAbsPath, { failOn: 'none' })
    .rotate() // honor EXIF orientation
    .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true });

  await pipeline
    .webp({ quality: 82, effort: 4 })
    .toFile(outAbs);

  const out = sharp(outAbs);
  const m = await out.metadata();
  return {
    relPath,
    width: m.width ?? size,
    height: m.height ?? size,
  };
}

export async function generateImagePoster(
  sourceAbsPath: string,
  fileId: string,
): Promise<ThumbnailResult> {
  // Larger preview-quality image, kept as jpeg for compat
  const dir = join(getThumbnailsDir(), 'images');
  await ensureDir(dir);
  const hash = createHash('sha1').update(`${fileId}:poster`).digest('hex').slice(0, 16);
  const outName = `${hash}.jpg`;
  const outAbs = join(dir, outName);
  const relPath = `images/${outName}`;
  await sharp(sourceAbsPath, { failOn: 'none' })
    .rotate()
    .resize({ width: config.media.previewMaxImageDim, height: config.media.previewMaxImageDim, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88, mozjpeg: true })
    .toFile(outAbs);
  const m = await sharp(outAbs).metadata();
  return { relPath, width: m.width ?? 0, height: m.height ?? 0 };
}

export async function getImageDimensions(absPath: string): Promise<{ width: number; height: number } | null> {
  try {
    const m = await sharp(absPath).metadata();
    if (!m.width || !m.height) return null;
    return { width: m.width, height: m.height };
  } catch (err) {
    logger.warn({ err }, 'Failed to read image dimensions');
    return null;
  }
}

export function isAnimatedImage(format: string | undefined): boolean {
  return format === 'gif' || format === 'webp' || format === 'apng' || format === 'avif';
}
