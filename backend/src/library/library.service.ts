import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { isAbsolute, normalize, posix, relative, resolve, sep } from 'node:path';
import { InjectConfig } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { placementFor, toPosix, type LibraryPlacement } from '../common/library-path.js';

/** Knows the media roots and turns root-relative paths into safe absolute paths. */
@Injectable()
export class LibraryService {
  constructor(@InjectConfig() private readonly config: AppConfig) {}

  get roots(): Record<string, string> {
    return this.config.roots;
  }

  get libraryRoot(): string {
    return this.config.libraryRoot;
  }

  get writable(): boolean {
    return this.config.mediaMode === 'rw';
  }

  get unsortedFolder(): string {
    return this.config.unsortedFolder;
  }

  get inboxFolders(): string[] {
    return this.config.inboxFolders;
  }

  /** Top folder of every root where deleted files go. Never scanned, never a category. */
  get trashFolder(): string {
    return this.config.trashFolder;
  }

  isTrashPath(relPath: string): boolean {
    return toPosix(relPath).split('/')[0].toLowerCase() === this.config.trashFolder.toLowerCase();
  }

  rootPath(root: string): string {
    const path = this.config.roots[root];
    if (!path) throw new NotFoundException(`Unknown media root "${root}"`);
    return path;
  }

  /** Absolute path for a root-relative path. Rejects anything escaping the root. */
  absPath(root: string, relPath: string): string {
    const base = resolve(this.rootPath(root));
    const cleaned = posix.normalize(toPosix(relPath)).replace(/^\/+/, '');
    if (cleaned.startsWith('..') || isAbsolute(cleaned)) throw new ForbiddenException('Path escapes the media root');
    const full = resolve(base, normalize(cleaned));
    if (full !== base && !full.startsWith(base + sep)) throw new ForbiddenException('Path escapes the media root');
    return full;
  }

  relPath(root: string, absPath: string): string {
    return toPosix(relative(resolve(this.rootPath(root)), absPath));
  }

  placement(root: string, relPath: string): LibraryPlacement {
    if (root !== this.config.libraryRoot) {
      return { category: null, subcategory: null, primaryTag: null, depth: 0, tooDeep: false, inbox: true };
    }
    return placementFor(relPath, {
      inboxFolders: [...this.config.inboxFolders, this.config.trashFolder],
      unsortedFolder: this.config.unsortedFolder,
    });
  }

  /** Throws unless MEDIA_MODE=rw. Every write path must call this first. */
  assertWritable(): void {
    if (!this.writable) {
      throw new ForbiddenException('The library is mounted read-only (MEDIA_MODE=ro). Set MEDIA_MODE=rw to organize files.');
    }
  }
}
