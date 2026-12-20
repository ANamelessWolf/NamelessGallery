import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { readdir } from 'node:fs/promises';
import { posix } from 'node:path';
import { isValidObjectId, Model, Types } from 'mongoose';
import { folderFor, validateFolderName } from '../common/library-path.js';
import { exists, uniquePath } from '../common/safe-fs.js';
import { Media } from '../database/schemas/media.schema.js';
import { Operation, type OperationKind, type OperationStep } from '../database/schemas/operation.schema.js';
import { Tag } from '../database/schemas/tag.schema.js';
import { LibraryService } from '../library/library.service.js';
import { JobsService } from '../queue/jobs.service.js';
import {
  applyChanges,
  metadataDiff,
  type Changes,
  type EditableState,
  type MetadataFields,
} from './edit-state.js';
import { canWriteMetadata } from './metadata-writer.js';
import { cropPixels, editedName, outputSize, type EditRequest } from './edit-geometry.js';
import { isHeic } from '../common/media-types.js';
import { correctedExtensionOf } from '../common/file-signature.js';
import { versionNames, versionOf } from './similar-images.js';
import { freeNormalizedPath, hasNormalizedName, looksNormalized, normalizedBase } from './file-naming.js';

export const MAX_PLAN_ITEMS = 5000;

type MediaLean = Media & { _id: Types.ObjectId };

export interface PlanItem {
  mediaId: string;
  name: string;
  type: 'image' | 'video';
  from: { root: string; path: string };
  /** Destination when the file moves. */
  to: { root: string; path: string } | null;
  metadata: { before: Partial<MetadataFields>; after: Partial<MetadataFields> } | null;
  /** Why nothing happens to this file. */
  skipped: string | null;
  warnings: string[];
  /** Planned against this content hash. */
  hash: string;
  /** Undo only: the hash the file must have now. */
  expectHash?: string;
  /** Undo only: the hash before the undone step. */
  restores?: string;
  /** Editor: the copy to create at `to`. */
  edit?: NonNullable<OperationStep['edit']>;
  /** Take every metadata tag of this other file. */
  copyFrom?: NonNullable<OperationStep['copyFrom']>;
  /** Undo of a metadata copy: the untouched file to put back. */
  restoreFrom?: { root: string; path: string };
  /** Undo of an edit: the copy to delete. */
  remove?: { root: string; path: string };
}

export interface Plan {
  kind: OperationKind;
  summary: string;
  request: Record<string, unknown>;
  writable: boolean;
  items: PlanItem[];
  counts: { total: number; moves: number; metadata: number; skipped: number };
  warnings: string[];
  undoOf?: string;
}

/** Editable state of an indexed file. */
export function stateOf(doc: Media): EditableState {
  const coords = doc.location?.coordinates;
  return {
    tags: doc.tags ?? [],
    people: doc.people ?? [],
    characters: doc.characters ?? [],
    description: doc.description ?? null,
    rating: doc.rating ?? 0,
    takenAt: doc.takenAt ? new Date(doc.takenAt).toISOString() : null,
    takenAtOffset: doc.takenAtOffset ?? null,
    location: coords ? { lat: coords[1], lng: coords[0] } : null,
    category: doc.category ?? null,
    subcategory: doc.subcategory ?? null,
    primaryTag: doc.primaryTag ?? null,
  };
}

/** "Category" or "Category/Subcategory" -> parts, validated. */
export function parseDestination(destination: string | null | undefined): { category: string | null; subcategory: string | null } {
  if (!destination) return { category: null, subcategory: null };
  const parts = destination.split('/').map((p) => p.trim()).filter(Boolean);
  if (parts.length > 2) throw new BadRequestException('A destination is "Category" or "Category/Subcategory"');
  for (const part of parts) {
    const problem = validateFolderName(part);
    if (problem) throw new BadRequestException(`Invalid destination "${destination}": ${problem}`);
  }
  return { category: parts[0] ?? null, subcategory: parts[1] ?? null };
}

/**
 * Turns requests (bulk edit, import, undo) into plans: the exact list of
 * moves and metadata writes, shown as a preview (dryRun) and stored as an
 * operation when confirmed. Planning never touches files.
 */
