import { Global, Inject, Module } from '@nestjs/common';
import { loadConfig } from './env.js';

export const APP_CONFIG = Symbol('APP_CONFIG');

/** Injects the parsed {@link AppConfig}. */
export const InjectConfig = () => Inject(APP_CONFIG);

@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: () => loadConfig() }],
  exports: [APP_CONFIG],
})
export class AppConfigModule {}
