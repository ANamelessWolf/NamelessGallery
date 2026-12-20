import type { Media } from '../database/schemas/media.schema.js';
import { hashHex } from '../common/hash.js';

type MediaLike = Media & { _id: unknown };

export interface MediaDto {
  id: string;
  type: 'image' | 'video';
  root: string;
  path: string;
  name: string;
  category: string | null;
  subcategory: string | null;
  primaryTag: string | null;
  tags: string[];
  people: string[];
  characters: string[];
  description: string | null;
  favorite: boolean;
  rating: number;
  takenAt: string | null;
  takenAtOffset: string | null;
  location: { lat: number; lng: number } | null;
  placeName: string | null;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  sizeBytes: number;
  motionPhoto: boolean;
  inbox: boolean;
  tooDeep: boolean;
  thumbsReady: boolean;
  /** Thumbnail URLs (relative to the server). */
  thumbs: { small: string; medium: string; large: string };
  /** Original file. */
  fileUrl: string;
  /** Short video inside a motion photo; null for other files. */
  motionUrl: string | null;
  /** Best playable URL for videos (H.264 copy when the original is HEVC), null while transcoding. */
  playbackUrl: string | null;
  needsTranscode: boolean;
  /** A copy of another file (same content). Set by lists and the details endpoint. */
  duplicate?: boolean;
  /** A worse version (recompressed, resized, other light) of another photo. Set by lists and the details endpoint. */
  similar?: boolean;
  /** The original of other files with the same content. Set by lists and the details endpoint. */
  hasCopies?: boolean;
  /** The best version of other photos marked as similar. Set by lists and the details endpoint. */
  hasSimilar?: boolean;
}

export function toMediaDto(doc: MediaLike): MediaDto {
  const id = String(doc._id);
  const v = hashHex(doc.hash).slice(0, 12);
  const base = `/api/media/${id}`;
  const fileUrl = `${base}/file?v=${v}`;
  const [lng, lat] = doc.location?.coordinates ?? [];
  return {
    id,
    type: doc.type,
    root: doc.root,
    path: doc.path,
    name: doc.name,
    category: doc.category,
    subcategory: doc.subcategory,
    primaryTag: doc.primaryTag,
    tags: doc.tags ?? [],
    people: doc.people ?? [],
    characters: doc.characters ?? [],
    description: doc.description,
    favorite: doc.favorite,
    rating: doc.rating,
    takenAt: doc.takenAt ? new Date(doc.takenAt).toISOString() : null,
    takenAtOffset: doc.takenAtOffset,
    location: lat != null && lng != null ? { lat, lng } : null,
    placeName: doc.placeName,
    width: doc.width,
    height: doc.height,
    durationSec: doc.durationSec,
    sizeBytes: doc.sizeBytes,
    motionPhoto: doc.motionPhoto,
    inbox: doc.inbox,
    tooDeep: doc.tooDeep,
    thumbsReady: doc.thumbsReady,
    thumbs: {
      small: `${base}/thumb?size=320&v=${v}`,
      medium: `${base}/thumb?size=640&v=${v}`,
      large: `${base}/thumb?size=1600&v=${v}`,
    },
    fileUrl,
    motionUrl: doc.motionPhoto ? `${base}/motion?v=${v}` : null,
    // Videos always play from the original (no converted copies are made).
    playbackUrl: doc.type === 'video' ? fileUrl : null,
    needsTranscode: doc.needsTranscode,
  };
}

/** Full path of a file on the host: "C:\Photos" + "Trips/a.jpg" -> "C:\Photos\Trips\a.jpg". */
export function hostPath(hostRoot: string | undefined, relPath: string): string | null {
  if (!hostRoot) return null;
  const windows = /^[a-z]:|\\/i.test(hostRoot);
  return windows ? `${hostRoot}\\${relPath.replaceAll('/', '\\')}` : `${hostRoot}/${relPath}`;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
