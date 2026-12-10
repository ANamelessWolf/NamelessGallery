import { Global, Module } from '@nestjs/common';
import { MetadataModule } from '../metadata/metadata.module.js';
import { ThumbsService } from './thumbs.service.js';

@Global()
@Module({
  // ThumbsService decodes DNG previews with ExifTool; the API needs it too.
  imports: [MetadataModule],
  providers: [ThumbsService],
  exports: [ThumbsService],
})
export class ThumbsModule {}
