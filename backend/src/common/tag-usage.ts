import type { Model } from 'mongoose';
import type { Media } from '../database/schemas/media.schema.js';
import type { TagKind } from '../database/schemas/tag.schema.js';

/** The media field that carries a tag of each kind. */
export const TAG_FIELD: Record<TagKind, 'tags' | 'people' | 'characters'> = {
  topic: 'tags',
  person: 'people',
  character: 'characters',
};

/** Filter for present files that carry `key` (lower case) in the field of `kind`. */
export function tagUsageFilter(kind: TagKind, key: string): Record<string, unknown> {
  const field = TAG_FIELD[kind];
  return {
    missing: false,
    $expr: { $in: [key, { $map: { input: { $ifNull: [`$${field}`, []] }, in: { $toLower: '$$this' } } }] },
  };
}

/**
 * Whether any file still carries the tag. A tag record nobody uses (left over
 * after files moved or lost the name) is hidden from Organize → Tags, so it
 * must not block giving the name another kind.
 */
export async function isTagUsed(media: Model<Media>, kind: TagKind, key: string): Promise<boolean> {
  return (await media.exists(tagUsageFilter(kind, key))) != null;
}
