import { z } from 'zod';
import { dedupeCaseInsensitive, validateFolderName } from '../common/library-path.js';

/**
 * Pure rules for bulk edits: the editable state of a file, the change request
 * and how a change turns one state into another. No I/O here.
 */

/** Metadata fields NamelessGallery writes into files (see docs/metadata.md). */
export interface MetadataFields {
  tags: string[];
  people: string[];
  /** Animated / fictional characters. Unlike people, a character can be the primary tag. */
  characters: string[];
  description: string | null;
  rating: number;
  /** ISO instant. */
  takenAt: string | null;
  takenAtOffset: string | null;
  location: { lat: number; lng: number } | null;
}

export type MetadataField = keyof MetadataFields;

/** Where a file lives in the library: category / subcategory / primary tag. */
export interface Placement {
  category: string | null;
  subcategory: string | null;
  primaryTag: string | null;
}

export interface EditableState extends MetadataFields, Placement {}

const OFFSET = /^[+-](?:0\d|1[0-4]):[0-5]\d$/;
const LOCAL_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;

export const tagNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((v) => !v.includes(';'), 'Tags cannot contain ";"');

export const folderNameSchema = z
  .string()
  .max(120)
  .superRefine((v, ctx) => {
    const problem = validateFolderName(v);
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
  })
  .transform((v) => v.trim());

export const changesSchema = z
  .object({
    addTags: z.array(tagNameSchema).max(50),
    removeTags: z.array(tagNameSchema).max(50),
    addPeople: z.array(tagNameSchema).max(50),
    removePeople: z.array(tagNameSchema).max(50),
    addCharacters: z.array(tagNameSchema).max(50),
    removeCharacters: z.array(tagNameSchema).max(50),
    /** Renames a tag (or person) everywhere; renames the folder when it is the primary tag. */
    renameTag: z.object({ from: tagNameSchema, to: tagNameSchema }),
    /** Turns a topic tag into a person (PersonInImage). People are never the primary tag. */
    tagToPerson: tagNameSchema,
    /** Turns a person back into a topic tag. */
    personToTag: tagNameSchema,
    /** Turns a topic tag into a character (lr:hierarchicalSubject "Characters|Name"). */
    tagToCharacter: tagNameSchema,
    /** Turns a character back into a topic tag. */
    characterToTag: tagNameSchema,
    /**
     * The collection: the tag (or character) that names the third folder level; the
     * tag is added when missing. null moves the file up to its subcategory. A file
     * moved to another subcategory leaves its collection unless this is given.
     */
    primaryTag: folderNameSchema.nullable(),
    /** Moves files. category null = the unsorted folder. */
    placement: z.object({
      category: folderNameSchema.nullable(),
      subcategory: folderNameSchema.nullable().default(null),
    }),
    description: z.string().trim().max(2000).nullable(),
    favorite: z.boolean(),
    /** Sets the capture time: local wall time plus its UTC offset. */
    takenAt: z.object({
      local: z.string().regex(LOCAL_DATETIME, 'Expected YYYY-MM-DDTHH:mm[:ss]'),
      offset: z.string().regex(OFFSET, 'Expected an offset like -06:00'),
    }),
    /** Shifts the capture time (e.g. a camera with the wrong clock). Keeps the offset. */
    shiftMinutes: z.number().int().min(-60 * 24 * 365 * 50).max(60 * 24 * 365 * 50),
    location: z
      .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
      .nullable(),
  })
  .partial()
  .refine((c) => Object.keys(c).length > 0, 'No changes requested')
  .refine((c) => !(c.takenAt && c.shiftMinutes != null), 'Use either takenAt or shiftMinutes, not both');

export type Changes = z.infer<typeof changesSchema>;

export interface ApplyContext {
  /** Lower-case names of tags declared as people. */
  personKeys: Set<string>;
  /** Lower-case names of tags declared as characters. */
  characterKeys?: Set<string>;
}

export interface ApplyResult {
  after: EditableState;
  warnings: string[];
  /** True when the request asked to change the folder (placement or primary tag). */
  placementRequested: boolean;
}

