import { Module } from '@nestjs/common';
import { CoreModule } from './core.module.js';
import { LibraryProcessor } from './jobs/library.processor.js';
import { MediaProcessingService } from './jobs/media-processing.service.js';
import { ThumbsProcessor } from './jobs/thumbs.processor.js';
import { ScannerService } from './library/scanner.service.js';
import { MetadataModule } from './metadata/metadata.module.js';
import { OperationsProcessor } from './jobs/operations.processor.js';
import { OperationRunnerService } from './organize/operation-runner.service.js';
import { MetadataCopyService } from './organize/metadata-copy.service.js';
import { PhotoEditorService } from './organize/photo-editor.service.js';
import { OrganizeCoreModule } from './organize/organize.module.js';

/** Services that read media files and generate derived data (no processors). */
@Module({
  imports: [CoreModule, MetadataModule, OrganizeCoreModule],
  providers: [ScannerService, MediaProcessingService, OperationRunnerService, PhotoEditorService, MetadataCopyService],
  exports: [ScannerService, MediaProcessingService, OperationRunnerService, OrganizeCoreModule],
})
export class WorkerCoreModule {}

/** The worker process: BullMQ processors on top of the worker core. */
@Module({
  imports: [WorkerCoreModule],
  providers: [LibraryProcessor, ThumbsProcessor, OperationsProcessor],
})
export class WorkerModule {}
