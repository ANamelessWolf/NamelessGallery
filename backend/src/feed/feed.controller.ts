import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { FeedService } from './feed.service.js';

const feedQuerySchema = z.object({
  /** Session seed; the response echoes the one used. Same seed + cursor = same page. */
  seed: z.string().max(64).optional(),
  cursor: z.string().max(2000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

@Controller('feed')
export class FeedController {
  constructor(private readonly feed: FeedService) {}

  @Get()
  page(@Query({ schema: feedQuerySchema }) query: z.infer<typeof feedQuerySchema>) {
    return this.feed.page(query);
  }
}
