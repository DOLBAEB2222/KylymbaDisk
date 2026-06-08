import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify';
import fp from 'fastify-plugin';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { ETag } from '../lib/etag.js';
import { encodeContentDisposition, joinStoragePath, getStorageRoot } from '../services/storage.service.js';
import { NotFoundError, BadRequestError, RangeNotSatisfiableError } from '../lib/errors.js';

export interface RangeSpec {
  start: number;
  end: number;
}

function parseRange(header: string, size: number): RangeSpec | null {
  if (!header.startsWith('bytes=')) return null;
  const spec = header.slice(6).split(',')[0]?.trim();
  if (!spec) return null;
  const m = /^(\d*)-(\d*)$/.exec(spec);
  if (!m) return null;
  const startStr = m[1];
  const endStr = m[2];
  let start: number;
  let end: number;
  if (startStr === '' && endStr !== '') {
    // suffix: -500 -> last 500 bytes
    const suffix = Number(endStr);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else if (startStr !== '' && endStr === '') {
    start = Number(startStr);
    end = size - 1;
  } else if (startStr !== '' && endStr !== '') {
    start = Number(startStr);
    end = Math.min(Number(endStr), size - 1);
  } else {
    return null;
  }
  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start < 0 || end >= size) {
    return null;
  }
  return { start, end };
}

export interface ServeFileOptions {
  relPath: string;
  filename: string;
  mimeType: string;
  disposition?: 'inline' | 'attachment';
  cacheControl?: string;
  extraHeaders?: Record<string, string>;
}

declare module 'fastify' {
  interface FastifyInstance {
    serveFile: (req: FastifyRequest, reply: FastifyReply, opts: ServeFileOptions) => Promise<void>;
  }
}

const rangePlugin: FastifyPluginAsync = async (app) => {
  app.decorate('serveFile', async (req, reply, opts) => {
    const abs = joinStoragePath(opts.relPath);
    let st;
    try {
      st = await stat(abs);
    } catch {
      throw new NotFoundError('Файл не найден на диске');
    }
    const size = st.size;
    const etag = await ETag.fromFile(abs, st);
    const lastModified = st.mtime.toUTCString();

    // 304 Not Modified
    const inm = req.headers['if-none-match'];
    const ims = req.headers['if-modified-since'];
    if ((inm && inm === etag) || (ims && new Date(ims).getTime() >= st.mtime.getTime())) {
      reply.header('ETag', etag);
      reply.header('Cache-Control', opts.cacheControl ?? 'public, max-age=86400, must-revalidate');
      reply.header('Last-Modified', lastModified);
      reply.code(304);
      return reply.send();
    }

    reply.header('Accept-Ranges', 'bytes');
    reply.header('ETag', etag);
    reply.header('Last-Modified', lastModified);
    reply.header('Cache-Control', opts.cacheControl ?? 'public, max-age=86400, must-revalidate');
    reply.header('Content-Type', opts.mimeType);
    reply.header('Content-Disposition', encodeContentDisposition(opts.filename, opts.disposition ?? 'attachment'));
    for (const [k, v] of Object.entries(opts.extraHeaders ?? {})) {
      reply.header(k, v);
    }

    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const range = parseRange(rangeHeader, size);
      if (!range) {
        reply.header('Content-Range', `bytes */${size}`);
        throw new RangeNotSatisfiableError();
      }
      const { start, end } = range;
      const length = end - start + 1;
      reply.code(206);
      reply.header('Content-Range', `bytes ${start}-${end}/${size}`);
      reply.header('Content-Length', String(length));
      const stream = createReadStream(abs, { start, end });
      return reply.send(stream);
    }

    reply.header('Content-Length', String(size));
    const stream = createReadStream(abs);
    return reply.send(stream);
  });
};

export default fp(rangePlugin, { name: 'kylymba-range' });
