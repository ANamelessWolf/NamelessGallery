import { constants } from 'node:fs';
import { access, copyFile, mkdir, rename, rmdir, stat, unlink } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { hashFile } from './hash.js';

/**
 * File operations that never overwrite and never lose data.
 *
 * - Names that already exist get a " (n)" suffix.
 * - Moves try `rename` first; across volumes (EXDEV) they copy, verify the
 *   SHA-256 of the copy and only then delete the original.
 */

export async function exists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/** Returns `path`, or `name (2).ext`, `name (3).ext`... the first that does not exist. */
export async function uniquePath(path: string, taken: Set<string> = new Set()): Promise<string> {
  const dir = dirname(path);
  const ext = extname(path);
  const stem = basename(path, ext);
  let candidate = path;
  for (let n = 2; (await exists(candidate)) || taken.has(candidate); n++) {
    candidate = join(dir, `${stem} (${n})${ext}`);
    if (n > 10_000) throw new Error(`Could not find a free name for ${path}`);
  }
  return candidate;
}

export interface MoveResult {
  from: string;
  to: string;
  /** "rename" when the file system moved it, "copy" when copied + verified + deleted. */
  method: 'rename' | 'copy';
}

/**
 * Moves `from` to `to` (or a suffixed free name). Never overwrites.
 * When `expectedHash` is given, the copy is verified against it.
 */
export async function safeMove(from: string, to: string, expectedHash?: string): Promise<MoveResult> {
  await mkdir(dirname(to), { recursive: true });
  const target = await uniquePath(to);
  try {
    // rename() overwrites silently on POSIX, so check right before (uniquePath did).
    await rename(from, target);
    return { from, to: target, method: 'rename' };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
  }
  await safeCopy(from, target, expectedHash);
  await unlink(from);
  return { from, to: target, method: 'copy' };
}

/** Copies without overwriting and verifies the copy's hash. Returns the final path. */
export async function safeCopy(from: string, to: string, expectedHash?: string): Promise<string> {
  await mkdir(dirname(to), { recursive: true });
  const target = await uniquePath(to);
  await copyFile(from, target, constants.COPYFILE_EXCL);
  const [source, copy] = await Promise.all([expectedHash ?? hashFile(from), hashFile(target)]);
  if (source !== copy) {
    await unlink(target).catch(() => undefined);
    throw new Error(`Hash mismatch after copying ${from} -> ${target}`);
  }
  const [a, b] = await Promise.all([stat(from), stat(target)]);
  if (a.size !== b.size) {
    await unlink(target).catch(() => undefined);
    throw new Error(`Size mismatch after copying ${from} -> ${target}`);
  }
  return target;
}

/**
 * Removes `dir` and its parents while they are empty, never `root` itself nor
 * the folders in `keep` (absolute paths). rmdir refuses non-empty folders, so
 * this can never delete a file.
 */
export async function pruneEmptyDirs(dir: string, root: string, keep: Set<string> = new Set()): Promise<string[]> {
  const removed: string[] = [];
  let current = dir;
  while (true) {
    const rel = relative(root, current);
    if (!rel || rel.startsWith('..') || rel.split(sep)[0] === '..' || keep.has(current)) break;
    try {
      await rmdir(current);
    } catch {
      break;
    }
    removed.push(current);
    current = dirname(current);
  }
  return removed;
}
