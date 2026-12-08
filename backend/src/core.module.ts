import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { LibraryModule } from './library/library.module.js';
import { QueueModule } from './queue/queue.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { ThumbsModule } from './thumbs/thumbs.module.js';

/** Infrastructure shared by the api, the worker and the CLI. */
@Module({
  imports: [AppConfigModule, DatabaseModule, QueueModule, SettingsModule, LibraryModule, ThumbsModule],
})
export class CoreModule {}
