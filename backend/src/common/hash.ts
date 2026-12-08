import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

export const HASH_PREFIX = 'sha256:';

/** Streams a file through SHA-256 and returns "sha256:<hex>". */
export function hashFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path, { highWaterMark: 1024 * 1024 })
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(HASH_PREFIX + hash.digest('hex')));
  });
}

/** Hex part of a "sha256:<hex>" hash. */
export function hashHex(hash: string): string {
  return hash.startsWith(HASH_PREFIX) ? hash.slice(HASH_PREFIX.length) : hash;
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
