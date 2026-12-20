import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { addMissingEoi, isMissingEoiError } from '../common/jpeg-eoi.js';
import { hashFile } from '../common/hash.js';
import { dirname, extname, join, resolve } from 'node:path';
import { exists, pruneEmptyDirs, safeMove } from '../common/safe-fs.js';
import { Media } from '../database/schemas/media.schema.js';
import { Operation, type OperationStatus, type OperationStep } from '../database/schemas/operation.schema.js';
import { Tag } from '../database/schemas/tag.schema.js';
import { LibraryService } from '../library/library.service.js';
import { ScannerService } from '../library/scanner.service.js';
import { MetadataService } from '../metadata/metadata.service.js';
import { JobsService } from '../queue/jobs.service.js';
import { ThumbsService } from '../thumbs/thumbs.service.js';
import { exifFallbackProblem, isDamagedExifError, tagsToWrite, withoutExifTags, type WriteTags } from './metadata-writer.js';
import { correctedExtensionOf } from '../common/file-signature.js';
import { MetadataCopyService } from './metadata-copy.service.js';
import { PhotoEditorService } from './photo-editor.service.js';
import { unlink } from 'node:fs/promises';

/**
 * Executes stored operations step by step (worker only, one at a time).
 *
 * Each step first checks that the file still has the content hash it was
 * planned against, then writes metadata, then moves the file (never
 * overwriting; across volumes: copy, verify the hash, delete).
 */
@Injectable()
export class OperationRunnerService {
  private readonly logger = new Logger(OperationRunnerService.name);

  constructor(
    @InjectModel(Operation.name) private readonly operations: Model<Operation>,
    @InjectModel(Media.name) private readonly media: Model<Media>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    private readonly library: LibraryService,
    private readonly metadata: MetadataService,
    private readonly scanner: ScannerService,
    private readonly thumbs: ThumbsService,
    private readonly metadataCopy: MetadataCopyService,
    private readonly jobs: JobsService,
    private readonly editor: PhotoEditorService,
  ) {}

  /**
   * Called when the worker starts: an operation still marked running was cut
   * off by a restart, and run() never picks it up again. Its remaining steps
   * are marked failed so it closes as partial (or failed) and can be undone.
   * The first of them may have been half written: its message says so.
   */
  /** Set on shutdown: the file being written is finished, no new one is started. */
  private stopping = false;

  onModuleDestroy(): void {
    this.stopping = true;
  }

  async recoverInterrupted(): Promise<void> {
    const ops = await this.operations.find({ status: 'running' });
    for (const op of ops) {
      let first = true;
      for (const step of op.steps) {
        if (step.status !== 'pending') continue;
        step.status = 'failed';
        step.error = first
          ? 'Interrupted: the worker stopped while this file was being changed. Check the file before trying again.'
          : 'Not run: the worker stopped before this file.';
        first = false;
      }
      const done = op.steps.filter((s) => s.status === 'done').length;
      const status: OperationStatus =
        done === op.steps.length ? 'done' : done === 0 && !op.steps.some((s) => s.applied?.length) ? 'failed' : 'partial';
      await this.operations.updateOne({ _id: op._id }, { $set: { steps: op.steps, status } });
      await this.finishUndo(op.undoOf, status, String(op._id));
      this.logger.warn(`Operation ${String(op._id)} was interrupted by a restart: marked ${status} (${done}/${op.steps.length})`);
    }
  }

  async run(operationId: string): Promise<OperationStatus> {
    const op = await this.operations.findById(operationId);
    if (!op) throw new Error(`Operation ${operationId} not found`);
    if (op.status !== 'pending') return op.status;
    try {
      this.library.assertWritable();
    } catch (err) {
      await this.operations.updateOne({ _id: op._id }, { $set: { status: 'failed', error: (err as Error).message } });
      await this.finishUndo(op.undoOf, 'failed', operationId);
      return 'failed';
    }
    await this.operations.updateOne({ _id: op._id }, { $set: { status: 'running' } });
    // Undoing a tag rename / kind change: restore the tag record first, so the
    // files are re-indexed with the right rule (people are never primary tags).
    if (op.undoOf) await this.restoreTagRecord(op.undoOf, 'previous');
    this.logger.log(`Running operation ${operationId}: ${op.summary}`);

    const steps = op.steps.map((s) => ({ ...s }));
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (step.status !== 'pending') continue;
      if (this.stopping) {
        step.status = 'failed';
        step.error = 'Not run: the worker was stopping.';
        await this.operations.updateOne({ _id: op._id }, { $set: { [`steps.${i}`]: step } });
        continue;
      }
      try {
        await this.runStep(step);
        step.status = 'done';
        if (step.restores && step.hashAfter) await this.relinkEarlier(step.mediaId, step.restores, step.hashAfter);
      } catch (err) {
        step.status = 'failed';
        step.error = (err as Error).message.slice(0, 500);
        this.logger.warn(`Step ${step.name} failed: ${step.error}`);
      }
      await this.operations.updateOne({ _id: op._id }, { $set: { [`steps.${i}`]: step } });
    }

