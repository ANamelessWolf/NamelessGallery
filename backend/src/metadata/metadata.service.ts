import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ExifTool } from 'exiftool-vendored';
import { InjectConfig } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import type { MediaType } from '../common/media-types.js';
import { exiftoolArgs } from './exiftool-config.js';
import { normalizeMetadata, type NormalizedMetadata, type RawTags } from './metadata.mapping.js';

/**
 * Single ExifTool process pool for the process. Reading never modifies files.
 * Place names come from ExifTool's bundled offline geolocation database.
 */
@Injectable()
export class MetadataService implements OnModuleDestroy {
  private readonly logger = new Logger(MetadataService.name);
  private readonly args = exiftoolArgs();
  readonly exiftool: ExifTool;

  constructor(@InjectConfig() config: AppConfig) {
    this.exiftool = new ExifTool({
      exiftoolArgs: this.args,
      maxProcs: Math.max(2, config.workerConcurrency),
      taskTimeoutMillis: 60_000,
      // QuickTime dates are UTC by spec.
      defaultVideosToUTC: true,
      backfillTimezones: true,
      inferTimezoneFromDatestamps: true,
      geolocation: true,
      ignoreZeroZeroLatLon: true,
    });
  }

  /**
   * ExifTool for writes into the library. Rewriting a large video in place
   * takes minutes, and a task that times out is abandoned while ExifTool keeps
   * writing: the step would read as failed with the file half rewritten.
   */
  readonly writer = new ExifTool({ exiftoolArgs: this.args, maxProcs: 1, taskTimeoutMillis: 30 * 60_000 });

  async readRaw(path: string): Promise<RawTags> {
    return (await this.exiftool.read(path)) as unknown as RawTags;
  }

  async read(path: string, ctx: { type: MediaType; fileName: string; mtime: Date }): Promise<NormalizedMetadata> {
    const raw = await this.readRaw(path);
    if (Array.isArray(raw.errors) && raw.errors.length) {
      this.logger.debug(`ExifTool warnings for ${path}: ${raw.errors.join('; ')}`);
    }
    return normalizeMetadata(raw, ctx);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.exiftool.end(), this.writer.end()]);
  }
}
