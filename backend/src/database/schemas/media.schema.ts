import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';
import type { MediaType } from '../../common/media-types.js';

export class GeoPoint {
  type!: 'Point';
  /** [longitude, latitude] */
  coordinates!: [number, number];
}

@Schema({ collection: 'media', timestamps: true })
export class Media {
  /** Media root name (e.g. "Main", "Videos"). */
  @Prop({ required: true }) root!: string;
  /** POSIX path relative to the root. */
  @Prop({ required: true }) path!: string;
  @Prop({ required: true }) name!: string;
  @Prop({ required: true, enum: ['image', 'video'] }) type!: MediaType;

  @Prop({ type: String, default: null }) category!: string | null;
  @Prop({ type: String, default: null }) subcategory!: string | null;
  /** Tag given by the third folder level. Always tags[0] when set. */
  @Prop({ type: String, default: null }) primaryTag!: string | null;
  /** Topic tags (dc:subject minus people and characters). The primary tag first (unless it is a character). */
  @Prop({ type: [String], default: [] }) tags!: string[];
  @Prop({ type: [String], default: [] }) people!: string[];
  /** Animated / fictional characters (XMP lr:hierarchicalSubject "Characters|Name"). */
  @Prop({ type: [String], default: [] }) characters!: string[];
  @Prop({ type: String, default: null }) description!: string | null;
  /** XMP Rating (0-5). */
  @Prop({ type: Number, default: 0 }) rating!: number;
  @Prop({ default: false }) favorite!: boolean;

  @Prop({ type: Date, default: null }) takenAt!: Date | null;
  /** UTC offset of the capture time, e.g. "-06:00" (null if unknown). */
  @Prop({ type: String, default: null }) takenAtOffset!: string | null;
  /** Where takenAt came from: exif, quicktime, filename or mtime. */
  @Prop({ type: String, default: null }) takenAtSource!: string | null;

  @Prop({ type: Object, default: null }) location!: GeoPoint | null;
  @Prop({ type: String, default: null }) placeName!: string | null;

  @Prop({ type: Number, default: null }) width!: number | null;
  @Prop({ type: Number, default: null }) height!: number | null;
  @Prop({ type: Number, default: null }) durationSec!: number | null;
  @Prop({ type: String, default: null }) videoCodec!: string | null;
  @Prop({ default: false }) needsTranscode!: boolean;
  @Prop({ default: false }) transcodeReady!: boolean;
  @Prop({ default: false }) motionPhoto!: boolean;

  @Prop({ required: true }) sizeBytes!: number;
  @Prop({ required: true }) mtimeMs!: number;
  /** "sha256:<hex>" of the file content. Identifies the file across moves. */
  @Prop({ required: true }) hash!: string;

  /** Id of the best version of this picture, when this is a worse one (set by the `similar` command). */
  @Prop({ type: String, default: null }) similarTo!: string | null;

  @Prop({ default: false }) thumbsReady!: boolean;
  @Prop({ type: String, default: null }) thumbError!: string | null;

  /** Folder nesting deeper than the three-level rule. */
  @Prop({ default: false }) tooDeep!: boolean;
  /** File sits in an inbox or a source, not in a category. */
  @Prop({ default: false }) inbox!: boolean;
  /** Not found during the last scan (kept so operations can be undone). */
  @Prop({ default: false }) missing!: boolean;
  @Prop({ type: String, default: null }) lastScanId!: string | null;

  /** Fixed random number used by the shuffled feed. */
  @Prop({ required: true }) shuffleKey!: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MediaDocument = HydratedDocument<Media>;
export const MediaSchema = SchemaFactory.createForClass(Media);

MediaSchema.index({ root: 1, path: 1 }, { unique: true });
MediaSchema.index({ tags: 1 });
MediaSchema.index({ people: 1 });
MediaSchema.index({ characters: 1 });
MediaSchema.index({ category: 1, subcategory: 1, takenAt: -1 });
MediaSchema.index({ takenAt: -1, _id: -1 });
MediaSchema.index({ hash: 1 });
MediaSchema.index({ similarTo: 1 }, { partialFilterExpression: { similarTo: { $type: 'string' } } });
MediaSchema.index({ location: '2dsphere' }, { sparse: true });
MediaSchema.index({ shuffleKey: 1, _id: 1 });
MediaSchema.index({ thumbsReady: 1 });
