import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { hashFile } from '../common/hash.js';
import { dirname, join, resolve } from 'node:path';
import { exists, pruneEmptyDirs, safeMove } from '../common/safe-fs.js';
import { Media } from '../database/schemas/media.schema.js';
import { Operation, type OperationStatus, type OperationStep } from '../database/schemas/operation.schema.js';
import { LibraryService } from '../library/library.service.js';
import { ScannerService } from '../library/scanner.service.js';
import { MetadataService } from '../metadata/metadata.service.js';
import { JobsService } from '../queue/jobs.service.js';
import { ThumbsService } from '../thumbs/thumbs.service.js';
import { tagsToWrite } from './metadata-writer.js';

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
    private readonly library: LibraryService,
    private readonly metadata: MetadataService,
    private readonly scanner: ScannerService,
    private readonly thumbs: ThumbsService,
    private readonly jobs: JobsService,
  ) {}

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
    this.logger.log(`Running operation ${operationId}: ${op.summary}`);

    const steps = op.steps.map((s) => ({ ...s }));
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (step.status !== 'pending') continue;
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

  /** Marks the operation an undo reverted. */
  private async finishUndo(undoOf: string | null, status: OperationStatus, undoId: string) {
    if (!undoOf) return;
    if (status === 'failed') {
      // Nothing was reverted: allow another undo attempt.
      await this.operations.updateOne({ _id: undoOf, undoneBy: undoId }, { $set: { undoneBy: null } });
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
    if (!doc || doc.missing) throw new Error('File is no longer in the library');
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

    try {
      if (step.metadata) {
        const tags = tagsToWrite(step.metadata.after, { path, type: doc.type });
        if (Object.keys(tags).length) {
          await this.metadata.exiftool.write(abs, tags as never, { writeArgs: ['-overwrite_original'] });
          hash = await hashFile(abs);
          step.applied.push('metadata');
          step.hashAfter = hash;
        }
      }
      if (step.move) {
        const target = this.library.absPath(step.move.toRoot, step.move.toPath);
        const result = await safeMove(abs, target, hash);
        step.applied.push('move');
        await this.pruneSource(root, dirname(abs));
        root = step.move.toRoot;
        path = this.library.relPath(root, result.to);
        abs = result.to;
        // Record where it really went (a " (n)" suffix may have been added).
        step.move = { ...step.move, toPath: path };
      }
    } finally {
      if (step.applied.length) await this.refresh(step.mediaId, root, path, originalHash, step);
    }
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
  private async refresh(mediaId: string, root: string, path: string, oldHash: string, step: OperationStep) {
    const { hash } = await this.scanner.refreshFile(mediaId, root, path);
    step.hashAfter = hash;
    const adopted = await this.thumbs.adopt(oldHash, hash);
    await this.media.updateOne(
      { _id: mediaId },
      { $set: { thumbsReady: adopted.thumbs, thumbError: null, transcodeReady: adopted.transcode } },
    );
    if (!adopted.thumbs) await this.jobs.enqueueThumbs([mediaId]);
  }
}
