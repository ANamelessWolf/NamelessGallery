import { Injectable } from '@nestjs/common';
import { copyFile, mkdtemp, rename, rm, stat, unlink, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import sharp from 'sharp';
import { hashFile } from '../common/hash.js';
import { safeCopy } from '../common/safe-fs.js';
import { MetadataService } from '../metadata/metadata.service.js';
import { ThumbsService } from '../thumbs/thumbs.service.js';

interface Frame {
  /** Pixels as stored, before applying the orientation. */
  width: number;
  height: number;
  /** EXIF orientation, 1-8. */
  orientation: number;
}

const turned = (o: number) => o >= 5 && o <= 8;

/**
 * Orientation the edited photo must have. Its own is right, since editors
 * turn the pixels; but some drop the tag and leave the pixels as they were:
 * then the photo only has the original's proportions with the original's tag.
 */
export function orientationFor(original: Frame, edited: Frame): number {
  const ratio = (f: Frame, o: number) => (turned(o) ? f.height / f.width : f.width / f.height);
  const near = (a: number, b: number) => Math.abs(Math.log(a / b)) < 0.05;
  const shown = ratio(original, original.orientation);
  if (!near(ratio(edited, edited.orientation), shown) && near(ratio(edited, original.orientation), shown)) return original.orientation;
  return edited.orientation;
}

/**
 * Gives an edited version of a photo (sharpened, enhanced...) the information
 * of the original. Only metadata changes: the pixels, the color profile and
 * the editor's content credentials (C2PA, "made with AI") are left alone.
 */
@Injectable()
export class MetadataCopyService {
  constructor(
    private readonly metadata: MetadataService,
    private readonly thumbs: ThumbsService,
  ) {}

  /**
   * Works on a temporary copy, checks it, copies the untouched file to
   * `backup` and only then replaces it. Returns where the backup is
   * and whether the photo is now shown turned (its thumbnails are no longer right).
   */
  async apply(source: string, target: string, backup: string): Promise<{ backup: string; turned: boolean }> {
    const before = await hashFile(target);
    const dir = await mkdtemp(join(tmpdir(), 'ng-meta-'));
    try {
      const work = join(dir, basename(target));
      await copyFile(target, work);
      const frames = await Promise.all([this.frame(source, dir), this.frame(target, dir)]);
      const orientation = orientationFor(frames[0], frames[1]);

      const write = (tags: object, args: string[]) => this.metadata.exiftool.write(work, tags as never, { writeArgs: [...args, '-overwrite_original'] });
      await write({}, ['-EXIF:all=', '-XMP:all=', '-IPTC:all=']);
      await write({}, ['-tagsFromFile', source, '-all:all']);

      const thumb = join(dir, 'embedded.jpg');
      await sharp(await this.thumbs.decodable(target, dir), { failOn: 'none', limitInputPixels: false })
        .resize(160, 160, { fit: 'inside' })
        .jpeg({ quality: 80 })
        .toFile(thumb);
      await write(
        {
          Orientation: orientation,
          ExifImageWidth: frames[1].width,
          ExifImageHeight: frames[1].height,
          // They describe the original's file: its video and its HDR layer.
          'XMP-GCamera:all': null,
          'XMP-Container:all': null,
          'XMP-GContainer:all': null,
          'XMP-hdrgm:all': null,
          MotionPhoto: null,
          MicroVideo: null,
          MicroVideoOffset: null,
        },
        ['-n', ...(/\.jpe?g$/i.test(target) ? [`-ThumbnailImage<=${thumb}`] : [])],
      );
      await this.checkPixels(target, work, dir);

      const own = await stat(target);
      const kept = await safeCopy(target, backup, before);
      await utimes(kept, own.atime, own.mtime);
      await this.replace(work, target, await stat(source));
      return { backup: kept, turned: orientation !== frames[1].orientation };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** Puts the untouched file back and removes it from the trash. */
  async restore(backup: string, target: string): Promise<void> {
    await this.replace(backup, target, await stat(backup));
    await unlink(backup);
  }

  /**
   * Replaces `target` in one step with a verified copy of `from`. A new file,
   * because Docker does not let the app write over the ones Windows created nor
   * set their dates; and never moving `target` away first, because Docker's
   * Windows folders can then show the new content in the moved file.
   */
  private async replace(from: string, target: string, times: { atime: Date; mtime: Date }): Promise<void> {
    const part = await safeCopy(from, `${target}.part`);
    try {
      await utimes(part, times.atime, times.mtime);
      await rename(part, target);
    } catch (err) {
      await rm(part, { force: true });
      throw err;
    }
  }

  private async frame(path: string, dir: string): Promise<Frame> {
    const meta = await sharp(await this.thumbs.decodable(path, dir), { failOn: 'none', limitInputPixels: false }).metadata();
    if (!meta.width || !meta.height) throw new Error(`Could not read the size of ${basename(path)}`);
    return { width: meta.width, height: meta.height, orientation: meta.orientation ?? 1 };
  }

  private async checkPixels(a: string, b: string, dir: string): Promise<void> {
    const pixels = async (path: string) =>
      sharp(await this.thumbs.decodable(path, dir), { failOn: 'none', limitInputPixels: false }).raw().toBuffer();
    if (!(await pixels(a)).equals(await pixels(b))) throw new Error('Writing the metadata changed the picture; nothing was saved');
  }
}