    const done = steps.filter((s) => s.status === 'done').length;
    const status: OperationStatus = done === steps.length ? 'done' : done === 0 && !steps.some((s) => s.applied?.length) ? 'failed' : 'partial';
    await this.operations.updateOne({ _id: op._id }, { $set: { status } });
    await this.finishUndo(op.undoOf, status, operationId);
    this.logger.log(`Operation ${operationId} ${status} (${done}/${steps.length})`);
    return status;
  }

  /**
   * Rewriting metadata never restores the exact bytes, so after an undo the
   * file has a new hash. Earlier operations that left the file in the state
   * the undo restored now point at that hash, so they can still be undone.
   */
  private async relinkEarlier(mediaId: string, oldHash: string, newHash: string) {
    if (oldHash === newHash) return;
    await this.operations.updateMany(
      { steps: { $elemMatch: { mediaId, hashAfter: oldHash } } },
      { $set: { 'steps.$[s].hashAfter': newHash } },
      { arrayFilters: [{ 's.mediaId': mediaId, 's.hashAfter': oldHash }] },
    );
  }

  /** Sets the tag record an operation changed to its state before ('previous') or after ('next'). */
  private async restoreTagRecord(operationId: string, which: 'previous' | 'next') {
    const original = await this.operations.findById(operationId, { request: 1 }).lean();
    const previous = original?.request?.previousTag as Tag | undefined;
    const next = original?.request?.nextTag as Tag | undefined;
    if (!previous || !next) return;
    const [target, other] = which === 'previous' ? [previous, next] : [next, previous];
    if (other.key !== target.key) await this.tags.deleteOne({ key: other.key });
    await this.tags.updateOne({ key: target.key }, { $set: { name: target.name, kind: target.kind } }, { upsert: true });
  }

  /** Marks the operation an undo reverted. */
  private async finishUndo(undoOf: string | null, status: OperationStatus, undoId: string) {
    if (!undoOf) return;
    if (status === 'failed') {
      // Nothing was reverted: allow another undo attempt and keep the tag record as it was.
      await this.operations.updateOne({ _id: undoOf, undoneBy: undoId }, { $set: { undoneBy: null } });
      await this.restoreTagRecord(undoOf, 'next');
      return;
    }
    await this.operations.updateOne(
      { _id: undoOf },
      { $set: { status: status === 'done' ? 'undone' : 'partially-undone', undoneBy: undoId } },
    );

  }

  private async runStep(step: OperationStep): Promise<void> {
    step.applied = [];
    const doc = await this.media.findById(step.mediaId).lean();
    if (!doc || (doc.missing && !this.library.isTrashPath(doc.path))) throw new Error('File is no longer in the library');
    if (step.remove) return this.removeCreated(step, doc);
    if (step.edit && step.created) return this.createEdit(step, doc);
    if (step.move && (doc.root !== step.move.root || doc.path !== step.move.fromPath)) {
      throw new Error('File was moved since the plan was made; preview again');
    }
    let root = doc.root;
    let path = doc.path;
    let abs = this.library.absPath(root, path);
    if (!(await exists(abs))) throw new Error('File not found on disk; run Sync');
    const originalHash = await hashFile(abs);
    if (originalHash !== step.hash) throw new Error('File changed since the plan was made; run Sync and preview again');
    let hash = originalHash;
    if (step.copyFrom || step.restoreFrom) return this.copyMetadata(step, root, path, originalHash);

    // A file whose extension does not match its content (a JPEG named .png): ExifTool
    // refuses to write it. A move gives it the right extension, so it moves first.
    const wrongExtension = doc.type === 'image' && step.metadata ? await correctedExtensionOf(abs) : null;
    if (wrongExtension && !(step.move && extname(step.move.toPath).toLowerCase() === wrongExtension)) {
      throw new Error(
        `This file is really ${wrongExtension.slice(1).toUpperCase()} but named ${extname(abs)}, so its metadata can't be written ` +
          `in place. Move it to another folder (it gets the right extension), or rename it to ${wrongExtension} and run Sync.`,
      );
    }

    const writeMetadata = async () => {
      if (!step.metadata) return;
      // Other apps' hierarchical keywords are kept: read them right before writing.
      const hierarchy =
        step.metadata.after.characters !== undefined
          ? ((await this.metadata.exiftool.read(abs)) as { HierarchicalSubject?: unknown }).HierarchicalSubject
          : undefined;
      const tags = tagsToWrite(step.metadata.after, { path, type: doc.type, hierarchy });
      if (!Object.keys(tags).length) return;
      const dateChanged =
        step.metadata.after.takenAt !== undefined &&
        (step.metadata.after.takenAt !== (step.metadata.before.takenAt ?? null) ||
          (step.metadata.after.takenAtOffset ?? null) !== (step.metadata.before.takenAtOffset ?? null));
      await this.writeTags(abs, tags, dateChanged);
      hash = await hashFile(abs);
      step.applied!.push('metadata');
      step.hashAfter = hash;
    };
    const move = async () => {
      if (!step.move) return;
      const target = this.library.absPath(step.move.toRoot, step.move.toPath);
      const result = await safeMove(abs, target, hash);
      step.applied!.push('move');
      await this.pruneSource(root, dirname(abs));
      root = step.move.toRoot;
      path = this.library.relPath(root, result.to);
      abs = result.to;
      // Record where it really went (a " (n)" suffix may have been added).
      step.move = { ...step.move, toPath: path };
    };

    try {
      if (wrongExtension) {
        await move();
        await writeMetadata();
      } else {
        await writeMetadata();
        await move();
      }
    } finally {
      if (step.applied.length) await this.refresh(step.mediaId, root, path, originalHash, step);
    }
  }

  /**
   * Writes the tags in place: ExifTool rewrites the same file instead of replacing it, so
   * Windows keeps its creation date (a replaced file gets a new one). When the file's EXIF
   * block is damaged, the EXIF tags are left out if nothing would be lost (see
   * exifFallbackProblem); XMP and IPTC carry the names.
   * Samsung panoramas lack the JPEG end marker ExifTool needs: it is added first.
   */
  private async writeTags(abs: string, tags: WriteTags, dateChanged: boolean): Promise<void> {
    try {
      await this.writeTagsOnce(abs, tags, dateChanged);
    } catch (error) {
      if (!isMissingEoiError(error)) throw error;
      const revert = await addMissingEoi(abs);
      if (!revert) throw new Error('The JPEG has no end marker (it may be cut off), so its metadata cannot be written');
      try {
        await this.writeTagsOnce(abs, tags, dateChanged);
      } catch (second) {
        await revert();
        throw second;
      }
      this.logger.log(`Added the missing JPEG end marker to ${abs}`);
    }
  }

  private async writeTagsOnce(abs: string, tags: WriteTags, dateChanged: boolean): Promise<void> {
    const args = { writeArgs: ['-overwrite_original_in_place'] };
    try {
      await this.metadata.writer.write(abs, tags as never, args);
    } catch (error) {
      const rest = withoutExifTags(tags);
      if (!isDamagedExifError(error) || Object.keys(rest).length === Object.keys(tags).length) throw error;
      // Only what the EXIF block itself says: a date in XMP can be replaced.
      const current = (await this.metadata.exiftool.readRaw(abs, { readArgs: ['-EXIF:all'] })) as Parameters<typeof exifFallbackProblem>[1];
      const problem = exifFallbackProblem(tags, current, dateChanged);
      if (problem) throw new Error(`The file's EXIF block is damaged: ${problem}`);
      this.logger.warn(`Damaged EXIF in ${abs}: wrote XMP and IPTC only`);
      await this.metadata.writer.write(abs, rest as never, args);
    }
  }

  /** Takes the metadata of another photo, or (undo) puts the untouched file back. */
  private async copyMetadata(step: OperationStep, root: string, path: string, hash: string): Promise<void> {
    const abs = this.library.absPath(root, path);
    if (step.restoreFrom) {
      const backup = this.library.absPath(step.restoreFrom.root, step.restoreFrom.path);
      if (!(await exists(backup))) throw new Error(`The untouched file is no longer in the trash (${step.restoreFrom.path})`);
      if (step.restores && (await hashFile(backup)) !== step.restores) throw new Error('The untouched file in the trash was changed; restore it by hand');
      await this.metadataCopy.restore(backup, abs);
      step.applied!.push('copied');
      await this.refresh(step.mediaId, root, path, hash, step);
      await unlink(backup);
      return;
    }
    const from = step.copyFrom!;
    const source = this.library.absPath(from.root, from.path);
    if (!(await exists(source))) throw new Error('The original is not on disk; run Sync');
    if ((await hashFile(source)) !== from.hash) throw new Error('The original changed since the plan was made; run Sync and preview again');
    const { backup, turned } = await this.metadataCopy.apply(source, abs, this.library.absPath(root, `${this.library.trashFolder}/${path}`));
    step.backup = { root, path: this.library.relPath(root, backup) };
    step.applied!.push('copied');
    await this.refresh(step.mediaId, root, path, hash, step, !turned);
  }

  /** Editor: writes the cropped / resized copy and indexes it. */
  private async createEdit(step: OperationStep, doc: Media & { _id: unknown }): Promise<void> {
    const source = this.library.absPath(doc.root, doc.path);
    if (!(await exists(source))) throw new Error('File not found on disk; run Sync');
    if ((await hashFile(source)) !== step.hash) throw new Error('File changed since the plan was made; preview again');
    const created = step.created!;
    const target = this.library.absPath(created.root, created.path);
    const result = await this.editor.render(source, target, {
      crop: step.edit!.crop ?? undefined,
      resize: step.edit!.resize ?? undefined,
    });
    const path = this.library.relPath(created.root, result.path);
    step.applied!.push('created');
    step.created = { root: created.root, path };
    const indexed = await this.scanner.indexNewFile(created.root, path);
    step.created.mediaId = indexed.id;
    step.hashAfter = indexed.hash;
    await this.jobs.enqueueThumbs([indexed.id], { priority: 1 });
  }

  /** Undo of an edit: deletes the copy NamelessGallery created, if it is unchanged. */
  private async removeCreated(step: OperationStep, doc: Media & { _id: unknown }): Promise<void> {
    const remove = step.remove!;
    if (doc.root !== remove.root || doc.path !== remove.path) throw new Error('The edited copy was moved; delete it by hand');
    const abs = this.library.absPath(remove.root, remove.path);
    if (!(await exists(abs))) throw new Error('The edited copy is not on disk');
    if ((await hashFile(abs)) !== step.hash) throw new Error('The edited copy was changed; delete it by hand');
    await unlink(abs);
    step.applied!.push('removed');
    await this.media.deleteOne({ _id: doc._id });
  }

  /** Removes folders a move left empty, except inbox and unsorted folders. */
  private async pruneSource(root: string, dir: string) {
    const rootPath = resolve(this.library.rootPath(root));
    const keep = new Set(
      root === this.library.libraryRoot
        ? [...this.library.inboxFolders, this.library.unsortedFolder].map((f) => join(rootPath, f))
        : [],
    );
    await pruneEmptyDirs(resolve(dir), rootPath, keep).catch(() => undefined);
  }

  /** Updates the index and reuses the thumbnails (pixels did not change). */
  private async refresh(mediaId: string, root: string, path: string, oldHash: string, step: OperationStep, keepThumbs = true) {
    const { hash } = await this.scanner.refreshFile(mediaId, root, path);
    step.hashAfter = hash;
    const adopted = keepThumbs ? await this.thumbs.adopt(oldHash, hash) : { thumbs: false };
    await this.media.updateOne(
      { _id: mediaId },
      { $set: { thumbsReady: adopted.thumbs, thumbError: null } },
    );
    if (!adopted.thumbs) await this.jobs.enqueueThumbs([mediaId]);
  }
}
