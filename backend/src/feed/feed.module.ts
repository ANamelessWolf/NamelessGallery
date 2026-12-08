import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { FeedController } from './feed.controller.js';
import { FeedService } from './feed.service.js';

@Module({
  imports: [MediaModule],
  controllers: [FeedController],
  providers: [FeedService],
})
export class FeedModule {}
