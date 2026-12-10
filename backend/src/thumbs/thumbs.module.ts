import { Global, Module } from '@nestjs/common';
import { ThumbsService } from './thumbs.service.js';

@Global()
@Module({
  providers: [ThumbsService],
  exports: [ThumbsService],
})
export class ThumbsModule {}
