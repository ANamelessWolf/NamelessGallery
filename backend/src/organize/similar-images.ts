import { posix } from 'node:path';
import type { Media } from '../database/schemas/media.schema.js';
import { wallTime, type Changes } from './edit-state.js';
import { zonedTime } from './google-takeout.js';

/**
 * Finds photos that are the same picture saved twice: recompressed or resized
 * (Google Photos, WhatsApp), or with Google's automatic enhancement. Pure
 * rules over small greyscale versions of each photo; the limits were measured
 * on a real library, where bursts and screenshots of the same app are far
 * beyond them. See docs/operations.md.
 */

/** Side of the two greyscale versions compared: a coarse one to discard, a fine one to decide. */
export const COARSE = 64;
export const FINE = 256;
const BLOCK = 8;

export interface SimilarInput {
  id: string;
  name: string;
  hash: string;
  width: number;
  height: number;
  sizeBytes: number;
  /** A copy of an identical file (media/duplicates.ts): never better than its original. */
  copy?: boolean;
  /** Capture time in ms; null when the file has no date of its own. */
  takenAt: number | null;
  /** COARSE x COARSE grey pixels. */
  coarse: Uint8Array;
}

/** copy: the same file or recompressed / resized; edited: the same shot with other light or color. */
export type Similarity = 'copy' | 'edited';

export interface SimilarGroup {
  /** The one to keep by default: most pixels, then the biggest file. */
  best: SimilarInput;
  others: Array<{ item: SimilarInput; kind: Similarity }>;
}

export interface Difference {
  /** Mean difference of the pixels, 0-255. */
  mean: number;
  /** Mean difference of the 8x8 block that differs most. */
  block: number;
  /** The same, after matching brightness and contrast. */
  fittedBlock: number;
  correlation: number;
}

export function compare(a: Uint8Array, b: Uint8Array, side: number): Difference {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    ab += x * y;
    aa += x * x;
    bb += y * y;
  }
  const flat = aa === 0 || bb === 0;
  const gain = flat ? 1 : ab / aa;
  const perRow = side / BLOCK;
  const blocks = new Float64Array(perRow * perRow);
  const fitted = new Float64Array(perRow * perRow);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.floor(Math.floor(i / side) / BLOCK) * perRow + Math.floor((i % side) / BLOCK);
    const d = Math.abs(a[i] - b[i]);
    sum += d;
    blocks[w] += d;
    fitted[w] += Math.abs((a[i] - ma) * gain + mb - b[i]);
  }
  const max = (v: Float64Array) => v.reduce((m, x) => Math.max(m, x), 0) / (BLOCK * BLOCK);
  return { mean: sum / n, block: max(blocks), fittedBlock: max(fitted), correlation: flat ? (sum === 0 ? 1 : 0) : ab / Math.sqrt(aa * bb) };
}

/**
 * Recompressing spreads a small difference over the whole picture. A
 * difference concentrated in one place is another picture (a new message in a
 * screenshot, someone who moved in a burst).
 */
export function classify(d: Difference, sameMoment: boolean): Similarity | null {
  if (d.mean <= 4 && d.block <= 11 && d.block <= 8 * d.mean + 1 && d.correlation >= 0.99) return 'copy';
  if (sameMoment && d.correlation >= 0.985 && d.fittedBlock <= 30) return 'edited';
  return null;
}

const MAX_COARSE_MEAN = 5;

/** Cheap check that leaves out nearly every pair. */
function mayMatch(a: SimilarInput, b: SimilarInput, sameMoment: boolean): boolean {
  if (!(a.width && a.height && b.width && b.height)) return false;
  // Same proportions, give or take the rounding of a resize.
  if (Math.abs(Math.log(a.width / a.height / (b.width / b.height))) > 0.03) return false;
  if (sameMoment) return compare(a.coarse, b.coarse, COARSE).correlation >= 0.97;
  const limit = MAX_COARSE_MEAN * a.coarse.length;
  let sum = 0;
  for (let i = 0; i < a.coarse.length; i++) {
    sum += Math.abs(a.coarse[i] - b.coarse[i]);
    if (sum > limit) return false;
  }
  return true;
}

/** Best first. The name decides ties, so the result never depends on the order. */
function rank(a: SimilarInput, b: SimilarInput): number {
  return b.width * b.height - a.width * a.height || b.sizeBytes - a.sizeBytes || Number(a.copy ?? false) - Number(b.copy ?? false) || a.name.length - b.name.length || (a.name < b.name ? -1 : 1);
}

