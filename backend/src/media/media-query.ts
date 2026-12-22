import { Types, type QueryFilter } from 'mongoose';
import { z } from 'zod';
import { escapeRegex } from '../common/cursor.js';
import type { Media } from '../database/schemas/media.schema.js';

/** Sentinel for "files that sit directly in the category". */
export const NO_SUBCATEGORY = '__none__';

/**
 * A list of names in one query value: separated by commas, or by ";" when a
 * name has a comma in it ("Alanis Montes, Sama;"). Names never contain ";".
 */
export function splitNames(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(value.includes(';') ? ';' : ',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const csvList = z.string().optional().transform(splitNames);

const bboxSchema = z
  .string()
  .optional()
  .transform((v, ctx) => {
    if (!v) return undefined;
    const parts = v.split(',').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
      ctx.addIssue({ code: 'custom', message: 'bbox must be west,south,east,north' });
      return z.NEVER;
    }
    const [west, south, east, north] = parts;
    return { west, south, east, north };
  });

export const mediaQuerySchema = z.object({
  category: z.string().optional(),
  /** Subcategory name, or "__none__" for files directly in the category. */
  sub: z.string().optional(),
  /** Comma separated; all must match (any with tagMatch=any). */
  tags: csvList,
  /** How `tags` combine: all of them (default) or any of them. */
  tagMatch: z.enum(['all', 'any']).default('all'),
  /** Comma separated; all must match. */
  person: csvList,
  /** Comma separated; all must match. */
  character: csvList,
  /** Free text: file name, description, place, tags. */
  q: z.string().trim().max(200).optional(),
  from: z.iso.datetime({ offset: true }).or(z.iso.date()).optional(),
  to: z.iso.datetime({ offset: true }).or(z.iso.date()).optional(),
  type: z.enum(['image', 'video']).optional(),
  favorite: z.stringbool().optional(),
  /** true: files without people, characters or tags (the primary tag, its folder, does not count). */
  untagged: z.stringbool().optional(),
  /** true: files without people or characters (tags may be there). */
  unknown: z.stringbool().optional(),
  /** true: only copies of another file (same content; the original is left out, see duplicates.ts). */
  duplicates: z.stringbool().optional(),
  /** true: only worse versions of another photo (the best one is left out, see the `similar` command). */
  similar: z.stringbool().optional(),
  /** With `duplicates` / `similar`: the original / best file of each group too. */
  withOriginals: z.stringbool().optional(),
  root: z.string().optional(),
  inbox: z.stringbool().optional(),
  /** Files directly inside this root-relative folder (use with root). */
  folder: z.string().max(500).optional(),
  bbox: bboxSchema,
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(60),
});

export type MediaQuery = z.infer<typeof mediaQuerySchema>;

export function bboxFilter(b: { west: number; south: number; east: number; north: number }): QueryFilter<Media> {
  const lat = { 'location.coordinates.1': { $gte: b.south, $lte: b.north } };
  if (b.west <= b.east) {
    return { ...lat, 'location.coordinates.0': { $gte: b.west, $lte: b.east } };
  }
  // The box crosses the antimeridian.
  return {
    ...lat,
    $or: [{ 'location.coordinates.0': { $gte: b.west } }, { 'location.coordinates.0': { $lte: b.east } }],
  };
}

/** Files with nobody in them: no people and no characters (missing fields count as empty). */
export function unknownFilter(): QueryFilter<Media> {
  return { 'people.0': { $exists: false }, 'characters.0': { $exists: false } };
}

/** Files with no people, no characters and no tag besides the primary tag (its folder). */
export function untaggedFilter(): QueryFilter<Media> {
  const empty = (field: string) => ({ $eq: [{ $size: { $ifNull: [field, []] } }, 0] });
  return {
    $expr: {
      $and: [
        empty('$people'),
        empty('$characters'),
        {
          $eq: [
            {
              $size: {
                $filter: {
                  input: { $ifNull: ['$tags', []] },
                  cond: { $ne: [{ $toLower: '$$this' }, { $toLower: { $ifNull: ['$primaryTag', ''] } }] },
                },
              },
            },
            0,
          ],
        },
      ],
    },
  };
}

/** Where the unsorted folder is: its files have no category, but it is browsed as an album. */
export interface UnsortedAlbum {
  libraryRoot: string;
  unsortedFolder: string;
}

/** Files of one album: a category, or the unsorted folder by its name. */
export function albumFilter(name: string, unsorted?: UnsortedAlbum): QueryFilter<Media> {
  if (!unsorted || name.toLowerCase() !== unsorted.unsortedFolder.toLowerCase()) return { category: name };
  return { root: unsorted.libraryRoot, category: null, path: new RegExp(`^${escapeRegex(unsorted.unsortedFolder)}/`, 'i') };
}

/** Builds the MongoDB filter for a media search. Pure, so it is unit-tested. */
export function buildMediaFilter(q: Omit<MediaQuery, 'cursor' | 'limit'>, unsorted?: UnsortedAlbum): QueryFilter<Media> {
  const and: QueryFilter<Media>[] = [{ missing: false }];
  if (q.root) and.push({ root: q.root });
  if (q.category) and.push(albumFilter(q.category, unsorted));
  if (q.sub) and.push({ subcategory: q.sub === NO_SUBCATEGORY ? null : q.sub });
  if (q.tags.length) {
    const tags = q.tags.map((t) => new RegExp(`^${escapeRegex(t)}$`, 'i'));
    and.push({ tags: q.tagMatch === 'any' ? { $in: tags } : { $all: tags } });
  }
  if (q.person.length) and.push({ people: { $all: q.person.map((p) => new RegExp(`^${escapeRegex(p)}$`, 'i')) } });
  if (q.character?.length) {
    and.push({ characters: { $all: q.character.map((c) => new RegExp(`^${escapeRegex(c)}$`, 'i')) } });
  }
  if (q.type) and.push({ type: q.type });
  if (q.favorite != null) and.push({ favorite: q.favorite });
  if (q.inbox != null) and.push({ inbox: q.inbox });
  if (q.untagged) and.push(untaggedFilter());
  if (q.unknown) and.push(unknownFilter());
  if (q.folder != null) {
    const folder = q.folder.replace(/^\/+|\/+$/g, '');
    and.push({ path: new RegExp(folder ? `^${escapeRegex(folder)}/[^/]+$` : '^[^/]+$') });
  }
  if (q.from || q.to) {
    const range: Record<string, Date> = {};
    if (q.from) range.$gte = new Date(q.from);
    if (q.to) {
      const to = new Date(q.to);
      // A plain date includes the whole day.
      if (/^\d{4}-\d{2}-\d{2}$/.test(q.to)) to.setUTCDate(to.getUTCDate() + 1);
      range[/^\d{4}-\d{2}-\d{2}$/.test(q.to) ? '$lt' : '$lte'] = to;
    }
    and.push({ takenAt: range });
  }
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i');
    and.push({ $or: [{ name: rx }, { description: rx }, { placeName: rx }, { tags: rx }, { people: rx }, { characters: rx }, { subcategory: rx }] });
  }
  if (q.bbox) and.push(bboxFilter(q.bbox));
  return and.length === 1 ? and[0] : { $and: and };
}

export interface DateCursor {
  t: string | null;
  id: string;
}

/** Keyset condition for sorting by takenAt desc, _id desc. */
export function afterDateCursor(cursor: DateCursor): QueryFilter<Media> {
  const id = new Types.ObjectId(cursor.id);
  if (cursor.t == null) return { takenAt: null, _id: { $lt: id } };
  const t = new Date(cursor.t);
  return {
    $or: [{ takenAt: { $lt: t } }, { takenAt: t, _id: { $lt: id } }, { takenAt: null }],
  };
}
