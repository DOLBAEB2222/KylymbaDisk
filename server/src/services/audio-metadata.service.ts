import { parseBuffer } from 'music-metadata';
import { createReadStream } from 'node:fs';
import { logger } from '../lib/logger.js';

export interface AudioMetadata {
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  genre?: string[];
  year?: number;
  trackNumber?: number;
  trackTotal?: number;
  discNumber?: number;
  picture?: { format: string; data: Buffer } | null;
  duration: number;
  bitrate: number;
  sampleRate: number;
  channels: number;
  codec: string;
  container: string;
  lossless: boolean;
}

export async function readAudioMetadata(absPath: string): Promise<AudioMetadata> {
  const stream = createReadStream(absPath);
  const meta = await parseBuffer(stream as any, { mimeType: 'audio/*' });
  return {
    title: meta.common.title,
    artist: meta.common.artist,
    album: meta.common.album,
    albumArtist: meta.common.albumartist,
    genre: meta.common.genre,
    year: meta.common.year,
    trackNumber: meta.common.track.no ?? undefined,
    trackTotal: meta.common.track.of ?? undefined,
    discNumber: meta.common.disk.no ?? undefined,
    picture: meta.common.picture?.[0]
      ? { format: meta.common.picture[0].format, data: Buffer.from(meta.common.picture[0].data) }
      : null,
    duration: meta.format.duration ?? 0,
    bitrate: meta.format.bitrate ?? 0,
    sampleRate: meta.format.sampleRate ?? 0,
    channels: meta.format.numberOfChannels ?? 0,
    codec: meta.format.codec ?? meta.format.container ?? 'unknown',
    container: meta.format.container ?? 'unknown',
    lossless: meta.format.lossless ?? false,
  };
}
