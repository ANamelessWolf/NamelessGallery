import { Logger, StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiModule } from './api.module.js';
import { loadConfig } from './config/env.js';

async function bootstrap() {
  const config = loadConfig();
  const app = await NestFactory.create<NestExpressApplication>(ApiModule);
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  // Contact sync sends the whole address book in one request.
  app.useBodyParser('json', { limit: '5mb' });
  app.disable('x-powered-by');
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  new Logger('Api').log(`API listening on :${config.port} (media ${config.mediaMode})`);
}

await bootstrap();
