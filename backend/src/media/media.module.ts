import { Module } from '@nestjs/common';
import { MediaController } from './media.controller.js';
import { MotionVideoService } from './motion-video.service.js';
import { MediaService } from './media.service.js';

@Module({
  controllers: [MediaController],
  providers: [MediaService, MotionVideoService],
  exports: [MediaService],
})
export class MediaModule {}
