import { DynamicModule, Module } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AuthModule } from './auth/auth.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { CoreModule } from './core.module.js';
import { FeedModule } from './feed/feed.module.js';
import { MapModule } from './map/map.module.js';
import { MediaModule } from './media/media.module.js';
import { OrganizeModule } from './organize/organize.module.js';
import { CharactersModule } from './characters/characters.module.js';
import { PeopleModule } from './people/people.module.js';
import { SystemModule } from './system/system.module.js';

/** Serves the Angular build (same port as the API) when it is present. */
function webModule(): DynamicModule[] {
  const webDir = process.env.WEB_DIR ?? join(import.meta.dirname, '..', '..', 'web', 'dist', 'web', 'browser');
  if (!existsSync(join(webDir, 'index.html'))) return [];
  return [
    ServeStaticModule.forRoot({
      rootPath: webDir,
      exclude: ['/api/{*path}'],
      serveStaticOptions: { index: 'index.html', maxAge: '1h' },
    }),
  ];
}

@Module({
  imports: [CoreModule, AuthModule, MediaModule, FeedModule, CategoriesModule, MapModule, OrganizeModule, PeopleModule, CharactersModule, SystemModule, ...webModule()],
})
export class ApiModule {}
