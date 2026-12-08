import { Module } from '@nestjs/common';
import { CoreModule } from './core.module.js';
import { LibraryProcessor } from './jobs/library.processor.js';
import { MediaProcessingService } from './jobs/media-processing.service.js';
import { ThumbsProcessor } from './jobs/thumbs.processor.js';
import { ScannerService } from './library/scanner.service.js';
import { MetadataModule } from './metadata/metadata.module.js';

/** Services that read media files and generate derived data (no processors). */
@Module({
  imports: [CoreModule, MetadataModule],
  providers: [ScannerService, MediaProcessingService],
  exports: [ScannerService, MediaProcessingService],
})
export class WorkerCoreModule {}

/** The worker process: BullMQ processors on top of the worker core. */
@Module({
  imports: [WorkerCoreModule],
  providers: [LibraryProcessor, ThumbsProcessor],
})
export class WorkerModule {}
