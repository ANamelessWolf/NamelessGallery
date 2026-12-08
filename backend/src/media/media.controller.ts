import { Controller, Get, NotFoundException, Param, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { mimeTypeOf } from '../common/media-types.js';
import { exists } from '../common/safe-fs.js';
import { LibraryService } from '../library/library.service.js';
import { JobsService } from '../queue/jobs.service.js';
import { closestThumbSize, ThumbsService } from '../thumbs/thumbs.service.js';
import { sendFile } from './file-streaming.js';
import { mediaQuerySchema, type MediaQuery } from './media-query.js';
import { MediaService } from './media.service.js';

const IMMUTABLE = 'private, max-age=31536000, immutable';

@Controller('media')
export class MediaController {
  constructor(
    private readonly media: MediaService,
    private readonly library: LibraryService,
    private readonly thumbs: ThumbsService,
    private readonly jobs: JobsService,
  ) {}

  @Get()
  search(@Query({ schema: mediaQuerySchema }) query: MediaQuery) {
    return this.media.search(query);
  }

  @Get('tags')
  tags() {
    return this.media.listTags();
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.media.get(id);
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

  /** Original file (or its H.264 copy with ?variant=h264). Supports Range for video seeking. */
  @Get(':id/file')
  async file(
    @Param('id') id: string,
    @Query('variant', { schema: z.enum(['original', 'h264']).optional() }) variant: 'original' | 'h264' | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const doc = await this.media.findDoc(id);
    if (doc.missing) throw new NotFoundException('File is missing from disk');
    if (variant === 'h264') {
      const path = this.thumbs.transcodePath(doc.hash);
      if (!(await exists(path))) {
        await this.jobs.enqueueTranscode(id);
        throw new NotFoundException('Transcoded copy not ready yet');
      }
      await sendFile(req, res, path, { contentType: 'video/mp4', cacheControl: IMMUTABLE });
      return;
    }
    if (doc.needsTranscode && !doc.transcodeReady) await this.jobs.enqueueTranscode(id);
    const abs = this.library.absPath(doc.root, doc.path);
    await sendFile(req, res, abs, { contentType: mimeTypeOf(abs), cacheControl: 'private, max-age=3600', downloadName: doc.name });
  }
}
