export type MediaType = 'image' | 'video';

export interface Media {
  id: string;
  type: MediaType;
  root: string;
  path: string;
  name: string;
  category: string | null;
  subcategory: string | null;
  primaryTag: string | null;
  tags: string[];
  people: string[];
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
  thumbs: { small: string; medium: string; large: string };
  fileUrl: string;
  playbackUrl: string | null;
  needsTranscode: boolean;
  duplicates?: number;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface FeedPage extends Page<Media> {
  mode: 'mixed' | 'chronological';
  seed: string;
}

export interface CategorySummary {
  name: string;
  count: number;
  photos: number;
  videos: number;
  latestAt: string | null;
  cover: Media | null;
  subcategories: number;
}

export interface SubcategorySummary {
  name: string | null;
  count: number;
  latestAt: string | null;
  cover: Media | null;
}

export interface NameCount {
  name: string;
  count: number;
}

export interface CategoryProfile {
  category: CategorySummary;
  subcategories: SubcategorySummary[];
  tags: NameCount[];
  people: NameCount[];
}

export interface MediaFilters {
  category?: string;
  sub?: string;
  tags?: string[];
  person?: string[];
  q?: string;
  from?: string;
  to?: string;
  type?: MediaType;
  favorite?: boolean;
  root?: string;
  inbox?: boolean;
  bbox?: string;
}

export interface Device {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string | null;
}

export interface UserSettings {
  feedMode: 'mixed' | 'chronological';
  feedWeights: { recent: number; year: number; older: number };
  editMode: 'copy';
}

export interface ScanReport {
  scanId: string;
  startedAt: string;
  finishedAt: string;
  counts: Record<string, number>;
  tooDeepFolders: string[];
  invalidFolderNames: string[];
  personFolders: string[];
  duplicates: number;
  errors: Array<{ path: string; error: string }>;
}

export interface LibraryStatus {
  mediaMode: 'ro' | 'rw';
  roots: string[];
  libraryRoot: string;
  counts: { total: number; missing: number; pendingThumbs: number; thumbErrors: number; tooDeep: number };
  scan: { state: string; progress: unknown } | null;
  queues: Record<string, Record<string, number>>;
  lastScan: ScanReport | null;
}

/** Sentinel the API uses for files placed directly in a category. */
export const NO_SUBCATEGORY = '__none__';

export interface MapCluster {
  lat: number;
  lng: number;
  count: number;
  cover: Media;
  placeName: string | null;
  /** [west, south, east, north] */
  bbox: [number, number, number, number];
}
