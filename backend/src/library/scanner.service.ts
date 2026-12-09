import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Model, Types } from 'mongoose';
import { hashFile } from '../common/hash.js';
import { MAX_FOLDER_DEPTH, orderTags, primaryTagFor, splitRelativePath, validateFolderName } from '../common/library-path.js';
import { mediaTypeOf, needsTranscode, type MediaType } from '../common/media-types.js';
import { exists } from '../common/safe-fs.js';
import { Media } from '../database/schemas/media.schema.js';
import { Tag } from '../database/schemas/tag.schema.js';
import { isFavorite, type NormalizedMetadata } from '../metadata/metadata.mapping.js';
import { MetadataService } from '../metadata/metadata.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { LibraryService } from './library.service.js';

export const SCAN_REPORT_KEY = 'lastScanReport';
const MAX_REPORT_ITEMS = 200;
const IGNORED_FILES = new Set(['desktop.ini', 'thumbs.db', '.ds_store']);

export interface ScanOptions {
  roots?: string[];
  force?: boolean;
  onProgress?: (progress: { root: string; processed: number }) => void | Promise<void>;
}

export interface ScanReport {
  scanId: string;
  startedAt: string;
  finishedAt: string;
  roots: string[];
  counts: { seen: number; added: number; updated: number; moved: number; unchanged: number; missing: number; errors: number };
  /** Folders nested deeper than three levels (first four path segments). */
  tooDeepFolders: string[];
  invalidFolderNames: string[];
  /** Third-level folders named like a person: propose moving files up and keeping the tag. */
  personFolders: string[];
  duplicates: number;
  errors: Array<{ path: string; error: string }>;
  /** Ids of media whose thumbnails must be (re)generated. */
  needThumbs: string[];
}

/**
 * Walks the media roots and indexes every photo and video in `media`.
 * Never writes to the media folders.
 */
@Injectable()
export class ScannerService {
  private readonly logger = new Logger(ScannerService.name);
  private running: Promise<ScanReport> | null = null;
  private personKeys = new Set<string>();
  private characterKeys = new Set<string>();

  /** People and characters declared in the tag catalog (folder and tag rules depend on them). */
  private async loadKinds() {
    const docs = await this.tagModel.find({ kind: { $in: ['person', 'character'] } }, { key: 1, kind: 1 }).lean();
    this.personKeys = new Set(docs.filter((d) => d.kind === 'person').map((d) => d.key));
    this.characterKeys = new Set(docs.filter((d) => d.kind === 'character').map((d) => d.key));
  }

  constructor(
    @InjectModel(Media.name) private readonly media: Model<Media>,
    @InjectModel(Tag.name) private readonly tagModel: Model<Tag>,
    private readonly library: LibraryService,
    private readonly metadata: MetadataService,
    private readonly settings: SettingsService,
  ) {}

