import exifr from 'exifr';
import { createReadStream } from 'node:fs';
import { logger } from '../lib/logger.js';

export interface ExifData {
  Make?: string;
  Model?: string;
  DateTimeOriginal?: string;
  ExposureTime?: number;
  FNumber?: number;
  ISO?: number;
  FocalLength?: number;
  LensModel?: string;
  GPSLatitude?: number;
  GPSLongitude?: number;
  Orientation?: number;
  ImageWidth?: number;
  ImageHeight?: number;
  [key: string]: unknown;
}

export async function readExif(absPath: string): Promise<ExifData> {
  try {
    const data = await exifr.parse(absPath, { gps: true, tiff: true, exif: true });
    return (data ?? {}) as ExifData;
  } catch (err) {
    logger.warn({ err }, 'Failed to read EXIF');
    return {};
  }
}

export function formatExposure(time: number | undefined): string {
  if (!time) return '—';
  if (time >= 1) return `${time}s`;
  return `1/${Math.round(1 / time)}s`;
}

export function formatFNumber(f: number | undefined): string {
  if (!f) return '—';
  return `f/${f.toFixed(1)}`;
}

export function formatFocalLength(fl: number | undefined): string {
  if (!fl) return '—';
  return `${Math.round(fl)}mm`;
}

export function formatGps(lat: number | undefined, lon: number | undefined): string | null {
  if (lat === undefined || lon === undefined) return null;
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}
