import mimeTypes from 'mime-types';
import path from 'node:path';
import type { FileKind } from '@kylymba/shared';

const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'heic', 'heif', 'bmp', 'tiff', 'tif', 'svg']);
const VIDEO_EXT = new Set(['mp4', 'webm', 'mkv', 'mov', 'avi', 'flv', 'm4v', 'ogv', '3gp']);
const AUDIO_EXT = new Set(['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus', 'wma', 'aiff', 'aif', 'alac']);
const ARCHIVE_EXT = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz', '7z', 'rar', 'zst', 'tzst', 'lz4', 'lzma', 'jar', 'apk', 'dmg', 'iso']);
const DOCUMENT_EXT = new Set(['pdf', 'doc', 'docx', 'odt', 'rtf', 'epub', 'mobi', 'azw', 'azw3', 'fb2']);
const CODE_EXT = new Set([
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'json', 'html', 'htm', 'css', 'scss', 'sass', 'less',
  'py', 'rb', 'rs', 'go', 'java', 'kt', 'kts', 'swift', 'c', 'h', 'cpp', 'cc', 'cxx', 'hpp',
  'cs', 'php', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd', 'sql', 'yaml', 'yml', 'toml',
  'xml', 'vue', 'svelte', 'astro', 'lua', 'r', 'dart', 'scala', 'clj', 'ex', 'exs', 'elm',
  'pl', 'pm', 'tcl', 'vim', 'diff', 'patch', 'ini', 'conf', 'cfg', 'env', 'dockerfile', 'makefile',
]);
const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'rst', 'log', 'csv', 'tsv', 'tex', 'org', 'adoc', 'asciidoc']);

const MIME_IMAGE = /^image\//;
const MIME_VIDEO = /^video\//;
const MIME_AUDIO = /^audio\//;
const MIME_TEXT = /^text\//;
const MIME_ARCHIVE = /^(application\/zip|application\/x-tar|application\/x-7z-compressed|application\/x-rar-compressed|application\/x-bzip2|application\/gzip|application\/x-xz|application\/x-zstd)/;

export function getExtension(name: string): string {
  const ext = path.extname(name).toLowerCase();
  return ext.startsWith('.') ? ext.slice(1) : ext;
}

export function classifyFile(name: string, mimeType?: string): FileKind {
  const ext = getExtension(name);
  const lookedUp = mimeTypes.lookup(name);
  const mime = mimeType ?? (lookedUp ? lookedUp : 'application/octet-stream');

  if (IMAGE_EXT.has(ext) || MIME_IMAGE.test(mime)) return 'image';
  if (VIDEO_EXT.has(ext) || MIME_VIDEO.test(mime)) return 'video';
  if (AUDIO_EXT.has(ext) || MIME_AUDIO.test(mime)) return 'audio';
  if (ARCHIVE_EXT.has(ext) || MIME_ARCHIVE.test(mime)) return 'archive';
  if (DOCUMENT_EXT.has(ext)) return 'document';
  if (CODE_EXT.has(ext)) return 'code';
  if (TEXT_EXT.has(ext) || MIME_TEXT.test(mime) || mime === 'application/json' || mime === 'application/xml') return 'text';

  return 'other';
}

export function detectMime(name: string, fallback = 'application/octet-stream'): string {
  const looked = mimeTypes.lookup(name);
  return looked ? looked : fallback;
}

const PREVIEWABLE: Record<FileKind, string[]> = {
  image: ['image/*'],
  video: ['video/*'],
  audio: ['audio/*'],
  document: ['application/pdf'],
  code: ['text/*', 'application/json', 'application/xml', 'application/javascript'],
  text: ['text/*'],
  archive: ['application/zip', 'application/x-tar', 'application/x-7z-compressed', 'application/x-rar-compressed'],
  other: [],
};

export function canPreview(kind: FileKind, mime: string): boolean {
  const patterns = PREVIEWABLE[kind] ?? [];
  return patterns.some((p) => {
    if (p.endsWith('/*')) {
      return mime.startsWith(p.slice(0, -1));
    }
    return mime === p;
  });
}