@Injectable()
export class PlannerService {
  constructor(
    @InjectModel(Media.name) private readonly media: Model<Media>,
    @InjectModel(Tag.name) private readonly tagModel: Model<Tag>,
    @InjectModel(Operation.name) private readonly operations: Model<Operation>,
    private readonly library: LibraryService,
    private readonly jobs: JobsService,
  ) {}

  private async keysOf(kind: 'person' | 'character'): Promise<Set<string>> {
    return new Set((await this.tagModel.find({ kind }, { key: 1 }).lean()).map((t) => t.key));
  }

  private async loadMedia(ids: string[]): Promise<MediaLean[]> {
    const unique = [...new Set(ids)];
    if (unique.length > MAX_PLAN_ITEMS) throw new BadRequestException(`At most ${MAX_PLAN_ITEMS} files per operation`);
    const bad = unique.find((id) => !isValidObjectId(id));
    if (bad) throw new BadRequestException(`Invalid media id "${bad}"`);
    const docs = (await this.media.find({ _id: { $in: unique } }).lean()) as MediaLean[];
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    const missing = unique.filter((id) => !byId.has(id));
    if (missing.length) throw new NotFoundException(`Unknown media: ${missing.slice(0, 5).join(', ')}`);
    return unique.map((id) => byId.get(id)!);
  }

  /** Bulk edit: tags, people, placement, description, favorite, date, location. */
  async planBulk(ids: string[], changes: Changes, options: { kind?: OperationKind; summary?: string } = {}): Promise<Plan> {
    const docs = await this.loadMedia(ids);
    const items = await this.planItems(docs, changes, {});
    return this.finish({
      kind: options.kind ?? 'bulk-edit',
      summary: options.summary ?? `Edit ${docs.length} file${docs.length === 1 ? '' : 's'}`,
      request: { ids: docs.map((d) => String(d._id)), changes },
      items,
    });
  }

  /**
   * Writes a capture date into files that have none (their date comes from
   * the modification time), e.g. the "Date taken" OneDrive keeps in the cloud.
   * Files with a date of their own are left alone.
   */
  async planDates(entries: Array<{ root: string; path: string; local: string; offset: string }>, label: string): Promise<Plan> {
    if (entries.length > MAX_PLAN_ITEMS) throw new BadRequestException(`At most ${MAX_PLAN_ITEMS} files per operation`);
    const docs = (await this.media
      .find({ $or: entries.map((e) => ({ root: e.root, path: e.path })) })
      .lean()) as MediaLean[];
    const byPath = new Map(docs.map((d) => [`${d.root}/${d.path}`, d]));
    const items: PlanItem[] = [];
    for (const entry of entries) {
      const doc = byPath.get(`${entry.root}/${entry.path}`);
      if (!doc) continue;
      if (doc.takenAtSource !== 'mtime') {
        items.push(this.skippedItem(doc, `Keeps its own date (${doc.takenAtSource ?? 'none'})`));
        continue;
      }
      items.push(...(await this.planItems([doc], { takenAt: { local: entry.local, offset: entry.offset } }, {})));
    }
    if (!items.length) throw new NotFoundException('None of these files is indexed; run a scan first');
    return this.finish({
      kind: 'bulk-edit',
      summary: `Set the capture date of ${items.filter((i) => !i.skipped).length} file(s) from ${label}`,
      request: { dates: entries.length, from: label },
      items,
    });
  }

  /** Different metadata changes for each file, as one operation (e.g. what a Google Photos export knows). */
  async planEach(entries: Map<string, Changes>, summary: string, request: Record<string, unknown>): Promise<Plan> {
    const docs = await this.loadMedia([...entries.keys()]);
    const items = await this.planItems(docs, (doc) => entries.get(String(doc._id))!, {});
    return this.finish({ kind: 'bulk-edit', summary, request, items });
  }