  /** Runs a scan; concurrent calls share the running one. */
  scan(options: ScanOptions = {}): Promise<ScanReport> {
    if (!this.running) {
      this.running = this.doScan(options).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async doScan(options: ScanOptions): Promise<ScanReport> {
    const scanId = randomUUID();
    const startedAt = new Date().toISOString();
    const roots = (options.roots?.length ? options.roots : Object.keys(this.library.roots)).filter(
      (r) => r in this.library.roots,
    );
    const report: ScanReport = {
      scanId,
      startedAt,
      finishedAt: '',
      roots,
      counts: { seen: 0, added: 0, updated: 0, moved: 0, unchanged: 0, missing: 0, errors: 0 },
      tooDeepFolders: [],
      invalidFolderNames: [],
      personFolders: [],
      duplicates: 0,
      errors: [],
      needThumbs: [],
    };
    // Rule: a person can never be the primary (folder) tag.
    await this.loadKinds();
    const tooDeep = new Set<string>();
    const thirdLevelFolders = new Set<string>();
    const topicTags = new Map<string, string>();
    const peopleTags = new Map<string, string>();
    const characterTags = new Map<string, string>();

    for (const root of roots) {
      const rootPath = this.library.rootPath(root);
      if (!(await exists(rootPath))) {
        this.pushError(report, rootPath, 'Root not mounted');
        continue;
      }
      let processed = 0;
      const queue: string[] = [];
      for await (const file of this.walk(rootPath, report, rootPath)) queue.push(file);

      await runPool(queue, Math.max(2, this.libraryConcurrency()), async (absPath) => {
        const relPath = this.library.relPath(root, absPath);
        const { folders } = splitRelativePath(relPath);
        if (root === this.library.libraryRoot) {
          if (folders.length > MAX_FOLDER_DEPTH) tooDeep.add(folders.slice(0, MAX_FOLDER_DEPTH + 1).join('/'));
          if (folders.length >= 3) thirdLevelFolders.add(folders.slice(0, 3).join('/'));
        }
        try {
          const result = await this.indexFile(root, relPath, absPath, scanId, options.force ?? false);
          report.counts.seen++;
          report.counts[result.outcome]++;
          if (result.needThumbs) report.needThumbs.push(result.id);
          for (const t of result.tags) topicTags.set(t.toLowerCase(), t);
          for (const p of result.people) peopleTags.set(p.toLowerCase(), p);
          for (const c of result.characters) characterTags.set(c.toLowerCase(), c);
        } catch (err) {
          this.pushError(report, `${root}/${relPath}`, (err as Error).message);
        }
        processed++;
        if (processed % 50 === 0) await options.onProgress?.({ root, processed });
      });
      await options.onProgress?.({ root, processed });
    }

    // Files not seen in this scan are flagged as missing (never deleted). A file
    // moved by an operation while the scan ran is still there: check first.
    const unseen = await this.media
      .find({ root: { $in: roots }, lastScanId: { $ne: scanId }, missing: false }, { root: 1, path: 1 })
      .lean();
    const gone: Types.ObjectId[] = [];
    for (const doc of unseen) {
      const abs = this.safeAbs(doc.root, doc.path);
      if (!abs || !(await exists(abs))) gone.push(doc._id);
    }
    if (gone.length) await this.media.updateMany({ _id: { $in: gone } }, { $set: { missing: true } });
    report.counts.missing = gone.length;

    await this.upsertTags(topicTags, peopleTags, characterTags);

    const personKeys = new Set(
      (await this.tagModel.find({ kind: 'person' }, { key: 1 }).lean()).map((t) => t.key),
    );
    report.personFolders = [...thirdLevelFolders]
      .filter((f) => personKeys.has(f.split('/')[2].toLowerCase()))
      .slice(0, MAX_REPORT_ITEMS);
    report.tooDeepFolders = [...tooDeep].sort().slice(0, MAX_REPORT_ITEMS);

    const dup = await this.media.aggregate<{ n: number }>([
      { $match: { missing: false } },
      { $group: { _id: '$hash', c: { $sum: 1 } } },
      { $match: { c: { $gt: 1 } } },
      { $count: 'n' },
    ]);
    report.duplicates = dup[0]?.n ?? 0;
    report.finishedAt = new Date().toISOString();

    await this.settings.set(SCAN_REPORT_KEY, { ...report, needThumbs: undefined, needThumbsCount: report.needThumbs.length });
    this.logger.log(
      `Scan ${scanId} done: ${JSON.stringify(report.counts)}, ${report.needThumbs.length} need thumbnails`,
    );
    return report;
  }

  private libraryConcurrency(): number {
    return 4;
  }

  private pushError(report: ScanReport, path: string, error: string) {
    report.counts.errors++;
    if (report.errors.length < MAX_REPORT_ITEMS) report.errors.push({ path, error });
    this.logger.warn(`${path}: ${error}`);
  }

  private async *walk(dir: string, report: ScanReport, rootPath: string): AsyncGenerator<string> {
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
      this.pushError(report, dir, (err as NodeJS.ErrnoException).code ?? String(err));
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name.startsWith('$')) continue;
      const full = join(dir, entry.name);
      // Deleted files: hidden until restored (undo, or moved back in Explorer).
      if (entry.isDirectory() && dir === rootPath && entry.name.toLowerCase() === this.library.trashFolder.toLowerCase()) continue;
      if (entry.isDirectory()) {
        const invalid = validateFolderName(entry.name);
        if (invalid && report.invalidFolderNames.length < MAX_REPORT_ITEMS) report.invalidFolderNames.push(full);
        yield* this.walk(full, report, rootPath);
      } else if (entry.isFile() && !IGNORED_FILES.has(entry.name.toLowerCase()) && mediaTypeOf(entry.name)) {
        yield full;
      }
    }
  }