const lower = (s: string) => s.toLowerCase();
const without = (list: string[], remove: string[]) => {
  const keys = new Set(remove.map(lower));
  return list.filter((v) => !keys.has(lower(v)));
};
const has = (list: string[], value: string) => list.some((v) => lower(v) === lower(value));

/** Formats a date at a UTC offset as "YYYY-MM-DDTHH:mm:ss" wall time. */
export function wallTime(iso: string, offset: string | null): string {
  const date = new Date(iso);
  const minutes = offset ? offsetMinutes(offset) : -date.getTimezoneOffset();
  const shifted = new Date(date.getTime() + minutes * 60_000);
  return shifted.toISOString().slice(0, 19);
}

export function offsetMinutes(offset: string): number {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/** Applies a change request to one file's state. */
export function applyChanges(before: EditableState, changes: Changes, ctx: ApplyContext): ApplyResult {
  const warnings: string[] = [];
  let tags = [...before.tags];
  let people = [...before.people];
  let characters = [...(before.characters ?? [])];
  const characterKeys = ctx.characterKeys ?? new Set<string>();
  let primaryTag = before.primaryTag;
  let { category, subcategory } = before;
  let placementRequested = false;

  if (changes.renameTag) {
    const { from, to } = changes.renameTag;
    tags = tags.map((t) => (lower(t) === lower(from) ? to : t));
    people = people.map((p) => (lower(p) === lower(from) ? to : p));
    characters = characters.map((c) => (lower(c) === lower(from) ? to : c));
    if (primaryTag && lower(primaryTag) === lower(from)) {
      const problem = validateFolderName(to);
      if (problem) {
        warnings.push(`"${to}" cannot be a folder name (${problem}); the file stays in "${primaryTag}"`);
      } else {
        primaryTag = to;
        placementRequested = true;
      }
    }
  }
  // Back to topic first, so person <-> character is "toTag" + "tagTo".
  if (changes.characterToTag) {
    const name = changes.characterToTag;
    if (has(characters, name)) {
      characters = without(characters, [name]);
      tags = [...tags, name];
    }
  }
  if (changes.personToTag) {
    const name = changes.personToTag;
    if (has(people, name)) {
      people = without(people, [name]);
      tags = [...tags, name];
    }
  }
  if (changes.tagToCharacter) {
    const name = changes.tagToCharacter;
    if (has(tags, name)) {
      tags = without(tags, [name]);
      characters = [...characters, name];
    }
  }
  if (changes.tagToPerson) {
    const name = changes.tagToPerson;
    if (has(tags, name)) {
      tags = without(tags, [name]);
      people = [...people, name];
    }
  }
  if (changes.removeTags) tags = without(tags, changes.removeTags);
  if (changes.addTags) tags = [...tags, ...changes.addTags];
  if (changes.removePeople) people = without(people, changes.removePeople);
  if (changes.addPeople) people = [...people, ...changes.addPeople];
  if (changes.removeCharacters) characters = without(characters, changes.removeCharacters);
  if (changes.addCharacters) characters = [...characters, ...changes.addCharacters];
  people = dedupeCaseInsensitive(people);
  // A name is a person, a character or a topic, never two of them.
  characters = without(dedupeCaseInsensitive(characters), people);
  tags = without(dedupeCaseInsensitive(tags), [...people, ...characters]);

  if (changes.placement) {
    placementRequested = true;
    const sameKey = (a: string | null, b: string | null) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase();
    const nextCategory = changes.placement.category;
    const nextSubcategory = nextCategory ? changes.placement.subcategory : null;
    // A collection belongs to its subcategory: a file moved elsewhere stays at the
    // new subcategory's level (keeping the tag) unless a collection is given there.
    if (!sameKey(category, nextCategory) || !sameKey(subcategory, nextSubcategory)) primaryTag = null;
    category = nextCategory;
    subcategory = nextSubcategory;
  }
  if (changes.primaryTag !== undefined) {
    placementRequested = true;
    primaryTag = changes.primaryTag;
    if (primaryTag && !has(tags, primaryTag) && !has(people, primaryTag) && !has(characters, primaryTag)) {
      if (characterKeys.has(lower(primaryTag))) characters = [primaryTag, ...characters];
      else tags = [primaryTag, ...tags];
    }
  }

  // Primary tag rules.
  if (primaryTag) {
    const isPerson = has(people, primaryTag) || ctx.personKeys.has(lower(primaryTag));
    if (isPerson) {
      if (changes.primaryTag) warnings.push(`"${primaryTag}" is a person and cannot be the primary tag`);
      primaryTag = null;
      placementRequested = placementRequested || before.primaryTag !== null;
    } else if (!has(tags, primaryTag) && !has(characters, primaryTag)) {
      // The primary tag was removed: the file moves up to its subcategory.
      primaryTag = null;
      placementRequested = true;
    } else if (!category || !subcategory) {
      if (changes.primaryTag) warnings.push('A primary tag needs a category and a subcategory (three-level rule)');
      primaryTag = null;
    } else if (has(characters, primaryTag)) {
      characters = [primaryTag, ...without(characters, [primaryTag])];
    } else {
      // Keep the folder's spelling first.
      tags = [primaryTag, ...without(tags, [primaryTag])];
    }
  }

  let rating = before.rating;
  if (changes.favorite !== undefined) {
    if (changes.favorite) rating = 5;
    else if (rating >= 4) rating = 0;
  }

  let { takenAt, takenAtOffset } = before;
  if (changes.takenAt) {
    const local = changes.takenAt.local.length === 16 ? `${changes.takenAt.local}:00` : changes.takenAt.local;
    takenAt = new Date(`${local}${changes.takenAt.offset}`).toISOString();
    takenAtOffset = changes.takenAt.offset;
  } else if (changes.shiftMinutes != null) {
    if (takenAt) takenAt = new Date(new Date(takenAt).getTime() + changes.shiftMinutes * 60_000).toISOString();
    else warnings.push('No capture time to shift');
  }

  const description = changes.description !== undefined ? changes.description || null : before.description;
  const location = changes.location !== undefined ? changes.location : before.location;

  return {
    after: { tags, people, characters, description, rating, takenAt, takenAtOffset, location, category, subcategory, primaryTag },
    warnings,
    placementRequested,
  };
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Metadata fields that differ between two states. Tags, people and characters
 * are written together (dc:subject holds all three), so any one changing includes all.
 */
export function metadataDiff(
  before: MetadataFields,
  after: MetadataFields,
): { before: Partial<MetadataFields>; after: Partial<MetadataFields> } | null {
  const b: Partial<MetadataFields> = {};
  const a: Partial<MetadataFields> = {};
  const set = <K extends MetadataField>(key: K) => {
    b[key] = before[key];
    a[key] = after[key];
  };
  // Order matters only for the primary tag, which comes from the folder, so compare as sets.
  const sortedKeys = (l: string[]) => l.map(lower).sort();
  const beforeCharacters = before.characters ?? [];
  const afterCharacters = after.characters ?? [];
  if (
    !sameList(sortedKeys(before.tags), sortedKeys(after.tags)) ||
    !sameList(sortedKeys(before.people), sortedKeys(after.people)) ||
    !sameList(sortedKeys(beforeCharacters), sortedKeys(afterCharacters))
  ) {
    set('tags');
    set('people');
    b.characters = beforeCharacters;
    a.characters = afterCharacters;
  }
  if (before.description !== after.description) set('description');
  if (before.rating !== after.rating) set('rating');
  if (before.takenAt !== after.takenAt || before.takenAtOffset !== after.takenAtOffset) {
    set('takenAt');
    set('takenAtOffset');
  }
  const loc = (l: MetadataFields['location']) => (l ? `${l.lat.toFixed(7)},${l.lng.toFixed(7)}` : '');
  if (loc(before.location) !== loc(after.location)) set('location');
  return Object.keys(a).length ? { before: b, after: a } : null;
}