  /** Names the other photos of each group of similar ones after the best: "<best>_v2.jpg". All of a group are in one folder. `changes`: metadata for the best ones. */
  async planVersions(groups: Array<{ best: string; others: string[]; changes?: Changes | null }>, summary: string, request: Record<string, unknown>): Promise<Plan> {
    const docs = new Map((await this.loadMedia(groups.flatMap((g) => [g.best, ...g.others]))).map((d) => [String(d._id), d]));
    const items: PlanItem[] = [];
    const stems = new Map<string, Set<string>>();
    for (const group of groups) {
      const members = [group.best, ...group.others].map((id) => docs.get(id)).filter((d) => d != null);
      const best = docs.get(group.best);
      if (!best || members.length < 2) continue;
      const folder = posix.dirname(best.path) === '.' ? '' : posix.dirname(best.path);
      const abs = this.library.absPath(best.root, folder);
      // Any extension counts: a_v2.jpg and a_v2.png would look like the same version.
      let taken = stems.get(abs);
      if (!taken) {
        taken = new Set((await readdir(abs)).map((n) => n.slice(0, n.length - posix.extname(n).length).toLowerCase()));
        stems.set(abs, taken);
      }
      const used = taken;
      const names = await versionNames({ best: best.name, others: members.filter((d) => d !== best).map((d) => d.name) }, async (stem) =>
        used.has(stem.toLowerCase()),
      );
      for (const doc of members) {
        const name = names.get(doc.name);
        if (!name) continue;
        used.add(name.slice(0, name.length - posix.extname(name).length).toLowerCase());
        items.push({
          mediaId: String(doc._id),
          name: doc.name,
          type: doc.type,
          from: { root: doc.root, path: doc.path },
          to: { root: doc.root, path: folder ? `${folder}/${name}` : name },
          metadata: null,
          skipped: null,
          warnings: [],
          hash: doc.hash,
        });
      }
    }
    const changes = new Map(groups.flatMap((g) => (g.changes && docs.has(g.best) ? [[g.best, g.changes] as const] : [])));
    for (const item of await this.planItems([...changes.keys()].map((id) => docs.get(id)!), (doc) => changes.get(String(doc._id))!, {})) {
      // The best one may also get a new name, when another photo already was the main one.
      const renamed = items.findIndex((i) => i.mediaId === item.mediaId);
      if (renamed < 0) items.push(item);
      else if (!item.skipped) items[renamed] = { ...item, to: items[renamed].to };
    }
    return this.finish({ kind: changes.size ? 'bulk-edit' : 'rename', summary, request, items });
  }

  /** Gives a photo (an edited version) all the metadata of another one (the original). */
  async planCopyMetadata(fromId: string, toId: string): Promise<Plan> {
    if (fromId === toId) throw new BadRequestException('The original and the edited photo are the same file');
    const [from, to] = await this.loadMedia([fromId, toId]);
    for (const doc of [from, to]) {
      if (doc.missing) throw new BadRequestException(`${doc.path} is not in the library`);
      if (doc.type !== 'image') throw new BadRequestException(`${doc.name} is not a photo`);
    }
    if (!canWriteMetadata(to.path)) throw new BadRequestException(`${to.name}: this format cannot store metadata`);
    const real = await correctedExtensionOf(this.library.absPath(to.root, to.path));
    if (real) throw new BadRequestException(`${to.name} is really ${real.slice(1).toUpperCase()}: rename it to ${real} first`);
    const item: PlanItem = {
      mediaId: toId,
      name: to.name,
      type: to.type,
      from: { root: to.root, path: to.path },
      to: null,
      metadata: null,
      skipped: null,
      warnings: [],
      hash: to.hash,
      copyFrom: { root: from.root, path: from.path, hash: from.hash },
    };
    return this.finish({ kind: 'bulk-edit', summary: `Copy metadata from ${from.name} to ${to.name}`, request: { from: fromId, to: toId }, items: [item] });
  }

  private skippedItem(doc: MediaLean, reason: string): PlanItem {
    return {
      mediaId: String(doc._id),
      name: doc.name,
      type: doc.type,
      from: { root: doc.root, path: doc.path },
      to: null,
      metadata: null,
      skipped: reason,
      warnings: [],
      hash: doc.hash,
    };
  }

