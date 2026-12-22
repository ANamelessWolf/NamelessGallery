import type { QueryFilter } from 'mongoose';
import type { Media } from '../database/schemas/media.schema.js';
import { albumFilter, type UnsortedAlbum } from '../media/media-query.js';

/**
 * Leaves the albums turned off in Settings out of the daily feed. An album is a
 * category, or the unsorted folder (listed as an album). `{}` when none is off,
 * so new albums join the feed on their own.
 */
export function feedAlbumsFilter(hidden: string[], unsorted: UnsortedAlbum): QueryFilter<Media> {
  if (!hidden.length) return {};
  return { $nor: hidden.map((name) => albumFilter(name, unsorted)) };
}
