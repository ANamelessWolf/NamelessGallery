import { dedupeCaseInsensitive } from '../common/library-path.js';
import type { MediaType } from '../common/media-types.js';

/**
 * Pure mapping between raw ExifTool tags and the normalized fields stored in
 * MongoDB. See docs/metadata.md for the field table.
 */

export interface NormalizedMetadata {
  /** Topic tags: dc:subject (+ IPTC Keywords / XPKeywords) minus people and characters. */
  tags: string[];
  people: string[];
  /** Leaves of lr:hierarchicalSubject under "Characters|". */
  characters: string[];
  description: string | null;
  rating: number;
  takenAt: Date | null;
  takenAtOffset: string | null;
  takenAtSource: 'exif' | 'quicktime' | 'filename' | 'mtime' | null;
  location: { lat: number; lon: number } | null;
  placeName: string | null;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  videoCodec: string | null;
  motionPhoto: boolean;
}

/** Anything exposing toDate() (ExifDateTime, ExifDate) or an ISO-ish string. */
type DateLike = { toDate(): Date; tzoffsetMinutes?: number; hasZone?: boolean } | string | number | null | undefined;

export type RawTags = Record<string, unknown>;

export function toStringList(value: unknown): string[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap((v) => toStringList(v));
  const str = String(value).trim();
  return str ? [str] : [];
}

/** XPKeywords is a single "a;b;c" string. */
export function splitXpKeywords(value: unknown): string[] {
  return toStringList(value).flatMap((v) => v.split(';').map((s) => s.trim()));
}

/** `text` with its emoji cut to 16 bits, as ExifTool wrote them into XPKeywords before exiftool-config.ts. */
const cutTo16Bits = (text: string) => Array.from(text, (c) => String.fromCharCode(c.codePointAt(0)! & 0xffff)).join('');

/**
 * Drops the cut copies of names that are also there intact. They start in
 * XPKeywords, but an edit made while one was listed as a tag wrote it to the
 * other fields too.
 */
function withoutCutCopies(names: string[]): string[] {
  const cut = new Set(names.map(cutTo16Bits).filter((c, i) => c !== names[i]));
  return names.filter((n) => !cut.has(n));
}

/** Root of the keyword hierarchy that holds characters: "Characters|Asuka Langley". */
export const CHARACTER_ROOT = 'Characters';

const isCharacterPath = (entry: string) => entry.toLowerCase().startsWith(`${CHARACTER_ROOT.toLowerCase()}|`);

/** Character names in a hierarchical keyword list (the last level of each "Characters|..." entry). */
export function charactersFromHierarchy(value: unknown): string[] {
  return dedupeCaseInsensitive(
    toStringList(value)
      .filter(isCharacterPath)
      .map((entry) => entry.split('|').pop()!.trim()),
  );
}

/** Replaces the "Characters|..." entries of a hierarchical keyword list, keeping the others. */
export function hierarchyWithCharacters(existing: unknown, characters: string[]): string[] {
  const others = toStringList(existing).filter((entry) => !isCharacterPath(entry));
  return [...others, ...characters.map((c) => `${CHARACTER_ROOT}|${c}`)];
}

export function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

function readDate(value: DateLike): { date: Date; offset: string | null } | null {
  if (value == null || value === '') return null;
  if (typeof value === 'object' && typeof value.toDate === 'function') {
    const date = value.toDate();
    if (Number.isNaN(date.getTime())) return null;
    const hasZone = value.hasZone ?? value.tzoffsetMinutes != null;
    return { date, offset: hasZone && value.tzoffsetMinutes != null ? formatOffset(value.tzoffsetMinutes) : null };
  }
  if (typeof value === 'string') {
    // "2025:11:02 14:15:01" -> "2025-11-02T14:15:01"
    const iso = value.replace(/^(\d{4}):(\d{2}):(\d{2})[ T]/, '$1-$2-$3T');
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    const m = /([+-]\d{2}:\d{2}|Z)$/.exec(iso);
    return { date, offset: m ? (m[1] === 'Z' ? '+00:00' : m[1]) : null };
  }
  return null;
}

const FILENAME_DATE = /(?:^|[^\d])(\d{4})(\d{2})(\d{2})[_\- ]?(\d{2})(\d{2})(\d{2})/;

