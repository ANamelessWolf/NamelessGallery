import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

/**
 * An import origin: a whole root (e.g. "Videos") or an inbox folder inside the
 * library (e.g. "Main" + "Camera Roll"). Sources are not categories.
 */
@Schema({ collection: 'sources', timestamps: true })
export class Source {
  @Prop({ required: true }) name!: string;
  @Prop({ required: true }) root!: string;
  /** Folder relative to the root ("" for the whole root). */
  @Prop({ default: '' }) folder!: string;
  /** Default destination: "Category" or "Category/Subcategory". Empty = unsorted folder. */
  @Prop({ type: String, default: null }) destination!: string | null;
  /** Import automatically after each scan, without preview. */
  @Prop({ default: false }) autoImport!: boolean;
  @Prop({ default: true }) enabled!: boolean;
}

export type SourceDocument = HydratedDocument<Source>;
export const SourceSchema = SchemaFactory.createForClass(Source);
SourceSchema.index({ root: 1, folder: 1 }, { unique: true });