  /** Moves files from a source (inbox folder or root) into the library. */
  async planImport(
    source: { name: string; root: string; folder: string },
    options: { destination: string | null; mediaIds?: string[]; addTags?: string[] },
  ): Promise<Plan> {
    const dest = parseDestination(options.destination);
    const filter: Record<string, unknown> = { root: source.root, missing: false };
    if (source.folder) filter.path = { $regex: `^${escapeRegex(source.folder)}/` };
    if (options.mediaIds?.length) filter._id = { $in: options.mediaIds.filter(isValidObjectId) };
    const docs = (await this.media.find(filter).sort({ takenAt: 1 }).limit(MAX_PLAN_ITEMS + 1).lean()) as MediaLean[];
    if (docs.length > MAX_PLAN_ITEMS) throw new BadRequestException(`More than ${MAX_PLAN_ITEMS} files; import in batches`);
    const changes: Changes = {
      placement: { category: dest.category, subcategory: dest.subcategory },
      ...(options.addTags?.length ? { addTags: options.addTags } : {}),
    };
    const items = await this.planItems(docs, changes, { forceMove: true });
    const where = dest.category ? folderFor(dest.category, dest.subcategory, null) : this.library.unsortedFolder;
    return this.finish({
      kind: 'import',
      summary: `Import ${docs.length} file${docs.length === 1 ? '' : 's'} from ${source.name} to ${where}`,
      request: { source: source.name, ...options },
      items,
    });
  }

  private async planItems(
    docs: MediaLean[],
    changesOf: Changes | ((doc: MediaLean) => Changes),
    options: { forceMove?: boolean },
  ): Promise<PlanItem[]> {
    const [personKeys, characterKeys] = await Promise.all([this.keysOf('person'), this.keysOf('character')]);
    const taken = new Set<string>();
    const items: PlanItem[] = [];
    for (const doc of docs) {
      const item: PlanItem = {
        mediaId: String(doc._id),
        name: doc.name,
        type: doc.type,
        from: { root: doc.root, path: doc.path },
        to: null,
        metadata: null,
        skipped: null,
        warnings: [],
        hash: doc.hash,
      };
      items.push(item);
      if (doc.missing) {
        item.skipped = 'File is missing from disk';
        continue;
      }
      const changes = typeof changesOf === 'function' ? changesOf(doc) : changesOf;
      const before = stateOf(doc);
      const { after, warnings, placementRequested } = applyChanges(before, changes, { personKeys, characterKeys });
      item.warnings.push(...warnings);

      const diff = metadataDiff(before, after);
      if (diff && diff.after.takenAt === undefined && after.takenAt && doc.takenAtSource === 'mtime') {
        // The date came from the modification time, which this write resets:
        // store it in the file so the photo keeps it.
        diff.before.takenAt = null;
        diff.before.takenAtOffset = null;
        diff.after.takenAt = after.takenAt;
        diff.after.takenAtOffset = after.takenAtOffset;
      }
      if (diff) {
        if (canWriteMetadata(doc.path)) item.metadata = diff;
        else item.warnings.push('This format cannot store metadata; only the folder changes');
      }

      if (placementRequested || options.forceMove) {
        const target = this.targetFor(doc, after, Boolean(changes.placement));
        // A moved file gets a normalized name (see file-naming.ts).
        if (target) item.to = await this.normalizedTarget(doc, after, target, taken);
      }
      if (!item.to && !item.metadata) item.skipped = 'Nothing to change';
    }
    return items;
  }

  /** Where a file belongs after the change, or null when it stays. */
  private targetFor(doc: Media, after: EditableState, placementGiven: boolean): { root: string; path: string } | null {
    let folder: string;
    if (after.category) folder = folderFor(after.category, after.subcategory, after.primaryTag);
    else if (placementGiven) folder = this.library.unsortedFolder;
    else return null; // e.g. a primary tag on a file that has no category yet.
    const root = this.library.libraryRoot;
    const currentFolder = posix.dirname(doc.path) === '.' ? '' : posix.dirname(doc.path);
    if (root === doc.root && folder === currentFolder) return null;
    return { root, path: folder ? `${folder}/${doc.name}` : doc.name };
  }

