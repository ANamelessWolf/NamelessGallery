import { Global, Module } from '@nestjs/common';
import { LibraryService } from './library.service.js';

@Global()
@Module({
  providers: [LibraryService],
  exports: [LibraryService],
})
export class LibraryModule {}
