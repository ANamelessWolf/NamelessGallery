import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { FEED_PERIODS } from './feed-period.js';
import { FeedService } from './feed.service.js';

const feedQuerySchema = z.object({
  /** Session seed; the response echoes the one used. Same seed + cursor = same page. */
  seed: z.string().max(64).optional(),
  cursor: z.string().max(2000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  /** Only photos of this week / month (any year) or this year. Start a new seed when it changes. */
  period: z.enum(FEED_PERIODS).optional(),
});

@Controller('feed')
export class FeedController {
  constructor(private readonly feed: FeedService) {}

  @Get()
  page(@Query({ schema: feedQuerySchema }) query: z.infer<typeof feedQuerySchema>) {
    return this.feed.page(query);
  }
}
