import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { JobsService } from './jobs.service.js';
import { LIBRARY_QUEUE, OPERATIONS_QUEUE, THUMBS_QUEUE } from './queue.constants.js';

const queues = BullModule.registerQueue(
  { name: LIBRARY_QUEUE },
  { name: THUMBS_QUEUE },
  { name: OPERATIONS_QUEUE },
);

@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        connection: { host: config.redis.host, port: config.redis.port },
        defaultJobOptions: {
          removeOnComplete: 1000,
          removeOnFail: 5000,
        },
      }),
    }),
    queues,
  ],
  providers: [JobsService],
  exports: [queues, JobsService],
})
export class QueueModule {}
