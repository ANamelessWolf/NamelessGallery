import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Queue } from 'bullmq';
import {
  JOB_RUN_OPERATION,
  JOB_SCAN,
  JOB_THUMBS,
  JOB_TRANSCODE,
  LIBRARY_QUEUE,
  OPERATIONS_QUEUE,
  THUMBS_QUEUE,
  type OperationJobData,
  type ScanJobData,
  type ThumbsJobData,
} from './queue.constants.js';

/** Enqueues background work. Used by the API and by the worker itself. */
@Injectable()
export class JobsService {
  constructor(
    @InjectQueue(LIBRARY_QUEUE) private readonly libraryQueue: Queue,
    @InjectQueue(THUMBS_QUEUE) private readonly thumbsQueue: Queue,
    @InjectQueue(OPERATIONS_QUEUE) private readonly operationsQueue: Queue,
  ) {}

  /** One scan at a time: a fixed job id dedupes repeated "Sync" clicks. */
  async enqueueScan(data: ScanJobData = {}): Promise<{ jobId: string; alreadyQueued: boolean }> {
    const jobId = 'scan';
    const existing = await this.libraryQueue.getJob(jobId);
    if (existing && ['waiting', 'active', 'delayed'].includes(await existing.getState())) {
      return { jobId, alreadyQueued: true };
    }
    if (existing) await existing.remove().catch(() => undefined);
    await this.libraryQueue.add(JOB_SCAN, data, { jobId, removeOnComplete: true, removeOnFail: true });
    return { jobId, alreadyQueued: false };
  }

  async scanStatus(): Promise<{ state: string; progress: unknown } | null> {
    const job = await this.libraryQueue.getJob('scan');
    if (!job) return null;
    return { state: await job.getState(), progress: job.progress };
  }

  async enqueueThumbs(mediaIds: string[], options: { force?: boolean; priority?: number } = {}): Promise<void> {
    if (!mediaIds.length) return;
    await this.thumbsQueue.addBulk(
      mediaIds.map((mediaId) => ({
        name: JOB_THUMBS,
        data: { mediaId, force: options.force } satisfies ThumbsJobData,
        opts: {
          jobId: `thumbs-${mediaId}${options.force ? `-${Date.now()}` : ''}`,
          attempts: 2,
          backoff: { type: 'exponential', delay: 5000 },
          priority: options.priority,
        },
      })),
    );
  }

  async enqueueTranscode(mediaId: string): Promise<void> {
    await this.thumbsQueue.add(
      JOB_TRANSCODE,
      { mediaId } satisfies ThumbsJobData,
      { jobId: `transcode-${mediaId}`, attempts: 1, priority: 10 },
    );
  }

  async enqueueOperation(operationId: string): Promise<void> {
    await this.operationsQueue.add(JOB_RUN_OPERATION, { operationId } satisfies OperationJobData, {
      jobId: `op-${operationId}`,
      attempts: 1,
    });
  }

  async queueCounts() {
    const [library, thumbs, operations] = await Promise.all([
      this.libraryQueue.getJobCounts('waiting', 'active', 'failed', 'delayed'),
      this.thumbsQueue.getJobCounts('waiting', 'active', 'failed', 'delayed', 'prioritized'),
      this.operationsQueue.getJobCounts('waiting', 'active', 'failed'),
    ]);
    return { library, thumbs, operations };
  }
}
