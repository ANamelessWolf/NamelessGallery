import { type OnApplicationBootstrap } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { OperationRunnerService } from '../organize/operation-runner.service.js';
import { JOB_RUN_OPERATION, OPERATIONS_QUEUE, type OperationJobData } from '../queue/queue.constants.js';

/** Write operations, strictly one at a time. */
@Processor(OPERATIONS_QUEUE, { concurrency: 1, lockDuration: 30 * 60_000 })
export class OperationsProcessor extends WorkerHost implements OnApplicationBootstrap {
  constructor(private readonly runner: OperationRunnerService) {
    super();
  }

  /** One worker runs operations: any still running at startup was cut off. */
  async onApplicationBootstrap(): Promise<void> {
    await this.runner.recoverInterrupted();
  }

  async process(job: Job<OperationJobData>): Promise<unknown> {
    if (job.name !== JOB_RUN_OPERATION) return null;
    return this.runner.run(job.data.operationId);
  }
}