  private async indexFile(
    root: string,
    relPath: string,
    absPath: string,
    scanId: string,
    force: boolean,
  ): Promise<{
    id: string;
    outcome: 'added' | 'updated' | 'moved' | 'unchanged';
    needThumbs: boolean;
    tags: string[];
    people: string[];
    characters: string[];
  }> {
    const st = await stat(absPath);
    const existing = await this.media.findOne({ root, path: relPath }).lean();
    if (existing && !force && existing.sizeBytes === st.size && existing.mtimeMs === Math.trunc(st.mtimeMs)) {
      await this.media.updateOne({ _id: existing._id }, { $set: { lastScanId: scanId, missing: false } });
      return {
        id: String(existing._id),
        outcome: 'unchanged',
        needThumbs: !existing.thumbsReady && !existing.thumbError,
        tags: existing.tags,
        people: existing.people,
        characters: existing.characters ?? [],
      };
    }

    const type = mediaTypeOf(absPath) as MediaType;
    const hash = await hashFile(absPath);
    const { name } = splitRelativePath(relPath);
    const meta = await this.metadata.read(absPath, { type, fileName: name, mtime: st.mtime });
    const fields = this.buildFields(root, relPath, name, type, meta, st.size, Math.trunc(st.mtimeMs), hash, scanId);

    if (existing) {
      const hashChanged = existing.hash !== hash;
      await this.media.updateOne(
        { _id: existing._id },
        { $set: { ...fields, ...(hashChanged ? { thumbsReady: false, thumbError: null, transcodeReady: false } : {}) } },
      );
      return {
        id: String(existing._id),
        outcome: 'updated',
        needThumbs: hashChanged || !existing.thumbsReady,
        tags: fields.tags,
        people: fields.people,
        characters: fields.characters,
      };
    }

    // Same content elsewhere whose file is gone: it was moved (e.g. in Explorer).
    const candidates = await this.media.find({ hash }).lean();
    for (const candidate of candidates) {
      const candidatePath = this.safeAbs(candidate.root, candidate.path);
      if (candidatePath && (await exists(candidatePath))) continue;
      await this.media.updateOne({ _id: candidate._id }, { $set: fields });
      return {
        id: String(candidate._id),
        outcome: 'moved',
        needThumbs: !candidate.thumbsReady,
        tags: fields.tags,
        people: fields.people,
        characters: fields.characters,
      };
    }

    const _id = new Types.ObjectId();
    await this.media.create({ _id, ...fields, shuffleKey: Math.random(), thumbsReady: false });
    return {
      id: String(_id),
      outcome: 'added',
      needThumbs: true,
      tags: fields.tags,
      people: fields.people,
      characters: fields.characters,
    };
  }

  /**
   * Re-reads one file after NamelessGallery changed it (metadata write or
   * move) and updates its record in place. Returns the new content hash.
   */
  async refreshFile(id: string, root: string, relPath: string): Promise<{ hash: string }> {
    const doc = await this.media.findById(id).lean();
    if (!doc) throw new Error(`Media ${id} not found`);
    await this.loadKinds();
    const absPath = this.library.absPath(root, relPath);
    const st = await stat(absPath);
    const type = mediaTypeOf(absPath) as MediaType;
    const hash = await hashFile(absPath);
    const { name } = splitRelativePath(relPath);
    const meta = await this.metadata.read(absPath, { type, fileName: name, mtime: st.mtime });
    const fields = this.buildFields(root, relPath, name, type, meta, st.size, Math.trunc(st.mtimeMs), hash, doc.lastScanId ?? '');
    // A stale record of a file that used to live at the target path would block the unique index.
    await this.media.deleteMany({ root, path: relPath, _id: { $ne: doc._id }, missing: true });
    // A file moved to the trash stays indexed (for undo and thumbnails) but hidden.
    await this.media.updateOne({ _id: doc._id }, { $set: { ...fields, missing: this.library.isTrashPath(relPath) } });
    await this.upsertTags(
      new Map(fields.tags.map((t) => [t.toLowerCase(), t])),
      new Map(fields.people.map((p) => [p.toLowerCase(), p])),
      new Map(fields.characters.map((c) => [c.toLowerCase(), c])),
    );
    return { hash };
  }