/** Groups the photos of one folder. Every photo is compared with the best of its group, never through a third one. */
export async function findSimilar(items: SimilarInput[], fine: (item: SimilarInput) => Promise<Uint8Array>): Promise<SimilarGroup[]> {
  const sorted = [...items].sort(rank);
  const used = new Set<SimilarInput>();
  const groups: SimilarGroup[] = [];
  for (const [i, best] of sorted.entries()) {
    if (used.has(best)) continue;
    const others: SimilarGroup['others'] = [];
    for (const item of sorted.slice(i + 1)) {
      if (used.has(item)) continue;
      let kind: Similarity | null = null;
      if (item.hash === best.hash) kind = 'copy';
      else {
        const sameMoment = best.takenAt != null && item.takenAt != null && Math.abs(best.takenAt - item.takenAt) <= 1000;
        if (mayMatch(best, item, sameMoment)) kind = classify(compare(await fine(best), await fine(item), FINE), sameMoment);
      }
      if (!kind) continue;
      used.add(item);
      others.push({ item, kind });
    }
    if (others.length) groups.push({ best, others });
  }
  return groups;
}

type Described = Pick<Media, 'people' | 'characters' | 'tags' | 'description' | 'location' | 'rating' | 'takenAt' | 'takenAtOffset' | 'takenAtSource'>;

/**
 * What the other versions of a picture know and the best one lacks, so they
 * can be deleted without losing it. What the best one says is never changed.
 */
export function missingData(best: Described, others: Described[], timeZone: string): Changes | null {
  const changes: Changes = {};
  const all = (d: Described) => [...(d.people ?? []), ...(d.characters ?? []), ...(d.tags ?? [])];
  // A name already there under another kind (a tag that is a person) is not added twice.
  const known = new Set(all(best).map((n) => n.toLowerCase()));
  const added = (field: 'people' | 'characters' | 'tags') => {
    const names: string[] = [];
    for (const name of others.flatMap((o) => o[field] ?? [])) {
      if (known.has(name.toLowerCase())) continue;
      known.add(name.toLowerCase());
      names.push(name);
    }
    return names;
  };
  const people = added('people');
  const characters = added('characters');
  const tags = added('tags');
  if (people.length) changes.addPeople = people;
  if (characters.length) changes.addCharacters = characters;
  if (tags.length) changes.addTags = tags;
  const described = others.find((o) => o.description);
  if (described && !best.description) changes.description = described.description;
  const located = others.find((o) => o.location);
  if (located && !best.location) {
    const [lng, lat] = located.location!.coordinates;
    changes.location = { lat, lng };
  }
  if ((best.rating ?? 0) < 4 && others.some((o) => (o.rating ?? 0) >= 4)) changes.favorite = true;
  const dated = others.find((o) => o.takenAt && (o.takenAtSource === 'exif' || o.takenAtSource === 'quicktime'));
  if (dated && best.takenAtSource === 'mtime') {
    const iso = new Date(dated.takenAt!).toISOString();
    changes.takenAt = dated.takenAtOffset
      ? { local: wallTime(iso, dated.takenAtOffset).slice(0, 19), offset: dated.takenAtOffset }
      : zonedTime(iso, timeZone);
  }
  return Object.keys(changes).length ? changes : null;
}

const stemOf = (name: string) => name.slice(0, name.length - posix.extname(name).length);
const VERSION = /_v(\d+)$/i;

/** "a_001_v2.jpg" -> "a_001"; null when it is not named as a version. */
export function versionOf(name: string): string | null {
  const stem = stemOf(name);
  return VERSION.test(stem) ? stem.replace(VERSION, '') : null;
}

/**
 * New names for the other photos of a group: "<best>_v2.ext", "<best>_v3.ext"…
 * Photos already named as versions of the group's main one are left alone, so
 * running it again changes nothing. `isTaken` gets a name without extension:
 * two versions never share a number.
 */
export async function versionNames(names: { best: string; others: string[] }, isTaken: (stem: string) => Promise<boolean>): Promise<Map<string, string>> {
  const all = [names.best, ...names.others];
  // A photo others are already versions of stays the main one, even if a better one appeared.
  const main = all.find((n) => all.some((o) => o !== n && versionOf(o) === stemOf(n))) ?? names.best;
  const base = versionOf(main) ?? stemOf(main);
  const out = new Map<string, string>();
  let next = 2;
  for (const name of all) {
    if (name === main || versionOf(name) === base) continue;
    while (await isTaken(`${base}_v${next}`)) next++;
    out.set(name, `${base}_v${next++}${posix.extname(name)}`);
  }
  return out;
}