  /**
   * Same folder as `target`, with the normalized name and the first free
   * index (on disk and in this plan).
   */
  private async normalizedTarget(
    doc: Media,
    state: EditableState,
    target: { root: string; path: string },
    taken: Set<string>,
  ): Promise<{ root: string; path: string }> {
    const folder = posix.dirname(target.path) === '.' ? '' : posix.dirname(target.path);
    const base = normalizedBase(state);
    const current = this.library.absPath(doc.root, doc.path);
    // A file saved with the wrong extension (a JPEG named .png) gets the real one: it is renamed anyway.
    const corrected = doc.type === 'image' ? await correctedExtensionOf(current).catch(() => null) : null;
    const ext = corrected ?? posix.extname(doc.name);
    const path = await freeNormalizedPath(folder, base, ext, async (p) => {
      const abs = this.library.absPath(target.root, p);
      if (taken.has(abs)) return true;
      return abs !== current && (await exists(abs));
    });
    taken.add(this.library.absPath(target.root, path));
    return { root: target.root, path };
  }

  /**
   * Renames the files of a folder (and its subfolders) to the normalized
   * name, in place, oldest first. Files that already follow it are skipped.
   */
  async planNormalize(root: string, folder: string): Promise<Plan> {
    const clean = folder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const filter: Record<string, unknown> = { root, missing: false };
    if (clean) filter.path = { $regex: `^${escapeRegex(clean)}/` };
    const docs = (await this.media.find(filter).sort({ takenAt: 1, _id: 1 }).limit(MAX_PLAN_ITEMS + 1).lean()) as MediaLean[];
    if (docs.length > MAX_PLAN_ITEMS) throw new BadRequestException(`More than ${MAX_PLAN_ITEMS} files; normalize a smaller folder`);
    if (!docs.length) throw new NotFoundException(`No indexed files in ${root}/${clean}`);
    const taken = new Set<string>();
    const items: PlanItem[] = [];
    for (const doc of docs) {
      const item: PlanItem = {
        mediaId: String(doc._id),
        name: doc.name,
        type: doc.type,
        from: { root: doc.root, path: doc.path },
        to: null,
        metadata: null,
        skipped: null,
        warnings: [],
        hash: doc.hash,
      };
      items.push(item);
      const state = stateOf(doc);
      if (this.library.isTrashPath(doc.path)) item.skipped = 'In the trash';
      else if (looksNormalized(versionOf(doc.name) ? `${versionOf(doc.name)}.x` : '')) item.skipped = 'A version of another photo (_v2): keeps its name';
      else if (hasNormalizedName(doc.name, normalizedBase(state))) item.skipped = 'Already normalized';
      // The modification time changes when a file is copied or written: no reason to replace the date in its name.
      else if (doc.takenAtSource === 'mtime' && looksNormalized(doc.name)) item.skipped = 'No date of its own: keeps its name';
      else item.to = await this.normalizedTarget(doc, state, { root: doc.root, path: doc.path }, taken);
    }
    return this.finish({
      kind: 'rename',
      summary: `Normalize names in ${root}/${clean || '(root)'}`,
      request: { root, folder: clean },
      items,
    });
  }

  /** Predicts the " (n)" suffix the move will get. */
  private async freeTarget(target: { root: string; path: string }, taken: Set<string>, item: PlanItem) {
    const abs = this.library.absPath(target.root, target.path);
    const free = await uniquePath(abs, taken);
    taken.add(free);
    if (free === abs) return target;
    const path = this.library.relPath(target.root, free);
    item.warnings.push(`A file named "${posix.basename(target.path)}" already exists there; it will be saved as "${posix.basename(path)}"`);
    return { root: target.root, path };
  }

  /**
   * Delete = move to the trash folder at the top of the file's root, keeping
   * its path (e.g. "_Trash/Camera/Trips/IMG_1.jpg"). The file disappears from
   * the gallery and the operation can be undone; emptying the trash is done
   * by hand in Explorer.
   */
  async planDelete(ids: string[]): Promise<Plan> {
    const docs = await this.loadMedia(ids);
    const taken = new Set<string>();
    const items: PlanItem[] = [];
    for (const doc of docs) {
      const item: PlanItem = {
        mediaId: String(doc._id),
        name: doc.name,
        type: doc.type,
        from: { root: doc.root, path: doc.path },
        to: null,
        metadata: null,
        skipped: null,
        warnings: [],
        hash: doc.hash,
      };
      items.push(item);
      if (this.library.isTrashPath(doc.path)) item.skipped = 'Already in the trash';
      else if (doc.missing) item.skipped = 'File is missing from disk';
      else item.to = await this.freeTarget({ root: doc.root, path: `${this.library.trashFolder}/${doc.path}` }, taken, item);
    }
    return this.finish({
      kind: 'delete',
      summary: `Delete ${docs.length === 1 ? docs[0].name : `${docs.length} files`} (move to ${this.library.trashFolder})`,
      request: { ids: docs.map((d) => String(d._id)) },
      items,
    });
  }

