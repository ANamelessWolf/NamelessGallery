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
  /** Animated / fictional characters (lr:hierarchicalSubject "Characters|Name"). */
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
  thumbs: { small: string; medium: string; large: string };
  fileUrl: string;
  /** Short video inside a motion photo; null for other files. */
  motionUrl: string | null;
  playbackUrl: string | null;
  needsTranscode: boolean;
  duplicates?: number;
  /** A copy of another file with the same content (the original is not marked). */
  duplicate?: boolean;
  /** A worse version of another photo: recompressed, smaller or with other light (the best is not marked). */
  similar?: boolean;
  /** The original of other files with the same content. */
  hasCopies?: boolean;
  /** The best version of other, similar photos. */
  hasSimilar?: boolean;
  /** Full path on the PC (details endpoint only). */
  windowsPath?: string | null;
}

/** Another file with the same content or picture; `original` is the one to keep. */
export type MediaVersion = Media & { original: boolean };

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Feed filter: this week / month (any year) or this year. */
export type FeedPeriod = 'week' | 'month' | 'year';

export interface FeedPage extends Page<Media> {
  mode: 'mixed' | 'chronological';
  period: FeedPeriod | null;
  seed: string;
}

export interface CategorySummary {
  name: string;
  count: number;
  photos: number;
  videos: number;
  latestAt: string | null;
  /** Oldest date taken: with latestAt, the album's date range. */
  earliestAt: string | null;
  /** Most frequent place names, up to three. */
  places: string[];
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
  characters: NameCount[];
}

/** Counters of the search page (GET /api/media/stats). */
export interface MediaStats {
  /** Files matching the filters except type and favorite. */
  images: number;
  videos: number;
  favoriteImages: number;
  favoriteVideos: number;
  /** Whole library. */
  albums: number;
  people: number;
  places: number;
}

export interface MediaFilters {
  /** Only files without tags, people or characters. */
  untagged?: boolean;
  /** Only files without people or characters. */
  unknown?: boolean;
  /** Only copies of another file. */
  duplicates?: boolean;
  /** Only worse versions of another photo. */
  similar?: boolean;
  /** With the two above: the original / best file too. */
  withOriginals?: boolean;
  category?: string;
  sub?: string;
  tags?: string[];
  person?: string[];
  character?: string[];
  q?: string;
  from?: string;
  to?: string;
  type?: MediaType;
  favorite?: boolean;
  root?: string;
  inbox?: boolean;
  folder?: string;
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
  /** Files tagged #NSFW are hidden everywhere unless this is on. */
  showNsfw: boolean;
  /** Files tagged #Private are hidden everywhere unless this is on. */
  showPrivate: boolean;
  /** Albums (category names, or the unsorted folder) left out of the daily feed. */
  feedHiddenAlbums: string[];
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
  /** PUBLIC_URLS from the server's .env: how phones reach it. */
  publicUrls?: string[];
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

/** Bulk edit request (PATCH /api/media/bulk). Omitted fields stay unchanged. */
export interface Changes {
  addTags?: string[];
  removeTags?: string[];
  addPeople?: string[];
  removePeople?: string[];
  addCharacters?: string[];
  removeCharacters?: string[];
  renameTag?: { from: string; to: string };
  primaryTag?: string | null;
  placement?: { category: string | null; subcategory: string | null };
  description?: string | null;
  favorite?: boolean;
  takenAt?: { local: string; offset: string };
  shiftMinutes?: number;
  location?: { lat: number; lng: number } | null;
}

export interface MetadataFields {
  tags: string[];
  people: string[];
  characters?: string[];
  description: string | null;
  rating: number;
  takenAt: string | null;
  takenAtOffset: string | null;
  location: { lat: number; lng: number } | null;
}

export interface PlanItem {
  mediaId: string;
  name: string;
  type: MediaType;
  from: { root: string; path: string };
  to: { root: string; path: string } | null;
  metadata: { before: Partial<MetadataFields>; after: Partial<MetadataFields> } | null;
  skipped: string | null;
  warnings: string[];
  /** Editor: the copy to create at `to`. */
  edit?: { crop: EditRequest['crop'] | null; resize: EditRequest['resize'] | null; width: number; height: number };
  /** Undo of an edit: the copy to delete. */
  remove?: { root: string; path: string };
}

/** Photo editor request (POST /api/media/:id/edit). Crop values are fractions of the displayed image. */
export interface EditRequest {
  crop?: { x: number; y: number; width: number; height: number };
  resize?: { percent: number } | { longSide: number } | { width: number } | { height: number };
}

export interface Plan {
  kind: OperationKind;
  summary: string;
  writable: boolean;
  items: PlanItem[];
  counts: { total: number; moves: number; metadata: number; skipped: number };
  warnings: string[];
}

export interface PlanResult {
  operationId: string | null;
  plan: Plan;
}

export type OperationKind = 'import' | 'bulk-edit' | 'edit' | 'delete' | 'rename' | 'undo';
export type OperationStatus = 'pending' | 'running' | 'done' | 'partial' | 'failed' | 'undone' | 'partially-undone';

export interface OperationSummary {
  id: string;
  kind: OperationKind;
  status: OperationStatus;
  summary: string;
  undoOf: string | null;
  undoneBy: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  steps: { total: number; done: number; failed: number };
  canUndo: boolean;
}

export interface OperationStep {
  mediaId: string;
  name: string;
  move?: { root: string; fromPath: string; toRoot: string; toPath: string };
  metadata?: { before: Partial<MetadataFields>; after: Partial<MetadataFields> };
  status: 'pending' | 'done' | 'failed' | 'undone' | 'skipped';
  error?: string;
}

export interface OperationDetail extends Omit<OperationSummary, 'steps'> {
  steps: OperationStep[];
}

export interface Source {
  id: string;
  name: string;
  root: string;
  folder: string;
  destination: string | null;
  autoImport: boolean;
  enabled: boolean;
  pending: number;
}

/** GET /media/tags: usage counts, most used first. */
export interface TagLists {
  topics: NameCount[];
  people: NameCount[];
  characters: NameCount[];
}

/** A person is never a folder name; a character can be. */
export type TagKind = 'topic' | 'person' | 'character';

export interface TagInfo {
  key: string;
  name: string;
  kind: TagKind;
  count: number;
  primaryCount: number;
}

/** A character of the catalog (GET /characters). */
export interface CharacterInfo {
  key: string;
  name: string;
  count: number;
  anilistId: number | null;
  nativeName: string | null;
  series: string[];
  imageUrl: string | null;
}

/** AniList search result (GET /characters/lookup). */
export interface AnilistResult {
  id: number;
  name: string;
  nativeName: string | null;
  series: string[];
  imageUrl: string | null;
  /** Catalog name when it is already one of yours. */
  inCatalog: string | null;
}
