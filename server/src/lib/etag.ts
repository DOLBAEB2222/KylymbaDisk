import { stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export const ETag = {
  fromFile: async (path: string, st?: Awaited<ReturnType<typeof stat>>) => {
    const s = st ?? (await stat(path));
    const hash = createHash('sha1').update(`${s.ino}:${s.size}:${s.mtimeMs}`).digest('base64url');
    return `"${hash}"`;
  },
  fromBuffer: (buf: Buffer | string) => {
    const hash = createHash('sha1').update(buf).digest('base64url');
    return `"${hash}"`;
  },
};
