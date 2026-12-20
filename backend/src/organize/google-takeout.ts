import type { Media } from '../database/schemas/media.schema.js';
import type { Changes } from './edit-state.js';

/**
 * Google Photos exports (Takeout) keep what Google knows about a photo in a
 * JSON file next to it. Pure rules: which JSON belongs to which photo, what is
 * worth copying, and how it becomes a change request. See docs/operations.md.
 */

export interface GoogleInfo {
  /** ISO instant. */
  takenAt: string | null;
  location: { lat: number; lng: number } | null;
  description: string | null;
  people: string[];
  favorite: boolean;
}

/** Path below "Google Photos", the same in every part of the export; null for other files. */
export function takeoutPath(path: string): string | null {
  return /(?:^|\/)Takeout\/[^/]*Google[^/]*\/(.+)$/i.exec(path)?.[1] ?? null;
}

/** The fields of a photo's JSON, or null when it is another kind of file (album, titles). */
export function parseSidecar(json: unknown): GoogleInfo | null {
  const j = json as {
    photoTakenTime?: { timestamp?: string };
    geoData?: { latitude?: number; longitude?: number };
    geoDataExif?: { latitude?: number; longitude?: number };
    description?: string;
    people?: Array<{ name?: string }>;
    favorited?: boolean;
  } | null;
  if (!j || typeof j !== 'object' || !j.photoTakenTime) return null;
  const seconds = Number(j.photoTakenTime.timestamp);
  // 0, 0 means "no location".
  const geo = [j.geoData, j.geoDataExif].find((g) => g?.latitude || g?.longitude);
  return {
    takenAt: Number.isFinite(seconds) && seconds !== 0 ? new Date(seconds * 1000).toISOString() : null,
    location: geo ? { lat: geo.latitude ?? 0, lng: geo.longitude ?? 0 } : null,
    description: j.description?.trim().slice(0, 2000) || null,
    people: (j.people ?? []).map((p) => p.name?.trim() ?? '').filter(Boolean),
    favorite: j.favorited === true,
  };
}

/** What is known about identical files (album and year folders repeat photos): all of them get the same. */
export function mergeInfo(list: GoogleInfo[]): GoogleInfo {
  const dates = list.map((i) => i.takenAt).filter((d) => d != null).sort();
  return {
    takenAt: dates[0] ?? null,
    location: list.find((i) => i.location)?.location ?? null,
    description: list.map((i) => i.description).filter((d) => d != null).sort()[0] ?? null,
    people: [...new Set(list.flatMap((i) => i.people))].sort(),
    favorite: list.some((i) => i.favorite),
  };
}

const SUFFIX = '.supplemental-metadata';
/** Google cuts the JSON's name (without ".json") to this length. */
const MAX_NAME = 46;

/**
 * Finds the JSON of a photo:
 *   a.jpg         a.jpg.supplemental-metadata.json   (or a.jpg.json in older exports)
 *   a(2).jpg      a.jpg.supplemental-metadata(2).json
 *   a-edited.jpg  the one of a.jpg
 * Long names are cut: "<name>.jpg.supplemental-me.json".
 */
export class SidecarIndex {
  private readonly byName = new Map<string, GoogleInfo>();

  get size(): number {
    return this.byName.size;
  }

  add(path: string, info: GoogleInfo): void {
    this.byName.set(path.toLowerCase(), info);
  }

  find(path: string): GoogleInfo | null {
    const slash = path.lastIndexOf('/') + 1;
    const dir = path.slice(0, slash);
    const m = /^(.*?)(\(\d+\))?(\.[^.]*)?$/.exec(path.slice(slash))!;
    const [, stem, copy = '', ext = ''] = m;
    const original = stem.replace(/-(?:edited|editado|editada|ha editado)$/i, '');
    for (const base of new Set([stem, original])) {
      const names: Array<[string, string]> = [[`${base}${ext}`, copy]];
      if (copy) names.unshift([`${base}${copy}${ext}`, '']);
      for (const [name, index] of names) {
        const full = `${name}${SUFFIX}`;
        for (const candidate of [full, full.slice(0, MAX_NAME), name, name.slice(0, MAX_NAME)]) {
          const found = this.byName.get(`${dir}${candidate}${index}.json`.toLowerCase());
          if (found) return found;
        }
      }
    }
    return null;
  }
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const words = (s: string) => plain(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * The library's name for a person Google tagged. In order: the given
 * overrides, the same name in the catalog of people or the contacts, the only
 * one there with all its words ("Emmanuel García" -> "Emmanuel García Ruiz"),
 * or Google's name. What follows a comma is a nickname, and is left out.
 */
export function personResolver(
  people: string[],
  contacts: string[],
  overrides: Map<string, string | null> = new Map(),
): (name: string) => string | null {
  const given = new Map([...overrides].map(([k, v]) => [plain(k), v]));
  // Names with a comma cannot be searched (lists are comma separated).
  const lists = [people, contacts].map((l) => l.filter((n) => !n.includes(',')));
  return (name) => {
    const short = name.split(',')[0].trim() || name;
    for (const n of [name, short]) if (given.has(plain(n))) return given.get(plain(n))!;
    for (const list of lists) {
      const same = list.find((n) => plain(n) === plain(short));
      if (same) return same;
    }
    const wanted = words(short);
    if (wanted.length >= 2) {
      for (const list of lists) {
        const fits = list.filter((n) => wanted.every((w) => words(n).includes(w)));
        if (fits.length === 1) return fits[0];
        if (fits.length) break;
      }
    }
    return short;
  };
}

/** Wall time and UTC offset of an instant in a time zone. */
export function zonedTime(iso: string, timeZone: string): { local: string; offset: string } {
  const at = new Date(iso);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const local = `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
  const minutes = Math.round((Date.parse(`${local}Z`) - at.getTime()) / 60_000);
  const two = (n: number) => String(n).padStart(2, '0');
  return { local, offset: `${minutes < 0 ? '-' : '+'}${two(Math.floor(Math.abs(minutes) / 60))}:${two(Math.abs(minutes) % 60)}` };
}

/**
 * What to write into a file: only what it lacks. Its own date, location and
 * description win over Google's. Null when there is nothing to add.
 */
export function googleChanges(
  doc: Pick<Media, 'takenAtSource' | 'location' | 'description' | 'people' | 'rating'>,
  info: GoogleInfo,
  person: (name: string) => string | null,
  timeZone: string,
): Changes | null {
  const changes: Changes = {};
  if (info.takenAt && (doc.takenAtSource === 'mtime' || doc.takenAtSource == null)) changes.takenAt = zonedTime(info.takenAt, timeZone);
  if (info.location && !doc.location) changes.location = info.location;
  if (info.description && !doc.description) changes.description = info.description;
  const known = new Set((doc.people ?? []).map(plain));
  const people = [...new Set(info.people.map(person))].filter((p): p is string => p != null && !known.has(plain(p)));
  if (people.length) changes.addPeople = people;
  if (info.favorite && (doc.rating ?? 0) < 4) changes.favorite = true;
  return Object.keys(changes).length ? changes : null;
}
