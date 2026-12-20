import { Injectable } from '@nestjs/common';
import { mkdir, mkdtemp, readdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashHex } from '../common/hash.js';
import { exists } from '../common/safe-fs.js';
import { MetadataService } from '../metadata/metadata.service.js';

/** Samsung's trailer, then Google's. */
const VIDEO_TAGS = ['EmbeddedVideoFile', 'MotionPhotoVideo'] as const;
/** Clips are 2-5 MB: enough to swipe back and forth without extracting them again. */
const KEEP = 30;

/**
 * The short video inside a motion photo. It is copied out to a temporary
 * folder (players ask for it in several ranges); the photo is only read.
 */
@Injectable()
export class MotionVideoService {
  private readonly dir = join(tmpdir(), 'ng-motion');
  private readonly running = new Map<string, Promise<string | null>>();

  constructor(private readonly metadata: MetadataService) {}

  /** Path of the clip, or null when the photo carries none. */
  async extract(absPath: string, hash: string): Promise<string | null> {
    const out = join(this.dir, `${hashHex(hash)}.mp4`);
    if (await exists(out)) {
      const now = new Date();
      await utimes(out, now, now).catch(() => undefined);
      return out;
    }
    let job = this.running.get(out);
    if (!job) {
      job = this.copyOut(absPath, out).finally(() => this.running.delete(out));
      this.running.set(out, job);
    }
    return job;
  }

  private async copyOut(absPath: string, out: string): Promise<string | null> {
    const found = await this.metadata.exiftool.readRaw(absPath, { readArgs: VIDEO_TAGS.map((t) => `-${t}`) });
    const tag = VIDEO_TAGS.find((t) => (found as Record<string, unknown>)[t] != null);
    if (!tag) return null;
    await mkdir(this.dir, { recursive: true });
    const tmp = await mkdtemp(join(this.dir, 'part-'));
    try {
      const part = join(tmp, 'clip.mp4');
      await this.metadata.exiftool.extractBinaryTag(tag, absPath, part);
      await rename(part, out);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
    await this.prune();
    return out;
  }

  private async prune(): Promise<void> {
    const names = (await readdir(this.dir)).filter((n) => n.endsWith('.mp4'));
    if (names.length <= KEEP) return;
    const files = await Promise.all(
      names.map(async (n) => ({ path: join(this.dir, n), at: await stat(join(this.dir, n)).then((s) => s.mtimeMs, () => 0) })),
    );
    files.sort((a, b) => b.at - a.at);
    for (const f of files.slice(KEEP)) await rm(f.path, { force: true });
  }
}
