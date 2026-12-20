import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export type OperationKind = 'import' | 'bulk-edit' | 'edit' | 'delete' | 'rename' | 'undo';
export type OperationStatus = 'pending' | 'running' | 'done' | 'partial' | 'failed' | 'undone' | 'partially-undone';

/** One reversible step. Steps are undone in reverse order. */
export interface OperationStep {
  mediaId: string;
  /** File name, for display. */
  name: string;
  /** Content hash the file must have when the step runs (it was planned against it). */
  hash: string;
  /** Content hash after the step ran. Undo expects the file to still have it. */
  hashAfter?: string;
  /** Undo only: the hash the file had before the undone step; earlier operations expect it. */
  restores?: string;
  /** Parts that were applied, so a step that failed halfway can still be undone. */
  applied?: Array<'metadata' | 'move' | 'created' | 'removed' | 'copied'>;
  /** Present when the file moved: root-relative paths. */
  move?: { root: string; fromPath: string; toRoot: string; toPath: string };
  /** Present when metadata changed: values before and after (normalized fields). */
  metadata?: { before: Record<string, unknown>; after: Record<string, unknown> };
  /** Takes every metadata tag of another file (with this hash); `backup` is the untouched file, in the trash. */
  copyFrom?: { root: string; path: string; hash: string };
  backup?: { root: string; path: string };
  /** Undo of a metadata copy: the file to put back. */
  restoreFrom?: { root: string; path: string };
  /** Editor: crop / resize applied to the source to create `created`. */
  edit?: {
    crop: { x: number; y: number; width: number; height: number } | null;
    resize: { percent: number } | { longSide: number } | { width: number } | { height: number } | null;
    width: number;
    height: number;
  };
  /** Present when a new file was created (editor): root-relative path. */
  created?: { root: string; path: string; mediaId?: string };
  /** Undo of an edit: the created file to delete (only if its hash still matches). */
  remove?: { root: string; path: string };
  status: 'pending' | 'done' | 'failed' | 'undone' | 'skipped';
  error?: string;
}

@Schema({ collection: 'operations', timestamps: true })
export class Operation {
  @Prop({ required: true, enum: ['import', 'bulk-edit', 'edit', 'delete', 'rename', 'undo'] }) kind!: OperationKind;
  @Prop({ required: true, default: 'pending' }) status!: OperationStatus;
  /** Short human readable summary, e.g. "Import 12 files from Camera Roll". */
  @Prop({ required: true }) summary!: string;
  /** Request that produced the plan (for auditing). */
  @Prop({ type: Object, default: {} }) request!: Record<string, unknown>;
  @Prop({ type: Array, default: [] }) steps!: OperationStep[];
  @Prop({ type: String, default: null }) undoOf!: string | null;
  @Prop({ type: String, default: null }) undoneBy!: string | null;
  @Prop({ type: String, default: null }) error!: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type OperationDocument = HydratedDocument<Operation>;
export const OperationSchema = SchemaFactory.createForClass(Operation);
OperationSchema.index({ createdAt: -1 });
