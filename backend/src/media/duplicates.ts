/**
 * Exact duplicates: files with the same content hash. In each group one file is
 * the original and the others are copies, so a list can mark (and a filter can
 * show) only the copies.
 *
 * The original is, in order:
 * 1. a file with a normalized name (`ddmmyyyy[_Sub][_Who]_001.ext`), already organized;
 * 2. a file whose name does not look like a copy ("a - Copy.jpg", "a - copia.jpg", "a (2).jpg");
 * 3. the oldest file (modification time);
 * 4. the first path, so the choice is stable.
 */

export interface CopyCandidate {
  id: string;
  hash: string;
  name: string;
  path: string;
  mtimeMs: number;
}

/** `ddmmyyyy`, optional `_Token` parts, `_NNN`, extension. */
const NORMALIZED_NAME = /^\d{8}(?:_[A-Za-z0-9]+)*_\d{3,}\.[^.]+$/;

export function isNormalizedName(name: string): boolean {
  return NORMALIZED_NAME.test(name);
}

/** " - Copy", " - copia" (optionally numbered) or " (n)" before the extension: names Windows gives to copies. */
const COPY_NAME = /(?: - (?:copy|copia)(?: \(\d+\))?| \(\d+\))\.[^.]+$/i;

export function looksLikeCopy(name: string): boolean {
  return COPY_NAME.test(name);
}

function compareOriginal(a: CopyCandidate, b: CopyCandidate): number {
  const normalized = Number(isNormalizedName(b.name)) - Number(isNormalizedName(a.name));
  if (normalized !== 0) return normalized;
  const copyName = Number(looksLikeCopy(a.name)) - Number(looksLikeCopy(b.name));
  if (copyName !== 0) return copyName;
  if (a.mtimeMs !== b.mtimeMs) return a.mtimeMs - b.mtimeMs;
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/** Ids of the files that are copies of another file (every one of a group except its original). */
export function copyIds(files: CopyCandidate[]): Set<string> {
  return copyGroups(files).copies;
}

/** The copies, and the original of each group of identical files. Files without copies are in neither. */
export function copyGroups(files: CopyCandidate[]): { copies: Set<string>; originals: Set<string> } {
  const groups = new Map<string, CopyCandidate[]>();
  for (const f of files) {
    const group = groups.get(f.hash);
    if (group) group.push(f);
    else groups.set(f.hash, [f]);
  }
  const copies = new Set<string>();
  const originals = new Set<string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [original, ...rest] = [...group].sort(compareOriginal);
    originals.add(original.id);
    for (const f of rest) copies.add(f.id);
  }
  return { copies, originals };
}
