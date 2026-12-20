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
 *   node dist/cli.js google-json [folder] [--person "Google=Library"]... [--verbose] [--apply]
 *       copy what the JSON files of a Google Photos export know (date, place,
 *       description, people, favorite) into its photos, imported or not.
 *       [folder] holds the export; default: the Secondary root.
 *   node dist/cli.js similar <folder> [--mark] [--merge] [--apply] [--root Main]
 *       find the same picture saved twice in a folder (recompressed, resized or
 *       enhanced by Google) and rename the worse ones to <best>_v2.ext. They get
 *       the Similar badge in the app. --mark: only the badge, files are not
 *       touched. --merge: also copy to the best what only the others have.
 *   node dist/cli.js copy-metadata <original> <edited> [--apply] [--root Main]
 *       give an edited photo (sharpened with AI...) all the metadata of the original.
 */
import { Logger } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { readdir, readFile } from 'node:fs/promises';
import { posix } from 'node:path';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import sharp from 'sharp';
import { APP_CONFIG } from './config/config.module.js';
import type { AppConfig } from './config/env.js';
import { Media } from './database/schemas/media.schema.js';
import { Operation } from './database/schemas/operation.schema.js';
import { Contact } from './database/schemas/contact.schema.js';
import { Tag } from './database/schemas/tag.schema.js';
import type { Changes } from './organize/edit-state.js';
import { googleChanges, mergeInfo, parseSidecar, personResolver, SidecarIndex, takeoutPath } from './organize/google-takeout.js';
import { PlannerService, type Plan } from './organize/planner.service.js';
import { MediaProcessingService } from './jobs/media-processing.service.js';
import { runPool, SCAN_REPORT_KEY, ScannerService, type ScanReport } from './library/scanner.service.js';
import { JobsService } from './queue/jobs.service.js';
import { SettingsService } from './settings/settings.service.js';
import { ThumbsService, type ThumbSize } from './thumbs/thumbs.service.js';
import { copyGroups } from './media/duplicates.js';
import { exists } from './common/safe-fs.js';
import { isRaw } from './common/media-types.js';
import { LibraryService } from './library/library.service.js';
import { COARSE, findSimilar, FINE, missingData, type SimilarGroup, type SimilarInput } from './organize/similar-images.js';
import { WorkerCoreModule } from './worker.module.js';

const logger = new Logger('CLI');

