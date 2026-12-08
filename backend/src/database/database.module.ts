import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { Contact, ContactSchema } from './schemas/contact.schema.js';
import { Device, DeviceSchema } from './schemas/device.schema.js';
import { Media, MediaSchema } from './schemas/media.schema.js';
import { Operation, OperationSchema } from './schemas/operation.schema.js';
import { Setting, SettingSchema } from './schemas/setting.schema.js';
import { Source, SourceSchema } from './schemas/source.schema.js';
import { Tag, TagSchema } from './schemas/tag.schema.js';

const models = MongooseModule.forFeature([
  { name: Media.name, schema: MediaSchema },
  { name: Tag.name, schema: TagSchema },
  { name: Source.name, schema: SourceSchema },
  { name: Operation.name, schema: OperationSchema },
  { name: Setting.name, schema: SettingSchema },
  { name: Device.name, schema: DeviceSchema },
  { name: Contact.name, schema: ContactSchema },
]);

@Global()
@Module({
  imports: [
    MongooseModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({ uri: config.mongoUrl }),
    }),
    models,
  ],
  exports: [models],
})
export class DatabaseModule {}