/** Parses names like 20251102_141501.jpg or IMG-20251102-141501 (local time). */
export function dateFromFileName(name: string): Date | null {
  const m = FILENAME_DATE.exec(name);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  return new Date(y, mo - 1, d, h, mi, s);
}

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const n = Number.parseFloat(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Duration as seconds: numbers, "12.5 s" or "0:01:02". */
export function parseDuration(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const hms = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(value.trim());
  if (hms) return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
  return num(value);
}

/** Orientation 5-8 (or "Rotate 90/270") swaps width and height. */
export function isRotated(orientation: unknown, rotation?: unknown): boolean {
  const o = typeof orientation === 'number' ? orientation : String(orientation ?? '');
  if (typeof o === 'number' && o >= 5 && o <= 8) return true;
  if (typeof o === 'string' && /90|270/.test(o)) return true;
  const r = num(rotation);
  return r === 90 || r === 270;
}

export function normalizeMetadata(raw: RawTags, ctx: { type: MediaType; fileName: string; mtime: Date }): NormalizedMetadata {
  const people = dedupeCaseInsensitive(toStringList(raw.PersonInImage));
  const peopleKeys = new Set(people.map((p) => p.toLowerCase()));
  const subjects = dedupeCaseInsensitive(
    withoutCutCopies([...toStringList(raw.Subject), ...toStringList(raw.Keywords), ...splitXpKeywords(raw.XPKeywords)]),
  );
  const characters = charactersFromHierarchy(raw.HierarchicalSubject).filter((c) => !peopleKeys.has(c.toLowerCase()));
  const characterKeys = new Set(characters.map((c) => c.toLowerCase()));
  // Apps that write hierarchies may also add the parent level ("Characters") as a plain keyword.
  if (characters.length) characterKeys.add(CHARACTER_ROOT.toLowerCase());
  const tags = subjects.filter((t) => !peopleKeys.has(t.toLowerCase()) && !characterKeys.has(t.toLowerCase()));

  // Dates
  let taken: { date: Date; offset: string | null } | null = null;
  let takenAtSource: NormalizedMetadata['takenAtSource'] = null;
  if (ctx.type === 'image') {
    taken =
      readDate(raw.SubSecDateTimeOriginal as DateLike) ??
      readDate(raw.DateTimeOriginal as DateLike) ??
      readDate(raw.CreateDate as DateLike);
    if (taken) takenAtSource = 'exif';
    if (taken && !taken.offset && typeof raw.OffsetTimeOriginal === 'string') {
      taken.offset = raw.OffsetTimeOriginal;
    }
  } else {
    taken =
      readDate(raw.CreationDate as DateLike) ??
      readDate(raw.CreateDate as DateLike) ??
      readDate(raw.MediaCreateDate as DateLike) ??
      readDate(raw.TrackCreateDate as DateLike);
    // QuickTime dates of 0 come back as 1904/1970.
    if (taken && taken.date.getUTCFullYear() < 1971) taken = null;
    if (taken) takenAtSource = 'quicktime';
  }
  if (!taken) {
    const fromName = dateFromFileName(ctx.fileName);
    if (fromName) {
      taken = { date: fromName, offset: null };
      takenAtSource = 'filename';
    } else {
      taken = { date: ctx.mtime, offset: null };
      takenAtSource = 'mtime';
    }
  }

  // Location
  const lat = num(raw.GPSLatitude);
  const lon = num(raw.GPSLongitude);
  const location =
    lat != null && lon != null && !(lat === 0 && lon === 0) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
      ? { lat, lon }
      : null;
  const placeName = location
    ? [raw.GeolocationCity, raw.GeolocationRegion, raw.GeolocationCountry]
        .map((p) => (typeof p === 'string' ? p.trim() : ''))
        .filter((p, i, all) => p && all.indexOf(p) === i)
        .join(', ') || null
    : null;

  // Dimensions
  let width = num(raw.ImageWidth) ?? num(raw.ExifImageWidth);
  let height = num(raw.ImageHeight) ?? num(raw.ExifImageHeight);
  if (width != null && height != null && isRotated(raw.Orientation, raw.Rotation)) {
    [width, height] = [height, width];
  }

  const description = toStringList(raw.Description)[0] ?? toStringList(raw.ImageDescription)[0] ?? null;
  const rating = Math.max(0, Math.min(5, Math.round(num(raw.Rating) ?? 0)));

  const motionPhoto =
    ctx.type === 'image' &&
    (num(raw.MotionPhoto) === 1 ||
      num(raw.MicroVideo) === 1 ||
      raw.EmbeddedVideoType != null ||
      raw.MotionPhotoVideo != null ||
      raw.EmbeddedVideoFile != null);

  return {
    tags,
    people,
    characters,
    description,
    rating,
    takenAt: taken.date,
    takenAtOffset: taken.offset,
    takenAtSource,
    location,
    placeName,
    width,
    height,
    durationSec: ctx.type === 'video' ? parseDuration(raw.Duration) : null,
    videoCodec:
      ctx.type === 'video'
        ? (toStringList(raw.CompressorID)[0] ?? toStringList(raw.VideoCodec)[0] ?? toStringList(raw.CompressorName)[0] ?? null)
        : null,
    motionPhoto,
  };
}

/** Favorite = XMP Rating of 4 or more. */
export function isFavorite(rating: number): boolean {
  return rating >= 4;
}