async function main(argv: string[]) {
  const [command, ...args] = argv;
  const flag = (name: string) => args.includes(`--${name}`);
  const option = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };

  if (!command || !['sync', 'scan', 'thumbs', 'report', 'normalize', 'set-dates', 'google-json', 'similar', 'copy-metadata'].includes(command)) {
    console.log(
      'Usage: cli.js sync [--force] | scan [--force] [--root <name>] | thumbs --missing|--all | report\n' +
        '       cli.js normalize <folder> [--apply] [--root <name>]\n' +
        '       cli.js set-dates [--apply] [--from <label>]   (JSON on stdin)\n' +
        '       cli.js google-json [folder] [--person "Google=Library"]... [--verbose] [--apply]\n' +
        '       cli.js similar <folder> [--mark] [--merge] [--apply] [--root <name>]\n' +
        '       cli.js copy-metadata <original> <edited> [--apply] [--root <name>]',
    );
    process.exitCode = 2;
    return;
  }

  const app = await NestFactory.createApplicationContext(WorkerCoreModule, { logger: ['normalize', 'set-dates', 'google-json', 'similar', 'copy-metadata'].includes(command) ? ['warn', 'error'] : ['log', 'warn', 'error'] });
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
    } else if (command === 'google-json') {
      await googleJson(app, args, flag('verbose'), flag('apply'));
    } else if (command === 'copy-metadata') {
      const files = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--root');
      if (files.length !== 2) throw new Error('Pass two files, in quotes: the original and the edited one');
      const config = app.get<AppConfig>(APP_CONFIG);
      const [from, to] = files.map((f) => resolveFolder(config, f, option('root')));
      await copyMetadata(app, from, to, flag('apply'));
    } else if (command === 'similar') {
      const folder = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--root');
      if (folder === undefined) throw new Error('Pass the folder to check');
      await similar(app, resolveFolder(app.get<AppConfig>(APP_CONFIG), folder, option('root')), { apply: flag('apply'), merge: flag('merge'), mark: flag('mark') });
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

/**
 * Copies what the JSON files of a Google Photos export know into its photos.
 * Imported photos were moved and renamed: the import operations tell where
 * each one came from. Files identical to one outside the export are left out,
 * so they are still found as its copies.
 */
async function googleJson(app: INestApplicationContext, args: string[], verbose: boolean, apply: boolean) {
  const config = app.get<AppConfig>(APP_CONFIG);
  const media = app.get<Model<Media>>(getModelToken(Media.name));
  const operations = app.get<Model<Operation>>(getModelToken(Operation.name));
  const planner = app.get(PlannerService);
  const folder = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--person');
  const source = resolveFolder(config, folder ?? '', folder ? undefined : 'Secondary');

  const index = new SidecarIndex();
  const base = posix.join(config.roots[source.root], source.folder);
  for (const entry of await readdir(base, { recursive: true, withFileTypes: true })) {
    const path = posix.join(entry.parentPath, entry.name);
    const key = takeoutPath(path);
    if (!entry.isFile() || !key || !/\.json$/i.test(entry.name)) continue;
    try {
      const info = parseSidecar(JSON.parse(await readFile(path, 'utf8')));
      if (info) index.add(key, info);
    } catch (err) {
      console.log(`Skipped ${path}: ${(err as Error).message}`);
    }
  }

  // Where each photo of the export is now.
  const origin = new Map<string, string>();
  const imports = await operations.find({ kind: 'import', 'steps.move.fromPath': /Takeout\// }, { steps: 1 }).lean();
  for (const op of imports) {
    for (const step of op.steps) {
      const key = step.status === 'done' && step.move ? takeoutPath(step.move.fromPath) : null;
      if (key) origin.set(String(step.mediaId), key);
    }
  }
  for (const doc of await media.find({ missing: false, path: /Takeout\// }, { path: 1 }).lean()) {
    const key = takeoutPath(doc.path);
    if (key) origin.set(String(doc._id), key);
  }
  const all = await media.find({ missing: false }).lean();
  const byHash = new Map<string, typeof all>();
  for (const doc of all) byHash.set(doc.hash, [...(byHash.get(doc.hash) ?? []), doc]);

  const names = async (name: string, filter: object) =>
    (await app.get<Model<{ name: string }>>(getModelToken(name)).find(filter, { name: 1 }).lean()).map((d) => d.name).filter(Boolean);
  const overrides = new Map<string, string | null>();
  args.forEach((a, i) => {
    if (args[i - 1] !== '--person') return;
    const at = a.indexOf('=');
    if (at < 1) throw new Error('Use --person "Google name=Library name" (nothing after = leaves the person out)');
    overrides.set(a.slice(0, at).trim(), a.slice(at + 1).trim() || null);
  });
  const resolvePerson = personResolver(await names(Tag.name, { kind: 'person' }), await names(Contact.name, {}), overrides);

  const changes = new Map<string, Changes>();
  const people = new Map<string, { as: string | null; files: number }>();
  const totals = { dates: 0, locations: 0, descriptions: 0, people: 0, favorites: 0 };
  const noJson: string[] = [];
  let copiesSkipped = 0;
  let exported = 0;
  for (const group of byHash.values()) {
    const ours = group.filter((d) => origin.has(String(d._id)));
    if (!ours.length) continue;
    exported += ours.length;
    const infos = ours.map((d) => index.find(origin.get(String(d._id))!));
    ours.forEach((d, i) => !infos[i] && noJson.push(origin.get(String(d._id))!));
    const found = infos.filter((i) => i != null);
    if (!found.length) continue;
    const info = mergeInfo(found);
    for (const doc of ours) {
      const change = googleChanges(doc, info, resolvePerson, config.timeZone || 'UTC');
      if (!change) continue;
      if (ours.length < group.length) {
        copiesSkipped++;
        continue;
      }
      changes.set(String(doc._id), change);
      if (change.takenAt) totals.dates++;
      if (change.location) totals.locations++;
      if (change.description) totals.descriptions++;
      if (change.addPeople) totals.people++;
      if (change.favorite) totals.favorites++;
      for (const p of info.people) people.set(p, { as: resolvePerson(p), files: (people.get(p)?.files ?? 0) + 1 });
      if (verbose) console.log(`${doc.path}  (${origin.get(String(doc._id))})\n  ${JSON.stringify(change)}`);
    }
  }

  console.log(JSON.stringify({ jsonFiles: index.size, photosOfTheExport: exported, withoutJson: noJson.length, toWrite: changes.size, ...totals, skippedAsCopiesOfLibraryFiles: copiesSkipped }, null, 2));
  if (verbose) for (const p of noJson) console.log(`No JSON: ${p}`);
  for (const [name, p] of [...people].sort((a, b) => b[1].files - a[1].files)) console.log(`${p.files} file(s): ${name} -> ${p.as ?? '(left out)'}`);
  if (!changes.size) return;
  const plan = await planner.planEach(changes, `Google Photos details for ${changes.size} file(s)`, { from: 'google-json', files: changes.size });
  const notes: Record<string, number> = {};
  for (const item of plan.items) for (const n of [item.skipped, ...item.warnings]) if (n) notes[n] = (notes[n] ?? 0) + 1;
  console.log(JSON.stringify({ summary: plan.summary, writes: plan.counts.metadata, moves: plan.counts.moves, notes, warnings: plan.warnings }, null, 2));
  if (!apply) {
    console.log('Preview only: pass --apply to write.');
    return;
  }
  await runPlan(planner, operations, plan);
}

/**
 * Finds photos that are the same picture within each folder and names the
 * worse ones after the best, so the user can decide. Thumbnails are compared:
 * every format has one, and they are quick to read.
 */
async function similar(app: INestApplicationContext, target: { root: string; folder: string }, options: { apply: boolean; merge: boolean; mark: boolean }) {
  const config = app.get<AppConfig>(APP_CONFIG);
  const media = app.get<Model<Media>>(getModelToken(Media.name));
  const thumbs = app.get(ThumbsService);
  const planner = app.get(PlannerService);
  const library = app.get(LibraryService);
  const prefix = target.folder ? { path: { $regex: `^${target.folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/` } } : {};
  const docs = (await media.find({ root: target.root, missing: false, type: 'image', ...prefix }).lean())
    // A RAW next to its JPEG is on purpose.
    .filter((d) => !isRaw(d.path) && !library.isTrashPath(d.path));
  if (!docs.length) throw new Error(`No indexed photos in ${target.root}/${target.folder}; run "npm run scan" first`);

  const identical = await media.find({ hash: { $in: docs.map((d) => d.hash) }, missing: false }, { hash: 1, name: 1, path: 1, mtimeMs: 1 }).lean();
  const { copies } = copyGroups(identical.map((d) => ({ id: String(d._id), hash: d.hash, name: d.name, path: d.path, mtimeMs: d.mtimeMs })));

  const grey = (hash: string, size: ThumbSize, side: number) =>
    sharp(thumbs.thumbPath(hash, size)).resize(side, side, { fit: 'fill' }).greyscale().raw().toBuffer();
  const folders = new Map<string, SimilarInput[]>();
  let unreadable = 0;
  await runPool(docs, 8, async (d) => {
    try {
      const item: SimilarInput = {
        id: String(d._id),
        name: d.name,
        hash: d.hash,
        width: d.width ?? 0,
        height: d.height ?? 0,
        sizeBytes: d.sizeBytes,
        copy: copies.has(String(d._id)),
        takenAt: d.takenAt && d.takenAtSource !== 'mtime' ? new Date(d.takenAt).getTime() : null,
        coarse: await grey(d.hash, 320, COARSE),
      };
      const folder = posix.dirname(d.path);
      folders.set(folder, [...(folders.get(folder) ?? []), item]);
    } catch {
      unreadable++;
    }
  });

  const byId = new Map(docs.map((d) => [String(d._id), d]));
  const groups: SimilarGroup[] = [];
  for (const [, items] of [...folders].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const cache = new Map<string, Promise<Uint8Array>>();
    const fine = (item: SimilarInput) => {
      if (!cache.has(item.hash)) cache.set(item.hash, grey(item.hash, 640, FINE));
      return cache.get(item.hash)!;
    };
    groups.push(...(await findSimilar(items, fine)));
  }

  // Found again on every run: what no longer is similar loses its mark.
  const mark = async () => {
    const ids = docs.map((d) => d._id);
    // Identical files already have the Copy badge.
    const links = groups.flatMap((g) => g.others.filter((o) => o.item.hash !== g.best.hash).map((o) => ({ id: byId.get(o.item.id)!._id, similarTo: g.best.id })));
    await media.updateMany({ _id: { $in: ids }, similarTo: { $ne: null } }, { $set: { similarTo: null } });
    if (links.length) await media.bulkWrite(links.map((l) => ({ updateOne: { filter: { _id: l.id }, update: { $set: { similarTo: l.similarTo } } } })));
    console.log(`${links.length} photo(s) marked as Similar in the app.`);
  };
  const changesOf = new Map(
    groups.map((g) => [g.best.id, missingData(byId.get(g.best.id)!, g.others.map((o) => byId.get(o.item.id)!), config.timeZone || 'UTC')]),
  );

  const where = `${target.root}/${target.folder || '(root)'}`;
  const plan = await planner.planVersions(
    groups.map((g) => ({ best: g.best.id, others: g.others.map((o) => o.item.id), changes: options.merge ? changesOf.get(g.best.id) : null })),
    `Name similar photos in ${where}`,
    { from: 'similar', root: target.root, folder: target.folder, merge: options.merge },
  );
  const renames = new Map(plan.items.map((i) => [i.mediaId, i.to ? posix.basename(i.to.path) : null]));
  const size = (i: SimilarInput) => `${i.width}x${i.height}, ${Math.round(i.sizeBytes / 1024)} KB`;
  let losing = 0;
  for (const g of groups) {
    const missing = changesOf.get(g.best.id);
    if (missing) losing++;
    if (!missing && ![g.best, ...g.others.map((o) => o.item)].some((i) => renames.get(i.id))) continue;
    const name = (i: SimilarInput) => (renames.get(i.id) ? `${i.name} -> ${renames.get(i.id)}` : i.name);
    console.log(`${posix.dirname(byId.get(g.best.id)!.path)}\n  ${name(g.best)}  (${size(g.best)})`);
    for (const { item, kind } of g.others) console.log(`  ${name(item)}  (${size(item)}${kind === 'edited' ? ', other light or color' : ''})`);
    if (missing) {
      const { addPeople = [], addCharacters = [], addTags = [], ...rest } = missing;
      console.log(`      the best one ${options.merge ? 'gets' : 'lacks'}: ${[...addPeople, ...addCharacters, ...addTags, ...Object.keys(rest)].join(', ')}`);
    }
  }
  const count = (kind: string) => groups.reduce((n, g) => n + g.others.filter((o) => o.kind === kind).length, 0);
  console.log(
    JSON.stringify(
      { summary: plan.summary, photos: docs.length, withoutThumbnail: unreadable, groups: groups.length, copies: count('copy'), edited: count('edited'), renames: plan.counts.moves, bestLacksData: losing, writes: plan.counts.metadata, warnings: plan.warnings },
      null,
      2,
    ),
  );
  if (!options.apply) {
    if (options.mark) await mark();
    else console.log('Preview only: npm run similar:mark (badge in the app), similar:apply (rename) or similar:merge (rename and copy the data).');
    return;
  }
  if (plan.counts.moves || plan.counts.metadata) await runPlan(planner, app.get<Model<Operation>>(getModelToken(Operation.name)), plan);
  await mark();
}

/** Gives an edited photo all the metadata of the original. */
async function copyMetadata(app: INestApplicationContext, from: { root: string; folder: string }, to: { root: string; folder: string }, apply: boolean) {
  const media = app.get<Model<Media>>(getModelToken(Media.name));
  const library = app.get(LibraryService);
  const scanner = app.get(ScannerService);
  const planner = app.get(PlannerService);
  // Read again: an edited photo is often newer than the last scan.
  const load = async (file: { root: string; folder: string }) => {
    if (!(await exists(library.absPath(file.root, file.folder)))) throw new Error(`File not found: ${file.root}/${file.folder}`);
    const known = await media.findOne({ root: file.root, path: file.folder, missing: false }, { _id: 1 }).lean();
    const id = known ? String(known._id) : (await scanner.indexNewFile(file.root, file.folder)).id;
    if (known) await scanner.refreshFile(id, file.root, file.folder);
    return (await media.findById(id).lean())!;
  };
  const show = (d: Media) => ({
    file: `${d.root}/${d.path}`,
    size: `${d.width}x${d.height}, ${Math.round(d.sizeBytes / 1024)} KB`,
    date: d.takenAt ? `${new Date(d.takenAt).toISOString()} (${d.takenAtSource === 'mtime' ? 'no date of its own' : d.takenAtSource})` : null,
    people: d.people,
    characters: d.characters,
    tags: d.tags,
    description: d.description,
    location: d.placeName ?? d.location?.coordinates ?? null,
    rating: d.rating,
  });
  const [original, edited] = [await load(from), await load(to)];
  const plan = await planner.planCopyMetadata(String(original._id), String(edited._id));
  console.log(JSON.stringify({ original: show(original), edited: show(edited), warnings: plan.warnings }, null, 2));
  if ((edited.width ?? 0) * (edited.height ?? 0) < (original.width ?? 0) * (original.height ?? 0)) console.log('Note: the edited photo has fewer pixels than the original.');
  if (!apply) {
    console.log('Preview only: npm run copy-metadata:apply replaces all the metadata of the edited photo with the original\'s.');
    return;
  }
  await runPlan(planner, app.get<Model<Operation>>(getModelToken(Operation.name)), plan);
  console.log(JSON.stringify({ edited: show((await media.findById(edited._id).lean())!) }, null, 2));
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
