import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, type QueryFilter } from 'mongoose';
import { decodeCursor, encodeCursor } from '../common/cursor.js';
import { Media } from '../database/schemas/media.schema.js';
import { toMediaDto, type MediaDto } from '../media/media.dto.js';
import { MediaService } from '../media/media.service.js';
import { InjectConfig } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { LibraryService } from '../library/library.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { feedAlbumsFilter } from './feed-albums.js';
import { periodFilter, type FeedPeriod } from './feed-period.js';
import { bucketRange, nextFeedPage, type BucketQuery, type FeedCursor } from './feed.algorithm.js';

@Injectable()
export class FeedService {
  constructor(
    @InjectModel(Media.name) private readonly media: Model<Media>,
    private readonly mediaService: MediaService,
    private readonly settings: SettingsService,
    private readonly library: LibraryService,
    @InjectConfig() private readonly config: AppConfig,
  ) {}

  async page(input: { seed?: string; cursor?: string; limit: number; period?: FeedPeriod }): Promise<{
    mode: 'mixed' | 'chronological';
    period: FeedPeriod | null;
    seed: string;
    items: MediaDto[];
    nextCursor: string | null;
  }> {
    const settings = await this.settings.getUserSettings();
    const seed = input.seed || Math.random().toString(36).slice(2, 10);
    const period = input.period ?? null;
    const timeZone = this.config.timeZone || 'UTC';
    const albums = feedAlbumsFilter(settings.feedHiddenAlbums, this.library);

    if (settings.feedMode === 'chronological') {
      const periodOnly = period ? periodFilter(period, Date.now(), timeZone) : null;
      const both = [periodOnly, albums].filter((f): f is QueryFilter<Media> => !!f && Object.keys(f).length > 0);
      const extra = both.length ? { $and: both } : undefined;
      const page = await this.mediaService.search({ cursor: input.cursor, limit: input.limit, tags: [], tagMatch: 'all', person: [], character: [], bbox: undefined }, extra);
      return { mode: 'chronological', period, seed, ...page };
    }

    const cursor = decodeCursor<FeedCursor>(input.cursor);
    // The period is fixed for the whole session, like the bucket boundaries.
    const extra = period ? periodFilter(period, cursor?.now ?? Date.now(), timeZone) : null;
    const hidden = await this.settings.hiddenMediaFilter();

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
      return this.media
        .find({ $and: [filter, hidden, albums, ...(extra ? [extra] : [])] })
        .sort({ shuffleKey: 1, _id: 1 })
        .limit(limit)
        .lean();
    };

    const result = await nextFeedPage({
      seed,
      cursor,
      now: cursor?.now,
      limit: input.limit,
      weights: settings.feedWeights,
      query,
    });
    return {
      mode: 'mixed',
      period,
      seed,
      items: result.items.map(toMediaDto),
      nextCursor: result.cursor ? encodeCursor(result.cursor) : null,
    };
  }
}
