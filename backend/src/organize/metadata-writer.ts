import { extname } from 'node:path';
import { hierarchyWithCharacters, splitXpKeywords } from '../metadata/metadata.mapping.js';
import type { MediaType } from '../common/media-types.js';
import { wallTime, type MetadataFields } from './edit-state.js';

/**
 * Pure mapping from normalized fields to the ExifTool tags written into a
 * file. See docs/metadata.md. Only the fields present are written.
 */

/** Formats ExifTool can write metadata into. */
const WRITABLE = new Set([
  '.jpg', '.jpeg', '.heic', '.heif', '.png', '.tif', '.tiff', '.webp', '.gif', '.dng',
  '.mp4', '.mov', '.m4v', '.3gp',
]);

export function canWriteMetadata(path: string): boolean {
  return WRITABLE.has(extname(path).toLowerCase());
}

const isJpeg = (path: string) => /\.jpe?g$/i.test(path);

/** "YYYY-MM-DDTHH:mm:ss" -> "YYYY:MM:DD HH:mm:ss" */
const exifDate = (wall: string) => wall.replace(/^(\d{4})-(\d{2})-(\d{2})T/, '$1:$2:$3 ');

const XMP_DATE = 'XMP-exif:DateTimeOriginal';

export type WriteTags = Record<string, string | number | string[] | null>;

/**
 * `hierarchy` is the file's current lr:hierarchicalSubject: entries outside
 * "Characters|" (written by other apps) are kept.
 */
export function tagsToWrite(
  fields: Partial<MetadataFields>,
  ctx: { path: string; type: MediaType; hierarchy?: unknown },
): WriteTags {
  const out: WriteTags = {};
  const video = ctx.type === 'video';

  if (fields.tags !== undefined || fields.people !== undefined || fields.characters !== undefined) {
    const tags = fields.tags ?? [];
    const people = fields.people ?? [];
    const characters = fields.characters ?? [];
    const subject = [...tags, ...people, ...characters];
    out['XMP-dc:Subject'] = subject.length ? subject : null;
    out['XMP-iptcExt:PersonInImage'] = people.length ? people : null;
    // Operations recorded before characters existed carry no list: leave the hierarchy alone.
    if (fields.characters !== undefined) {
      const hierarchy = hierarchyWithCharacters(ctx.hierarchy, characters);
      out['XMP-lr:HierarchicalSubject'] = hierarchy.length ? hierarchy : null;
    }
    if (!video) {
      if (isJpeg(ctx.path)) {
        out['IPTC:Keywords'] = tags.length ? tags : null;
        out['IPTC:CodedCharacterSet'] = 'UTF8';
        out['XPKeywords'] = tags.length ? tags.join(';') : null;
      } else {
        // Stale copies would be merged back on the next scan.
        out['IPTC:Keywords'] = null;
        out['XPKeywords'] = null;
      }
    }
  }

  if (fields.description !== undefined) {
    out['XMP-dc:Description'] = fields.description || null;
    if (!video) out['EXIF:ImageDescription'] = fields.description || null;
  }

  if (fields.rating !== undefined) {
    out['XMP-xmp:Rating'] = fields.rating > 0 ? fields.rating : null;
  }

  if (fields.takenAt !== undefined && fields.takenAt) {
    const offset = fields.takenAtOffset ?? null;
    if (video) {
      // QuickTime CreateDate is UTC by spec; Keys:CreationDate keeps the local time and offset.
      const utc = exifDate(new Date(fields.takenAt).toISOString().slice(0, 19));
      out['QuickTime:CreateDate'] = utc;
      out['QuickTime:MediaCreateDate'] = utc;
      out['Keys:CreationDate'] = `${exifDate(wallTime(fields.takenAt, offset ?? '+00:00'))}${offset ?? '+00:00'}`;
    } else if (/\.gif$/i.test(ctx.path)) {
      // A GIF has no EXIF block: ExifTool would ignore those tags without an error.
      out[XMP_DATE] = `${exifDate(wallTime(fields.takenAt, offset))}${offset ?? ''}`;
    } else {
      const wall = exifDate(wallTime(fields.takenAt, offset));
      out['EXIF:DateTimeOriginal'] = wall;
      out['EXIF:CreateDate'] = wall;
      out['EXIF:OffsetTimeOriginal'] = offset;
      out['EXIF:OffsetTimeDigitized'] = offset;
      // Sub-second / composite values would otherwise win when reading back.
      out['EXIF:SubSecTimeOriginal'] = null;
    }
  }

  if (fields.location !== undefined) {
    const loc = fields.location;
    if (video) {
      const value = loc ? `${loc.lat} ${loc.lng}` : null;
      out['Keys:GPSCoordinates'] = value;
      out['UserData:GPSCoordinates'] = value;
    } else if (loc) {
      // Signed values without -n: exiftool-vendored sets the N/S/E/W references.
      out['GPSLatitude'] = loc.lat;
      out['GPSLongitude'] = loc.lng;
    } else {
      out['GPSLatitude'] = null;
      out['GPSLongitude'] = null;
      out['GPSLatitudeRef'] = null;
      out['GPSLongitudeRef'] = null;
    }
  }
  return out;
}

