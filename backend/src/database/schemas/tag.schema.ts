import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export type TagKind = 'topic' | 'person' | 'character';

@Schema({ collection: 'tags', timestamps: true })
export class Tag {
  @Prop({ required: true }) name!: string;
  /** Lower-case name, unique. */
  @Prop({ required: true, unique: true }) key!: string;
  /** A person can never be the primary (folder) tag; a character can. */
  @Prop({ required: true, enum: ['topic', 'person', 'character'], default: 'topic' }) kind!: TagKind;
  /** People only: the phone contact this person is linked to. */
  @Prop({ type: String, default: null }) contactId?: string | null;
}

export type TagDocument = HydratedDocument<Tag>;
export const TagSchema = SchemaFactory.createForClass(Tag);
