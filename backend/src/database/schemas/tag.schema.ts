import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export type TagKind = 'topic' | 'person';

@Schema({ collection: 'tags', timestamps: true })
export class Tag {
  @Prop({ required: true }) name!: string;
  /** Lower-case name, unique. */
  @Prop({ required: true, unique: true }) key!: string;
  /** A person can never be the primary (folder) tag. */
  @Prop({ required: true, enum: ['topic', 'person'], default: 'topic' }) kind!: TagKind;
}

export type TagDocument = HydratedDocument<Tag>;
export const TagSchema = SchemaFactory.createForClass(Tag);
