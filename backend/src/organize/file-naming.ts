import { posix } from 'node:path';
import { wallTime } from './edit-state.js';

/**
 * Normalized file names, given to files when NamelessGallery moves them (and
 * by the `normalize` command):
 *
 *   ddmmyyyy_{Subcategory}_{FirstPersonOrCharacter}_NNN.ext
 *
 * - Date: when the photo was taken, local wall time.
 * - Subcategory and name: accents removed, only letters and digits kept
 *   ("Full Metal Alchemist" -> "FullMetalAlchemist").
 * - The first person, else the first character; an empty part is left out.
 * - NNN: 001, 002… the first free one in the destination folder.
 * - The extension is kept as it is, unless the content is another image type
 *   (a JPEG named .png): the planner then gives the real one (common/file-signature.ts).
 */

export interface NamingInput {
  /** ISO instant. */
  takenAt: string | Date | null;
  takenAtOffset: string | null;
  subcategory: string | null;
  people: string[];
  characters: string[];
}

/** "Édward Elric!" -> "EdwardElric" */
export function nameToken(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9]/g, '');
}

/** "ddmmyyyy[_Sub][_Name]", without index or extension. */
export function normalizedBase(input: NamingInput): string {
  const parts: string[] = [];
  if (input.takenAt) {
    const iso = input.takenAt instanceof Date ? input.takenAt.toISOString() : input.takenAt;
    const [date] = wallTime(iso, input.takenAtOffset).split('T');
    const [y, m, d] = date.split('-');
    parts.push(`${d}${m}${y}`);
  }
  const sub = nameToken(input.subcategory);
  if (sub) parts.push(sub);
  const who = nameToken(input.people[0]) || nameToken(input.characters[0]);
  if (who) parts.push(who);
  return parts.join('_');
}

export function normalizedName(base: string, index: number, ext: string): string {
  return `${base ? `${base}_` : ''}${String(index).padStart(3, '0')}${ext}`;
}

/** Whether `fileName` already follows `base` (any index). */
export function hasNormalizedName(fileName: string, base: string): boolean {
  const ext = posix.extname(fileName);
  const stem = fileName.slice(0, fileName.length - ext.length);
  const prefix = base ? `${base}_` : '';
  return stem.startsWith(prefix) && /^\d{3,}$/.test(stem.slice(prefix.length));
}

/** Whether `fileName` has the shape of a normalized name, with any date. */
export function looksNormalized(fileName: string): boolean {
  return /^\d{8}(?:_[A-Za-z0-9]+)*_\d{3,}(?: \(\d+\))?\.[^.]+$/.test(fileName);
}

/**
 * First free normalized name in `folder` (root-relative, "" = top). `isTaken`
 * says whether a root-relative path is used (on disk or by this plan).
 */
export async function freeNormalizedPath(
  folder: string,
  base: string,
  ext: string,
  isTaken: (path: string) => Promise<boolean>,
): Promise<string> {
  for (let i = 1; i < 100_000; i++) {
    const name = normalizedName(base, i, ext);
    const path = folder ? `${folder}/${name}` : name;
    if (!(await isTaken(path))) return path;
  }
  throw new Error(`No free name for "${base}" in "${folder}"`);
}