  /** Indexes a file NamelessGallery just created (editor). Returns its id and hash. */
  async indexNewFile(root: string, relPath: string): Promise<{ id: string; hash: string }> {
    await this.loadKinds();
    const absPath = this.library.absPath(root, relPath);
    await this.media.deleteMany({ root, path: relPath, missing: true });
    const result = await this.indexFile(root, relPath, absPath, '', true);
    const doc = await this.media.findById(result.id, { hash: 1 }).lean();
    return { id: result.id, hash: doc!.hash };
  }

  private safeAbs(root: string, path: string): string | null {
    try {
      return this.library.absPath(root, path);
    } catch {
      return null;
    }
  }

  buildFields(
    root: string,
    relPath: string,
    name: string,
    type: MediaType,
    meta: NormalizedMetadata,
    sizeBytes: number,
    mtimeMs: number,
    hash: string,
    scanId: string,
  ) {
    const placement = this.library.placement(root, relPath);
    const primaryTag = primaryTagFor(placement.primaryTag, meta.people, this.personKeys);
    // A folder named after a character is the primary tag and stays a character.
    const characterFolder =
      primaryTag != null &&
      (this.characterKeys.has(primaryTag.toLowerCase()) || meta.characters.some((c) => c.toLowerCase() === primaryTag.toLowerCase()));
    return {
      root,
      path: relPath,
      name,
      type,
      category: placement.category,
      subcategory: placement.subcategory,
      primaryTag,
      tags: characterFolder
        ? meta.tags.filter((t) => t.toLowerCase() !== primaryTag.toLowerCase())
        : orderTags(meta.tags, primaryTag),
      people: meta.people,
      characters: characterFolder ? orderTags(meta.characters, primaryTag) : meta.characters,
      description: meta.description,
      rating: meta.rating,
      favorite: isFavorite(meta.rating),
      takenAt: meta.takenAt,
      takenAtOffset: meta.takenAtOffset,
      takenAtSource: meta.takenAtSource,
      location: meta.location ? { type: 'Point' as const, coordinates: [meta.location.lon, meta.location.lat] as [number, number] } : null,
      placeName: meta.placeName,
      width: meta.width,
      height: meta.height,
      durationSec: meta.durationSec,
      videoCodec: meta.videoCodec,
      needsTranscode: type === 'video' && needsTranscode(meta.videoCodec, relPath),
      motionPhoto: meta.motionPhoto,
      sizeBytes,
      mtimeMs,
      hash,
      tooDeep: placement.tooDeep,
      inbox: placement.inbox,
      missing: false,
      lastScanId: scanId,
    };
  }

  private async upsertTags(topics: Map<string, string>, people: Map<string, string>, characters = new Map<string, string>()) {
    const ops = [
      ...[...people].map(([key, name]) => ({
        updateOne: { filter: { key }, update: { $setOnInsert: { key, name }, $set: { kind: 'person' } }, upsert: true },
      })),
      ...[...characters]
        .filter(([key]) => !people.has(key))
        .map(([key, name]) => ({
          updateOne: { filter: { key }, update: { $setOnInsert: { key, name }, $set: { kind: 'character' } }, upsert: true },
        })),
      ...[...topics]
        .filter(([key]) => !people.has(key) && !characters.has(key))
        .map(([key, name]) => ({
          updateOne: { filter: { key }, update: { $setOnInsert: { key, name, kind: 'topic' } }, upsert: true },
        })),
    ];
    if (ops.length) await this.tagModel.bulkWrite(ops as never, { ordered: false });
  }
}

/** Runs `fn` over `items` with at most `limit` in flight. */
export async function runPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}
