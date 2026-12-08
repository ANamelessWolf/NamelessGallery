import { Injectable } from '@nestjs/common';
import { constants } from 'node:fs';
import { copyFile, link, mkdtemp, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import sharp from 'sharp';
import { isHeic } from '../common/media-types.js';
import { uniquePath } from '../common/safe-fs.js';
import { MetadataService } from '../metadata/metadata.service.js';
import { ThumbsService } from '../thumbs/thumbs.service.js';
import { cropPixels, orientedSize, outputSize, type EditRequest } from './edit-geometry.js';

const JPEG_QUALITY = 92;

/**
 * Crops / resizes a photo into a new JPEG next to it, keeping its metadata:
 *
 * 1. Decode (HEIC through libheif), bake the EXIF orientation, crop, resize
 *    (never upscaling) and encode with sharp.
 * 2. Copy every tag from the original with ExifTool, then fix what changed:
 *    Orientation = 1, the EXIF dimensions and the embedded thumbnail.
 *    Motion photo tags are dropped: the copy is a still photo.
 * 3. Publish under a free name (never overwriting).
 */
@Injectable()
export class PhotoEditorService {
  constructor(
    private readonly metadata: MetadataService,
    private readonly thumbs: ThumbsService,
  ) {}

  async render(source: string, target: string, edit: EditRequest): Promise<{ path: string; width: number; height: number }> {
    const tmp = await mkdtemp(join(tmpdir(), 'ng-edit-'));
    try {
      let input = source;
      if (isHeic(source)) {
        input = join(tmp, 'decoded.jpg');
        await this.thumbs.decodeHeic(source, input);
      }
      const meta = await sharp(input, { failOn: 'none', limitInputPixels: false }).metadata();
      if (!meta.width || !meta.height) throw new Error('Could not read the image size');
      const oriented = orientedSize(meta.width, meta.height, meta.orientation);
      const rect = cropPixels(oriented.width, oriented.height, edit.crop);
      const size = outputSize(rect.width, rect.height, edit.resize);

      const out = join(tmp, 'edit.jpg');
      let pipeline = sharp(input, { failOn: 'none', limitInputPixels: false }).rotate().extract(rect);
      if (size.width !== rect.width || size.height !== rect.height) {
        pipeline = pipeline.resize(size.width, size.height, { fit: 'fill', kernel: 'lanczos3' });
      }
      await pipeline.keepIccProfile().jpeg({ quality: JPEG_QUALITY, chromaSubsampling: '4:4:4', mozjpeg: true }).toFile(out);

      const thumb = join(tmp, 'thumb.jpg');
      await sharp(out).resize(160, 160, { fit: 'inside' }).jpeg({ quality: 80 }).toFile(thumb);

      // Copy every tag from the original, then correct the ones the edit changed.
      await this.metadata.exiftool.write(out, {}, { writeArgs: ['-tagsFromFile', source, '-all:all', '-overwrite_original'] });
      await this.metadata.exiftool.write(
        out,
        {
          Orientation: 1,
          ExifImageWidth: size.width,
          ExifImageHeight: size.height,
          'XMP-GCamera:all': null,
          'XMP-Container:all': null,
          'XMP-GContainer:all': null,
          'MotionPhoto': null,
          'MicroVideo': null,
          'MicroVideoOffset': null,
        } as never,
        { writeArgs: ['-n', `-ThumbnailImage<=${thumb}`, '-overwrite_original'] },
      );

      const published = await publish(out, target);
      return { path: published, width: size.width, height: size.height };
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }
}

/**
 * Places `file` at `target` or the next free " (n)" name, never replacing an
 * existing file: a hard link fails if the name exists; across volumes, an
 * exclusive copy does the same.
 */
async function publish(file: string, target: string): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const free = await uniquePath(target);
    try {
      await link(file, free);
      await unlink(file).catch(() => undefined);
      return free;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EEXIST') continue;
      if (!['EXDEV', 'EPERM', 'ENOTSUP', 'ENOSYS', 'EINVAL'].includes(code ?? '')) throw err;
    }
    try {
      await copyFile(file, free, constants.COPYFILE_EXCL);
      return free;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw err;
    }
  }
  throw new Error(`Could not find a free name for ${basename(target)} in ${dirname(target)}`);
}