const EXIF_DIR = '(?:IFD\\d*|SubIFD\\d*|ExifIFD|InteropIFD|GPS|MakerNotes)\\b';
/** The ways ExifTool's EXIF writer (WriteExif.pl) says a directory is broken. */
const DAMAGED_EXIF = new RegExp(
  [
    `Error reading .*\\b${EXIF_DIR}`,
    `Bad ${EXIF_DIR} (?:offset for|directory)`,
    `Bad IFD or truncated file in ${EXIF_DIR}`,
    `Truncated ${EXIF_DIR} directory`,
    `(?:Bad|Invalid) format \\(.*\\) for ${EXIF_DIR}`,
    'Bad subdirectory start for',
  ].join('|'),
  'i',
);

/**
 * ExifTool could not read the file's EXIF block (a broken pointer or a
 * garbled directory, as some apps leave): EXIF tags can't be written, but XMP
 * and IPTC still can.
 */
export function isDamagedExifError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  // Without the file's path, which ExifTool adds at the end.
  return DAMAGED_EXIF.test(message.replace(/ - \/.*$/s, ''));
}

const isExifTag = (key: string) => key.startsWith('EXIF:') || key.startsWith('GPS') || key === 'XPKeywords';

/** The tags without the ones stored in the EXIF block; the date goes to XMP instead. */
export function withoutExifTags(tags: WriteTags): WriteTags {
  const rest = Object.fromEntries(Object.entries(tags).filter(([key]) => !isExifTag(key)));
  const date = tags['EXIF:DateTimeOriginal'];
  if (date) rest[XMP_DATE] = `${date}${tags['EXIF:OffsetTimeOriginal'] ?? ''}`;
  return rest;
}

/**
 * Why the EXIF tags can't simply be left out, or null when they can. Leaving
 * them out is safe only when nothing would be lost or come back: the date is
 * not changing or EXIF has none (XMP then holds it), and the file's Windows keywords / description already say what
 * would be written (the scan reads them back).
 */
export function exifFallbackProblem(
  tags: WriteTags,
  current: { XPKeywords?: unknown; ImageDescription?: unknown; DateTimeOriginal?: unknown; CreateDate?: unknown },
  dateChanged: boolean,
): string | null {
  const hasDate = current.DateTimeOriginal != null || current.CreateDate != null;
  if (dateChanged && hasDate && Object.keys(tags).some((k) => k.startsWith('EXIF:DateTime') || k === 'EXIF:CreateDate')) {
    return 'its date is stored there and cannot be changed';
  }
  if (Object.keys(tags).some((k) => k.startsWith('GPS'))) {
    return 'its location is stored there and cannot be changed';
  }
  const same = (a: unknown, b: unknown) => String(a ?? '').trim() === String(b ?? '').trim();
  if ('XPKeywords' in tags) {
    const now = splitXpKeywords(current.XPKeywords).join(';');
    if (now && !same(now, tags.XPKeywords)) return 'its Windows keywords (XPKeywords) cannot be updated';
  }
  if ('EXIF:ImageDescription' in tags && current.ImageDescription && !same(current.ImageDescription, tags['EXIF:ImageDescription'])) {
    return 'its description cannot be updated';
  }
  return null;
}
