/**
 * Maintenance commands that run in-process (no worker needed):
 *
 *   node dist/cli.js sync [--force]   queue a scan in the worker (like the "Sync" button) and wait for it
 *   node dist/cli.js scan [--force] [--root Main]
 *   node dist/cli.js thumbs --missing | --all
 *   node dist/cli.js report
 *   node dist/cli.js normalize <folder> [--apply] [--root Main]
 *       rename the files of a folder to ddmmyyyy_Subcategory_Person_001.ext;
 *       <folder> is a Windows path under MEDIA_HOST_PATHS or a root-relative path.
 *       Without --apply it only prints the preview.
 *   node dist/cli.js set-dates [--apply] [--from OneDrive]
 *       write capture dates (JSON on stdin, see scripts/onedrive-dates.mjs) into
 *       files whose only date is their modification time.
 */
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { posix } from 'node:path';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { APP_CONFIG } from './config/config.module.js';
import type { AppConfig } from './config/env.js';
import { Media } from './database/schemas/media.schema.js';
import { Operation } from './database/schemas/operation.schema.js';
import { PlannerService, type Plan } from './organize/planner.service.js';
import { MediaProcessingService } from './jobs/media-processing.service.js';
import { runPool, SCAN_REPORT_KEY, ScannerService, type ScanReport } from './library/scanner.service.js';
import { JobsService } from './queue/jobs.service.js';
import { SettingsService } from './settings/settings.service.js';
import { WorkerCoreModule } from './worker.module.js';

const logger = new Logger('CLI');