  /** Editor: crop and/or resize a photo into a new JPEG next to it. */
  async planEdit(id: string, edit: EditRequest): Promise<Plan> {
    const [doc] = await this.loadMedia([id]);
    if (doc.type !== 'image') throw new BadRequestException('Only photos can be edited');
    if (doc.missing) throw new BadRequestException('The file is missing from disk');
    if (!doc.width || !doc.height) throw new BadRequestException('Unknown image size; run Sync first');
    const rect = cropPixels(doc.width, doc.height, edit.crop);
    const size = outputSize(rect.width, rect.height, edit.resize);
    const item: PlanItem = {
      mediaId: String(doc._id),
      name: doc.name,
      type: doc.type,
      from: { root: doc.root, path: doc.path },
      to: null,
      metadata: null,
      skipped: null,
      warnings: [],
      hash: doc.hash,
      edit: { crop: edit.crop ?? null, resize: edit.resize ?? null, width: size.width, height: size.height },
    };
    if (!edit.crop && size.width === doc.width && size.height === doc.height) {
      item.skipped = 'The photo is already that size (photos are never enlarged)';
    } else {
      item.to = await this.freeTarget({ root: doc.root, path: editedName(doc.path) }, new Set(), item);
      if (doc.motionPhoto) item.warnings.push('Motion photo: the copy is a still photo; the original keeps its video');
      if (isHeic(doc.path)) item.warnings.push('HEIC: the copy is saved as JPEG');
      if (edit.resize && 'longSide' in edit.resize && edit.resize.longSide > Math.max(rect.width, rect.height)) {
        item.warnings.push('Photos are never enlarged; the copy keeps the cropped size');
      }
    }
    return this.finish({
      kind: 'edit',
      summary: `Edit ${doc.name} (${size.width}×${size.height})`,
      request: { id, edit },
      items: [item],
    });
  }

  /** Reverse plan of an operation, built from the steps that were applied. */
  async planUndo(operationId: string): Promise<Plan> {
    const op = await this.findOperation(operationId);
    if (op.kind === 'undo') throw new BadRequestException('An undo cannot be undone; make the change again instead');
    if (op.undoneBy) throw new ConflictException('This operation was already undone');
    if (!['done', 'partial', 'failed'].includes(op.status)) throw new ConflictException(`Operation is ${op.status}`);
    const ids = op.steps.map((s) => s.mediaId).filter(isValidObjectId);
    const docs = new Map(((await this.media.find({ _id: { $in: ids } }).lean()) as MediaLean[]).map((d) => [String(d._id), d]));
    const taken = new Set<string>();
    const items: PlanItem[] = [];
    for (const step of [...op.steps].reverse()) {
      const applied = step.applied ?? [];
      if (!applied.length) continue;
      if (step.created && applied.includes('created')) {
        items.push(await this.planRemoveCreated(step));
        continue;
      }
      const doc = docs.get(step.mediaId);
      const item: PlanItem = {
        mediaId: step.mediaId,
        name: step.name,
        type: doc?.type ?? 'image',
        from: doc ? { root: doc.root, path: doc.path } : { root: step.move?.toRoot ?? '', path: step.move?.toPath ?? '' },
        to: null,
        metadata: null,
        skipped: null,
        warnings: [],
        hash: step.hashAfter ?? step.hash,
        expectHash: step.hashAfter,
        restores: step.hash,
      };
      items.push(item);
      if (!doc || (doc.missing && !this.library.isTrashPath(doc.path))) {
        item.skipped = 'File is no longer in the library';
        continue;
      }
      if (step.hashAfter && doc.hash !== step.hashAfter) {
        item.skipped = 'File changed after the operation; undo it by hand';
        continue;
      }
      if (applied.includes('metadata') && step.metadata) {
        item.metadata = { before: step.metadata.after, after: step.metadata.before };
      }
      if (applied.includes('move') && step.move) {
        item.to = await this.freeTarget({ root: step.move.root, path: step.move.fromPath }, taken, item);
      }
      if (applied.includes('copied') && step.backup) item.restoreFrom = step.backup;
      if (!item.to && !item.metadata && !item.restoreFrom) item.skipped = 'Nothing to undo';
    }
    return this.finish({
      kind: 'undo',
      summary: `Undo: ${op.summary}`,
      request: { operationId },
      items,
      undoOf: operationId,
    });
  }

