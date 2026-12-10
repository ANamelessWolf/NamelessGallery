import { Injectable } from '@nestjs/common';
import { cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { InjectConfig } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { hashHex } from '../common/hash.js';
import { isHeic, isRaw } from '../common/media-types.js';
import { run } from '../common/process.js';
import { exists } from '../common/safe-fs.js';
import { MetadataService } from '../metadata/metadata.service.js';

/**
 * WebP thumbnails, keyed by content hash so they survive moves and are shared
 * by duplicates:
 *   320  phone portrait grid (3 columns)
 *   640  tablet landscape grid (5-6 columns) and web
 *   1600 viewer
 */
export const THUMB_SIZES = [320, 640, 1600] as const;
export type ThumbSize = (typeof THUMB_SIZES)[number];

export function closestThumbSize(requested: number | undefined): ThumbSize {
  if (!requested || !Number.isFinite(requested)) return 640;
  return THUMB_SIZES.find((s) => s >= requested) ?? 1600;
}

@Injectable()
export class ThumbsService {
  constructor(
    @InjectConfig() private readonly config: AppConfig,
    private readonly metadata: MetadataService,
  ) {}

  dirFor(hash: string): string {
    const hex = hashHex(hash);
    return join(this.config.thumbsDir, hex.slice(0, 2), hex);
  }

  thumbPath(hash: string, size: ThumbSize): string {
    return join(this.dirFor(hash), `${size}.webp`);
  }

  async hasThumbs(hash: string): Promise<boolean> {
    for (const size of THUMB_SIZES) if (!(await exists(this.thumbPath(hash, size)))) return false;
    return true;
  }

  /** Generates every size from an image or a video frame. */
  async generate(input: { absPath: string; hash: string; type: 'image' | 'video'; durationSec?: number | null }): Promise<void> {
    const dir = this.dirFor(input.hash);
    await mkdir(dir, { recursive: true });
    const tmp = await mkdtemp(join(tmpdir(), 'ng-thumb-'));
    try {
      let source = input.absPath;
      if (input.type === 'video') {
        source = join(tmp, 'poster.jpg');
        await this.extractPoster(input.absPath, source, input.durationSec ?? null);
      } else {
        source = await this.decodable(input.absPath, tmp);
      }
      const base = sharp(source, { failOn: 'none', limitInputPixels: false }).rotate();
      for (const size of [...THUMB_SIZES].reverse()) {
        const out = this.thumbPath(input.hash, size);
        const partial = `${out}.part`;
        await base
          .clone()
          .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: size >= 1600 ? 82 : 76 })
          .toFile(partial);
        await rename(partial, out);
      }
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }

  /** Grabs a representative frame (1 s in, or the first frame for short clips). */
  async extractPoster(videoPath: string, outJpg: string, durationSec: number | null): Promise<void> {
    const at = durationSec != null && durationSec < 2 ? 0 : 1;
    await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(at), '-i', videoPath, '-frames:v', '1', '-q:v', '3', outJpg], {
      timeoutMs: 120_000,
    });
    if (!(await exists(outJpg))) {
      await run('ffmpeg', ['-v', 'error', '-y', '-i', videoPath, '-frames:v', '1', '-q:v', '3', outJpg], { timeoutMs: 120_000 });
    }
  }

  /**
   * A file sharp can read for this image: the image itself, or a JPEG decoded
   * into `tmpDir` (HEIC through libheif, DNG from its embedded preview).
   */
  async decodable(absPath: string, tmpDir: string): Promise<string> {
    if (isHeic(absPath)) {
      const out = join(tmpDir, 'decoded.jpg');
      await this.decodeHeic(absPath, out);
      return out;
    }
    if (isRaw(absPath)) {
      const out = join(tmpDir, 'preview.jpg');
      await this.decodeRaw(absPath, out);
      return out;
    }
    return absPath;
  }

  /**
   * RAW -> its embedded JPEG preview (full size on Samsung DNGs), read with
   * ExifTool; sharp's libvips cannot decode the raw data. The preview carries
   * no orientation, so the RAW's is copied onto it.
   */
  async decodeRaw(input: string, outJpg: string): Promise<void> {
    let error: unknown = null;
    for (const tag of ['JpgFromRaw', 'PreviewImage'] as const) {
      try {
        await rm(outJpg, { force: true });
        await this.metadata.exiftool.extractBinaryTag(tag, input, outJpg);
        if (await exists(outJpg)) {
          error = null;
          break;
        }
      } catch (err) {
        error = err;
      }
    }
    if (!(await exists(outJpg))) {
      throw new Error(`No embedded preview in this RAW file${error ? `: ${(error as Error).message}` : ''}`);
    }
    await this.metadata.exiftool.write(outJpg, {}, { writeArgs: ['-tagsFromFile', input, '-Orientation', '-overwrite_original'] });
  }

  /** HEIC -> JPEG with libheif (sharp's prebuilt binaries cannot decode HEVC). */
  async decodeHeic(input: string, outJpg: string): Promise<void> {
    try {
      await run('heif-dec', ['-q', '95', input, outJpg], { timeoutMs: 120_000 });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      await run('heif-convert', ['-q', '95', input, outJpg], { timeoutMs: 120_000 });
    }
  }

  /**
   * Reuses the thumbnails of `oldHash` for `newHash` (a metadata write changes
   * the hash but not the pixels). Returns false when there was nothing to copy.
   */
  async adopt(oldHash: string, newHash: string): Promise<{ thumbs: boolean }> {
    if (oldHash === newHash) return { thumbs: await this.hasThumbs(newHash) };
    const from = this.dirFor(oldHash);
    if (!(await exists(from))) return { thumbs: false };
    const to = this.dirFor(newHash);
    await mkdir(to, { recursive: true });
    // Only thumbnails: browser copies of videos (h264.mp4) are no longer made or kept.
    await cp(from, to, { recursive: true, force: false, errorOnExist: false, filter: (src) => !src.endsWith('h264.mp4') });
    return { thumbs: await this.hasThumbs(newHash) };
  }

  async removeFor(hash: string): Promise<void> {
    await rm(this.dirFor(hash), { recursive: true, force: true });
  }
}