async function main(argv: string[]) {
  const [command, ...args] = argv;
  const flag = (name: string) => args.includes(`--${name}`);
  const option = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };

  if (!command || !['sync', 'scan', 'thumbs', 'report', 'normalize', 'set-dates'].includes(command)) {
    console.log(
      'Usage: cli.js sync [--force] | scan [--force] [--root <name>] | thumbs --missing|--all | report\n' +
        '       cli.js normalize <folder> [--apply] [--root <name>]\n' +
        '       cli.js set-dates [--apply] [--from <label>]   (JSON on stdin)',
    );
    process.exitCode = 2;
    return;
  }

  const app = await NestFactory.createApplicationContext(WorkerCoreModule, { logger: ['normalize', 'set-dates'].includes(command) ? ['warn', 'error'] : ['log', 'warn', 'error'] });
  try {
    if (command === 'sync') {
      await sync(app.get(JobsService), app.get(SettingsService), flag('force'));
    } else if (command === 'scan') {
      const root = option('root');
      const report = await app.get(ScannerService).scan({
        force: flag('force'),
        roots: root ? [root] : undefined,
        onProgress: (p) => logger.log(`${p.root}: ${p.processed} files`),
      });
      console.log(JSON.stringify({ ...report, needThumbs: report.needThumbs.length }, null, 2));
    } else if (command === 'thumbs') {
      const all = flag('all');
      if (!all && !flag('missing')) throw new Error('Pass --missing or --all');
      const media = app.get<Model<Media>>(getModelToken(Media.name));
      const processing = app.get(MediaProcessingService);
      const filter = all ? { missing: false } : { missing: false, thumbsReady: false };
      const ids = (await media.find(filter, { _id: 1 }).lean()).map((d) => String(d._id));
      logger.log(`Generating thumbnails for ${ids.length} items`);
      const totals: Record<string, number> = {};
      let done = 0;
      await runPool(ids, 2, async (id) => {
        const result = await processing.generateThumbs(id, all);
        totals[result] = (totals[result] ?? 0) + 1;
        if (++done % 25 === 0) logger.log(`${done}/${ids.length}`);
      });
      console.log(JSON.stringify(totals));
    } else if (command === 'set-dates') {
      const config = app.get<AppConfig>(APP_CONFIG);
      const operations = app.get<Model<Operation>>(getModelToken(Operation.name));
      await setDates(config, app.get(PlannerService), operations, option('from') ?? 'Windows', flag('apply'));
    } else if (command === 'normalize') {
      const folder = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--root');
      if (folder === undefined) throw new Error('Pass the folder to normalize');
      const target = resolveFolder(app.get<AppConfig>(APP_CONFIG), folder, option('root'));
      await normalize(app.get(PlannerService), app.get<Model<Operation>>(getModelToken(Operation.name)), target, flag('apply'));
    } else {
      console.log(JSON.stringify(await app.get(SettingsService).get(SCAN_REPORT_KEY), null, 2));
    }
  } finally {
    await app.close();
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Queues a scan in the running worker, so it never races the scheduled one, and
 * waits for it. A scan already running may have started before the change that
 * prompted this call, so it is followed by a fresh one.
 */
async function sync(jobs: JobsService, settings: SettingsService, force: boolean) {
  const waitIdle = async () => {
    let last = '';
    for (let status = await jobs.scanStatus(); status && ['waiting', 'active', 'delayed'].includes(status.state); status = await jobs.scanStatus()) {
      const p = status.progress as { root?: string; processed?: number } | undefined;
      const line = p?.root ? `${p.root}: ${p.processed ?? 0} files` : status.state;
      if (line !== last) logger.log(line);
      last = line;
      await sleep(1000);
    }
  };
  let queued = await jobs.enqueueScan({ force, reason: 'cli' });
  if (queued.alreadyQueued) {
    logger.log('A scan is already running; waiting for it, then scanning again');
    await waitIdle();
    queued = await jobs.enqueueScan({ force, reason: 'cli' });
  }
  await waitIdle();
  const report = await settings.get<ScanReport & { needThumbsCount?: number }>(SCAN_REPORT_KEY);
  if (!report) return;
  console.log(
    JSON.stringify(
      {
        finishedAt: report.finishedAt,
        counts: report.counts,
        newThumbnails: report.needThumbsCount ?? 0,
        tooDeepFolders: report.tooDeepFolders,
        personFolders: report.personFolders,
        invalidFolderNames: report.invalidFolderNames,
        errors: report.errors.slice(0, 20),
      },
      null,
      2,
    ),
  );
}

/**
 * Turns a Windows path under one of MEDIA_HOST_PATHS, or a root-relative
 * path ("Anime/Full Metal Alchemist"), into root + folder.
 */
function resolveFolder(config: AppConfig, input: string, rootOption: string | undefined): { root: string; folder: string } {
  const slashes = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const wanted = slashes(input.trim());
  for (const [root, host] of Object.entries(config.hostPaths)) {
    if (!host || (rootOption && root !== rootOption)) continue;
    const prefix = slashes(host);
    const lower = wanted.toLowerCase();
    if (lower === prefix.toLowerCase()) return { root, folder: '' };
    if (lower.startsWith(`${prefix.toLowerCase()}/`)) return { root, folder: wanted.slice(prefix.length + 1) };
  }
  if (/^[a-z]:\//i.test(wanted)) throw new Error(`${input} is not under any library folder (MEDIA_HOST_PATHS)`);
  const root = rootOption ?? Object.keys(config.roots)[0];
  if (!root || !config.roots[root]) throw new Error(`Unknown root "${rootOption}"`);
  return { root, folder: wanted.replace(/^\/+/, '') };
}

/** Prints the rename preview and, with --apply, runs it as an undoable operation. */
async function normalize(
  planner: PlannerService,
  operations: Model<Operation>,
  target: { root: string; folder: string },
  apply: boolean,
) {
  const plan = await planner.planNormalize(target.root, target.folder);
  for (const item of plan.items) {
    if (item.to) console.log(`${item.from.path}\n  -> ${posix.basename(item.to.path)}`);
  }
  const skipped: Record<string, number> = {};
  for (const item of plan.items) if (item.skipped) skipped[item.skipped] = (skipped[item.skipped] ?? 0) + 1;
  console.log(JSON.stringify({ summary: plan.summary, renames: plan.counts.moves, skipped, warnings: plan.warnings }, null, 2));
  if (!apply) {
    console.log('Preview only: pass --apply to rename.');
    return;
  }
  if (!plan.counts.moves) return;
  await runPlan(planner, operations, plan);
}

/**
 * Writes capture dates read on Windows (scripts/onedrive-dates.mjs) into files
 * whose date only comes from their modification time. Input on stdin: JSON
 * [{ path: "C:\...\a.jpg", local: "2023-11-14T04:03:40", offset: "-06:00" }].
 */
async function setDates(
  config: AppConfig,
  planner: PlannerService,
  operations: Model<Operation>,
  label: string,
  apply: boolean,
) {
  const input = JSON.parse(await readStdin()) as Array<{ path: string; local: string; offset: string }>;
  const entries = input.map((e) => {
    const { root, folder } = resolveFolder(config, e.path, undefined);
    return { root, path: folder, local: e.local, offset: e.offset };
  });
  if (!entries.length) {
    console.log('No dates to set.');
    return;
  }
  const plan = await planner.planDates(entries, label);
  const byPath = new Map(entries.map((e) => [`${e.root}/${e.path}`, e]));
  for (const item of plan.items) {
    const e = byPath.get(`${item.from.root}/${item.from.path}`);
    if (!item.skipped && e) console.log(`${item.from.path}\n  date: ${e.local}${e.offset}`);
  }
  const skipped: Record<string, number> = {};
  for (const item of plan.items) if (item.skipped) skipped[item.skipped] = (skipped[item.skipped] ?? 0) + 1;
  console.log(JSON.stringify({ summary: plan.summary, dates: plan.counts.metadata, skipped, warnings: plan.warnings }, null, 2));
  if (!apply) {
    console.log('Preview only: pass --apply to write the dates.');
    return;
  }
  if (!plan.counts.metadata) return;
  await runPlan(planner, operations, plan);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

/** Queues a plan as an operation and waits for the worker to finish it. */
async function runPlan(planner: PlannerService, operations: Model<Operation>, plan: Plan) {
  const { operationId } = await planner.execute(plan);
  if (!operationId) return;
  console.log(`Operation ${operationId} queued; waiting for the worker...`);
  let op = await operations.findById(operationId).lean();
  while (op && ['pending', 'running'].includes(op.status)) {
    await sleep(1000);
    op = await operations.findById(operationId).lean();
  }
  const steps: Record<string, number> = {};
  for (const step of op?.steps ?? []) steps[step.status] = (steps[step.status] ?? 0) + 1;
  console.log(JSON.stringify({ operationId, status: op?.status, steps, error: op?.error ?? null }, null, 2));
  for (const step of op?.steps ?? []) if (step.error) console.log(`${step.name}: ${step.error}`);
  if (op?.status !== 'done') process.exitCode = 1;
}

main(process.argv.slice(2)).catch((err) => {
  logger.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
