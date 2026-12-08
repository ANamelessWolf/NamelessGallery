import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

/**
 * A contact from the phone's address book (synced with Google on Android).
 * The phone is the source: every sync replaces the list.
 */
@Schema({ collection: 'contacts', timestamps: true })
export class Contact {
  /** Contact id on the phone. */
  @Prop({ required: true, unique: true }) contactId!: string;
  @Prop({ required: true }) name!: string;
  /** Small JPEG thumbnail, only uploaded for contacts linked to a person. */
  @Prop({ type: Buffer, default: null }) avatar!: Buffer | null;
  /** Short hash of the avatar, used as a cache key. */
  @Prop({ type: String, default: null }) avatarHash!: string | null;
}

export type ContactDocument = HydratedDocument<Contact>;
export const ContactSchema = SchemaFactory.createForClass(Contact);
