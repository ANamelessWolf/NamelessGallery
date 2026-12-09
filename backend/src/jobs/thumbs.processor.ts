import { Processor, WorkerHost } from '@nestjs/bullmq';
import { OnModuleInit } from '@nestjs/common';
import { Job } from 'bullmq';
import { InjectConfig } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { JOB_THUMBS, JOB_TRANSCODE, THUMBS_QUEUE, type ThumbsJobData } from '../queue/queue.constants.js';
import { MediaProcessingService } from './media-processing.service.js';

@Processor(THUMBS_QUEUE, { lockDuration: 30 * 60_000 })
export class ThumbsProcessor extends WorkerHost implements OnModuleInit {
  constructor(
    private readonly processing: MediaProcessingService,
    @InjectConfig() private readonly config: AppConfig,
  ) {
    super();
  }

  onModuleInit(): void {
    this.worker.concurrency = this.config.workerConcurrency;
  }

  async process(job: Job<ThumbsJobData>): Promise<unknown> {
    switch (job.name) {
      case JOB_THUMBS:
        return this.processing.generateThumbs(job.data.mediaId, job.data.force);
      case JOB_TRANSCODE:
        // Browser copies of HEVC videos are no longer made; drops jobs queued by older versions.
        return null;
      default:
        return null;
    }
  }
}
