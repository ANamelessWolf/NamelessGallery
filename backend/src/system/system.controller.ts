import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { z } from 'zod';
import { Public } from '../auth/auth.guard.js';
import { InjectConfig } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { Media } from '../database/schemas/media.schema.js';
import { LibraryService } from '../library/library.service.js';
import { JobsService } from '../queue/jobs.service.js';
import { feedWeightsSchema, SettingsService } from '../settings/settings.service.js';

const SCAN_REPORT_KEY = 'lastScanReport';

const scanSchema = z.object({
  force: z.boolean().optional(),
  roots: z.array(z.string()).optional(),
});

const settingsPatchSchema = z
  .object({
    feedMode: z.enum(['mixed', 'chronological']),
    feedWeights: feedWeightsSchema,
    showNsfw: z.boolean(),
    showPrivate: z.boolean(),
    feedHiddenAlbums: z.array(z.string().trim().min(1).max(200)).max(500),
  })
  .partial();

@Controller()
export class SystemController {
  constructor(
    @InjectModel(Media.name) private readonly media: Model<Media>,
    private readonly jobs: JobsService,
    private readonly library: LibraryService,
    private readonly settings: SettingsService,
    @InjectConfig() private readonly config: AppConfig,
  ) {}

  @Public()
  @Get('health')
  health() {
    return { ok: true };
  }

  /** The "Sync" button: Windows folders emit no change events inside Docker. */
  @Post('library/scan')
  @HttpCode(202)
  scan(@Body({ schema: scanSchema }) body: z.infer<typeof scanSchema>) {
    return this.jobs.enqueueScan({ ...body, reason: 'manual' });
  }

  @Get('library/status')
  async status() {
    const [total, missing, pendingThumbs, thumbErrors, tooDeep, scan, queues, report] = await Promise.all([
      this.media.countDocuments({ missing: false }),
      this.media.countDocuments({ missing: true }),
      this.media.countDocuments({ missing: false, thumbsReady: false, thumbError: null }),
      this.media.countDocuments({ missing: false, thumbError: { $ne: null } }),
      this.media.countDocuments({ missing: false, tooDeep: true }),
      this.jobs.scanStatus(),
      this.jobs.queueCounts(),
      this.settings.get(SCAN_REPORT_KEY),
    ]);
    return {
      mediaMode: this.library.writable ? 'rw' : 'ro',
      roots: Object.keys(this.library.roots),
      libraryRoot: this.library.libraryRoot,
      publicUrls: this.config.publicUrls,
      counts: { total, missing, pendingThumbs, thumbErrors, tooDeep },
      scan,
      queues,
      lastScan: report,
    };
  }

  @Get('settings')
  getSettings() {
    return this.settings.getUserSettings();
  }

  @Patch('settings')
  updateSettings(@Body({ schema: settingsPatchSchema }) body: z.infer<typeof settingsPatchSchema>) {
    return this.settings.updateUserSettings(body);
  }
}
