import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Media } from '../database/schemas/media.schema.js';
import { LibraryService } from '../library/library.service.js';
import { ThumbsService } from '../thumbs/thumbs.service.js';

/** Thumbnail / transcode work for one media item. Used by the worker and the CLI. */
@Injectable()
export class MediaProcessingService {
  private readonly logger = new Logger(MediaProcessingService.name);

  constructor(
    @InjectModel(Media.name) private readonly media: Model<Media>,
    private readonly library: LibraryService,
    private readonly thumbs: ThumbsService,
  ) {}

  async generateThumbs(mediaId: string, force = false): Promise<'generated' | 'cached' | 'skipped' | 'failed'> {
    const doc = await this.media.findById(mediaId).lean();
    if (!doc || doc.missing) return 'skipped';
    try {
      if (force || !(await this.thumbs.hasThumbs(doc.hash))) {
        await this.thumbs.generate({
          absPath: this.library.absPath(doc.root, doc.path),
          hash: doc.hash,
          type: doc.type,
          durationSec: doc.durationSec,
        });
        await this.media.updateOne({ _id: doc._id, hash: doc.hash }, { $set: { thumbsReady: true, thumbError: null } });
        return 'generated';
      }
      await this.media.updateOne({ _id: doc._id, hash: doc.hash }, { $set: { thumbsReady: true, thumbError: null } });
      return 'cached';
    } catch (err) {
      const message = (err as Error).message.slice(0, 500);
      this.logger.warn(`Thumbnails failed for ${doc.root}/${doc.path}: ${message}`);
      await this.media.updateOne({ _id: doc._id }, { $set: { thumbsReady: false, thumbError: message } });
      return 'failed';
    }
  }

  async transcode(mediaId: string): Promise<void> {
    const doc = await this.media.findById(mediaId).lean();
    if (!doc || doc.type !== 'video' || doc.missing) return;
    await this.thumbs.transcode({ absPath: this.library.absPath(doc.root, doc.path), hash: doc.hash });
    await this.media.updateOne({ _id: doc._id, hash: doc.hash }, { $set: { transcodeReady: true } });
  }
}
