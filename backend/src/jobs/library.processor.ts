import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { InjectConfig } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { ScannerService } from '../library/scanner.service.js';
import { SourcesService } from '../organize/sources.service.js';
import { JobsService } from '../queue/jobs.service.js';
import { JOB_SCAN, JOB_SCAN_SCHEDULE, LIBRARY_QUEUE, type ScanJobData } from '../queue/queue.constants.js';

/** Runs library scans: on demand ("Sync") and on a timer. */
@Processor(LIBRARY_QUEUE, { concurrency: 1, lockDuration: 10 * 60_000 })
export class LibraryProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(LibraryProcessor.name);

  constructor(
    private readonly scanner: ScannerService,
    private readonly jobs: JobsService,
    private readonly sources: SourcesService,
    @InjectQueue(LIBRARY_QUEUE) private readonly queue: Queue,
    @InjectConfig() private readonly config: AppConfig,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.scanIntervalMinutes > 0) {
      await this.queue.upsertJobScheduler(
        JOB_SCAN_SCHEDULE,
        { every: this.config.scanIntervalMinutes * 60_000 },
        { name: JOB_SCAN_SCHEDULE, data: { reason: 'schedule' } satisfies ScanJobData },
      );
      this.logger.log(`Periodic scan every ${this.config.scanIntervalMinutes} min`);
    } else {
      await this.queue.removeJobScheduler(JOB_SCAN_SCHEDULE);
    }
    // An existing scheduler keeps its old timing after a restart, so always
    // scan on startup (the queue runs one scan at a time).
    await this.jobs.enqueueScan({ reason: 'startup' });
  }

  async process(job: Job<ScanJobData>): Promise<unknown> {
    if (job.name !== JOB_SCAN && job.name !== JOB_SCAN_SCHEDULE) return null;
    this.logger.log(`Scan started (${job.data.reason ?? 'manual'})`);
    const report = await this.scanner.scan({
      roots: job.data.roots,
      force: job.data.force,
      onProgress: (p) => job.updateProgress(p),
    });
    await this.jobs.enqueueThumbs(report.needThumbs);
    const imports = await this.sources.autoImport().catch((err: Error) => {
      this.logger.warn(`Auto-import failed: ${err.message}`);
      return [];
    });
    return { counts: report.counts, needThumbs: report.needThumbs.length, autoImports: imports };
  }
}