  /** Undo of an edit: delete the copy, but only while it is unchanged. */
  private async planRemoveCreated(step: OperationStep): Promise<PlanItem> {
    const created = step.created!;
    const doc = created.mediaId && isValidObjectId(created.mediaId) ? await this.media.findById(created.mediaId).lean() : null;
    const item: PlanItem = {
      mediaId: created.mediaId ?? '',
      name: posix.basename(created.path),
      type: 'image',
      from: { root: created.root, path: doc?.path ?? created.path },
      to: null,
      metadata: null,
      skipped: null,
      warnings: [],
      hash: step.hashAfter ?? '',
      expectHash: step.hashAfter,
      remove: { root: created.root, path: doc?.path ?? created.path },
    };
    if (!doc || doc.missing) item.skipped = 'The edited copy is no longer in the library';
    else if (doc.hash !== step.hashAfter) item.skipped = 'The edited copy was changed; delete it by hand if you want';
    else item.warnings.push('The edited copy will be deleted; the original is not touched');
    return item;
  }

  async findOperation(id: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Operation not found');
    const op = await this.operations.findById(id).lean();
    if (!op) throw new NotFoundException('Operation not found');
    return op;
  }

  private finish(input: Omit<Plan, 'writable' | 'counts' | 'warnings'>): Plan {
    const active = input.items.filter((i) => !i.skipped);
    const warnings: string[] = [];
    if (!this.library.writable) warnings.push('The library is read-only (MEDIA_MODE=ro): this is a preview only');
    return {
      ...input,
      writable: this.library.writable,
      counts: {
        total: input.items.length,
        moves: active.filter((i) => i.to && !i.edit).length,
        metadata: active.filter((i) => i.metadata || i.copyFrom || i.restoreFrom).length,
        skipped: input.items.length - active.length,
      },
      warnings,
    };
  }

  /** Stores the plan as an operation and queues it. Only files that change become steps. */
  async execute(plan: Plan): Promise<{ operationId: string | null; plan: Plan }> {
    this.library.assertWritable();
    const steps: OperationStep[] = plan.items
      .filter((i) => !i.skipped)
      .map((i) => ({
        mediaId: i.mediaId,
        name: i.name,
        hash: i.expectHash ?? i.hash,
        ...(i.restores ? { restores: i.restores } : {}),
        ...(i.edit && i.to ? { edit: i.edit, created: { root: i.to.root, path: i.to.path } } : {}),
        ...(i.remove ? { remove: i.remove } : {}),
        ...(i.copyFrom ? { copyFrom: i.copyFrom } : {}),
        ...(i.restoreFrom ? { restoreFrom: i.restoreFrom } : {}),
        ...(i.to && !i.edit ? { move: { root: i.from.root, fromPath: i.from.path, toRoot: i.to.root, toPath: i.to.path } } : {}),
        ...(i.metadata ? { metadata: i.metadata as OperationStep['metadata'] } : {}),
        status: 'pending' as const,
      }));
    if (!steps.length) return { operationId: null, plan };
    if (plan.undoOf) {
      // Claim the original atomically so two undos cannot run.
      const claimed = await this.operations.updateOne(
        { _id: plan.undoOf, undoneBy: null },
        { $set: { undoneBy: 'pending' } },
      );
      if (!claimed.modifiedCount) throw new ConflictException('This operation was already undone');
    }
    const op = await this.operations.create({
      kind: plan.kind,
      status: 'pending',
      summary: plan.summary,
      request: plan.request,
      steps,
      undoOf: plan.undoOf ?? null,
    });
    if (plan.undoOf) await this.operations.updateOne({ _id: plan.undoOf }, { $set: { undoneBy: String(op._id) } });
    await this.jobs.enqueueOperation(String(op._id));
    return { operationId: String(op._id), plan };
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
