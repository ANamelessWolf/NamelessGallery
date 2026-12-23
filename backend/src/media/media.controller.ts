import { Controller, Get, NotFoundException, Param, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { mimeTypeOf } from '../common/media-types.js';
import { exists } from '../common/safe-fs.js';
import { LibraryService } from '../library/library.service.js';
import { MetadataService } from '../metadata/metadata.service.js';
import { JobsService } from '../queue/jobs.service.js';
import { closestThumbSize, ThumbsService } from '../thumbs/thumbs.service.js';
import { exifTable } from './exif-table.js';
import { sendFile } from './file-streaming.js';
import { mediaQuerySchema, type MediaQuery } from './media-query.js';
import { MotionVideoService } from './motion-video.service.js';
import { MediaService } from './media.service.js';

const IMMUTABLE = 'private, max-age=31536000, immutable';

@Controller('media')
export class MediaController {
  constructor(
    private readonly media: MediaService,
    private readonly library: LibraryService,
    private readonly thumbs: ThumbsService,
    private readonly jobs: JobsService,
    private readonly metadata: MetadataService,
    private readonly motionVideo: MotionVideoService,
  ) {}

  @Get()
  search(@Query({ schema: mediaQuerySchema }) query: MediaQuery) {
    return this.media.search(query);
  }

  /** Counters for the search page: same filters as the search. */
  @Get('stats')
  stats(@Query({ schema: mediaQuerySchema }) query: MediaQuery) {
    return this.media.stats(query);
  }

  @Get('tags')
  tags() {
    return this.media.listTags();
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.media.get(id);
  }

  /** Other files with the same content; `original: true` marks the one copies are compared to. */
  @Get(':id/copies')
  copies(@Param('id') id: string) {
    return this.media.copies(id);
  }

  /** Other versions of the same picture; `original: true` marks the best one. */
  @Get(':id/similar')
  similar(@Param('id') id: string) {
    return this.media.similar(id);
  }

  /** Every metadata tag ExifTool reads from the file, as property / value rows. Read only. */
  @Get(':id/exif')
  async exif(@Param('id') id: string) {
    const doc = await this.media.findDoc(id);
    if (doc.missing) throw new NotFoundException('File is missing from disk');
    const raw = await this.metadata.readRaw(this.library.absPath(doc.root, doc.path));
    return { items: exifTable(raw) };
  }

  @Get(':id/thumb')
  async thumb(
    @Param('id') id: string,
    @Query('size', { schema: z.coerce.number().int().positive().optional() }) size: number | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const doc = await this.media.findDoc(id);
    const path = this.thumbs.thumbPath(doc.hash, closestThumbSize(size));
    if (!(await exists(path))) {
      if (!doc.thumbError) await this.jobs.enqueueThumbs([id], { priority: 1 });
      throw new NotFoundException('Thumbnail not ready');
    }
    await sendFile(req, res, path, { contentType: 'image/webp', cacheControl: IMMUTABLE });
  }

  /** The short video inside a motion photo. Supports Range. The photo is only read. */
  @Get(':id/motion')
  async motion(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    const doc = await this.media.findDoc(id);
    if (doc.missing) throw new NotFoundException('File is missing from disk');
    if (!doc.motionPhoto) throw new NotFoundException('Not a motion photo');
    const clip = await this.motionVideo.extract(this.library.absPath(doc.root, doc.path), doc.hash);
    if (!clip) throw new NotFoundException('This photo has no video inside');
    await sendFile(req, res, clip, {
      contentType: 'video/mp4',
      cacheControl: 'private, max-age=3600',
      downloadName: doc.name.replace(/\.[^.]+$/, '') + '.mp4',
    });
  }

  /** Original file. Supports Range for video seeking. No converted copies are made. */
  @Get(':id/file')
  async file(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    const doc = await this.media.findDoc(id);
    if (doc.missing) throw new NotFoundException('File is missing from disk');
    const abs = this.library.absPath(doc.root, doc.path);
    await sendFile(req, res, abs, { contentType: mimeTypeOf(abs), cacheControl: 'private, max-age=3600', downloadName: doc.name });
  }
}
