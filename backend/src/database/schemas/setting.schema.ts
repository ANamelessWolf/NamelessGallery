import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

/** Key/value settings (feed mode, last scan report...). */
@Schema({ collection: 'settings', timestamps: true })
export class Setting {
  @Prop({ required: true, unique: true }) key!: string;
  @Prop({ type: Object }) value!: unknown;
}

export type SettingDocument = HydratedDocument<Setting>;
export const SettingSchema = SchemaFactory.createForClass(Setting);
