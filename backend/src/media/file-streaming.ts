import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { Request, Response } from 'express';

export interface ByteRange {
  start: number;
  end: number;
}

/**
 * Parses a single "bytes=start-end" range. Returns null when absent,
 * 'invalid' when it cannot be satisfied.
 */
export function parseRange(header: string | undefined, size: number): ByteRange | null | 'invalid' {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return 'invalid';
  const [, s, e] = m;
  let start: number;
  let end: number;
  if (s === '' && e === '') return 'invalid';
  if (s === '') {
    // Suffix range: last N bytes.
    const n = Number(e);
    if (n === 0) return 'invalid';
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(s);
    end = e === '' ? size - 1 : Math.min(Number(e), size - 1);
  }
  if (start > end || start >= size) return 'invalid';
  return { start, end };
}

/** Streams a file honoring Range requests (needed for video seeking). */
export async function sendFile(
  req: Request,
  res: Response,
  path: string,
  options: { contentType: string; cacheControl?: string; downloadName?: string },
): Promise<void> {
  const st = await stat(path);
  const range = parseRange(req.headers.range, st.size);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', options.contentType);
  res.setHeader('Last-Modified', st.mtime.toUTCString());
  if (options.cacheControl) res.setHeader('Cache-Control', options.cacheControl);
  if (options.downloadName) {
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(options.downloadName)}`);
  }
  if (range === 'invalid') {
    res.status(416).setHeader('Content-Range', `bytes */${st.size}`);
    res.end();
    return;
  }
  const { start, end } = range ?? { start: 0, end: st.size - 1 };
  if (range) {
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${st.size}`);
  } else {
    res.status(200);
  }
  res.setHeader('Content-Length', String(st.size === 0 ? 0 : end - start + 1));
  if (req.method === 'HEAD' || st.size === 0) {
    res.end();
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(path, { start, end });
    stream.on('error', (err) => {
      res.destroy(err);
      reject(err);
    });
    res.on('close', () => {
      stream.destroy();
      resolve();
    });
    stream.pipe(res);
  });
}
