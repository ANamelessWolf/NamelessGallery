import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

/** A paired device (browser or Android app). Only the token hash is stored. */
@Schema({ collection: 'devices', timestamps: true })
export class Device {
  @Prop({ required: true }) name!: string;
  @Prop({ required: true, unique: true }) tokenHash!: string;
  @Prop({ type: Date, default: null }) lastSeenAt!: Date | null;
  createdAt?: Date;
}

export type DeviceDocument = HydratedDocument<Device>;
export const DeviceSchema = SchemaFactory.createForClass(Device);
