import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, type QueryFilter } from 'mongoose';
import { decodeCursor, encodeCursor } from '../common/cursor.js';
import { Media } from '../database/schemas/media.schema.js';
import { toMediaDto, type MediaDto } from '../media/media.dto.js';
import { MediaService } from '../media/media.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { bucketRange, nextFeedPage, type BucketQuery, type FeedCursor } from './feed.algorithm.js';

@Injectable()
export class FeedService {
  constructor(
    @InjectModel(Media.name) private readonly media: Model<Media>,
    private readonly mediaService: MediaService,
    private readonly settings: SettingsService,
  ) {}

  async page(input: { seed?: string; cursor?: string; limit: number }): Promise<{
    mode: 'mixed' | 'chronological';
    seed: string;
    items: MediaDto[];
    nextCursor: string | null;
  }> {
    const settings = await this.settings.getUserSettings();
    const seed = input.seed || Math.random().toString(36).slice(2, 10);

    if (settings.feedMode === 'chronological') {
      const page = await this.mediaService.search({ cursor: input.cursor, limit: input.limit, tags: [], person: [], bbox: undefined });
      return { mode: 'chronological', seed, ...page };
    }

    const query: BucketQuery<Media & { _id: unknown }> = async (bucket, range, limit, now) => {
      const { from, to } = bucketRange(bucket, now);
      const takenAt: Record<string, Date> = {};
      if (from) takenAt.$gte = from;
      if (to) takenAt.$lt = to;
      const key: Record<string, number> = {};
      if (range.gte != null) key.$gte = range.gte;
      if (range.gt != null) key.$gt = range.gt;
      if (range.lt != null) key.$lt = range.lt;
      const filter: QueryFilter<Media> = { missing: false, shuffleKey: key };
      // Items without a date belong to "older".
      if (bucket === 'older') filter.$or = [{ takenAt }, { takenAt: null }];
      else filter.takenAt = takenAt;
      return this.media.find(filter).sort({ shuffleKey: 1, _id: 1 }).limit(limit).lean();
    };

    const result = await nextFeedPage({
      seed,
      cursor: decodeCursor<FeedCursor>(input.cursor),
      limit: input.limit,
      weights: settings.feedWeights,
      query,
    });
    return {
      mode: 'mixed',
      seed,
      items: result.items.map(toMediaDto),
      nextCursor: result.cursor ? encodeCursor(result.cursor) : null,
    };
  }
}
