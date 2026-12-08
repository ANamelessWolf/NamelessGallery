import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export type OperationKind = 'import' | 'bulk-edit' | 'edit' | 'undo';
export type OperationStatus = 'pending' | 'running' | 'done' | 'failed' | 'undone' | 'partially-undone';

/** One reversible step. Steps are undone in reverse order. */
export interface OperationStep {
  mediaId: string;
  hash: string;
  /** Present when the file moved: root-relative paths. */
  move?: { root: string; fromPath: string; toPath: string; toRoot?: string };
  /** Present when metadata changed: values before and after (normalized fields). */
  metadata?: { before: Record<string, unknown>; after: Record<string, unknown> };
  /** Present when a new file was created (editor): root-relative path. */
  created?: { root: string; path: string; mediaId?: string };
  status: 'pending' | 'done' | 'failed' | 'undone' | 'skipped';
  error?: string;
}

@Schema({ collection: 'operations', timestamps: true })
export class Operation {
  @Prop({ required: true, enum: ['import', 'bulk-edit', 'edit', 'undo'] }) kind!: OperationKind;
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
