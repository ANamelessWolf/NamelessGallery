import { seededRandom } from '../common/prng.js';

/**
 * Weighted shuffled feed without repeats.
 *
 * Every media item has a fixed random `shuffleKey` in [0, 1). A seed picks a
 * random start point per bucket; each bucket is read in key order from that
 * start, wrapping around once. Because the order is fully determined by the
 * seed, the cursor only stores how far each bucket was read, so pages never
 * repeat items and the same seed always yields the same feed.
 *
 * Buckets (by capture date): last 3 months, rest of the last year, older.
 */

export const BUCKETS = ['recent', 'year', 'older'] as const;
export type BucketName = (typeof BUCKETS)[number];
export type FeedWeights = Record<BucketName, number>;

export interface BucketState {
  /** Last shuffleKey returned, null before the first item of a phase. */
  k: number | null;
  /** True once reading wrapped around to keys below the start point. */
  w: boolean;
  /** True when the bucket has no more items. */
  d: boolean;
}

export interface FeedCursor {
  /** Page index (feeds the slot allocation PRNG). */
  p: number;
  /** Reference time for the bucket boundaries, fixed for the whole session. */
  now: number;
  b: Record<BucketName, BucketState>;
}

export interface KeyRange {
  gte?: number;
  gt?: number;
  lt?: number;
}

export interface Keyed {
  shuffleKey: number;
}

/** Fetches up to `limit` items of a bucket in a key range, ordered by shuffleKey ascending. */
export type BucketQuery<T extends Keyed> = (bucket: BucketName, range: KeyRange, limit: number, now: number) => Promise<T[]>;

export function initialCursor(now: number): FeedCursor {
  return {
    p: 0,
    now,
    b: {
      recent: { k: null, w: false, d: false },
      year: { k: null, w: false, d: false },
      older: { k: null, w: false, d: false },
    },
  };
}

export function bucketStart(seed: string, bucket: BucketName): number {
  return seededRandom(seed, 'start', bucket)();
}

/** Date boundaries of a bucket: [from, to). */
export function bucketRange(bucket: BucketName, now: number): { from: Date | null; to: Date | null } {
  const threeMonths = new Date(now);
  threeMonths.setMonth(threeMonths.getMonth() - 3);
  const oneYear = new Date(now);
  oneYear.setFullYear(oneYear.getFullYear() - 1);
  switch (bucket) {
    case 'recent':
      return { from: threeMonths, to: null };
    case 'year':
      return { from: oneYear, to: threeMonths };
    case 'older':
      return { from: null, to: oneYear };
  }
}

/** Picks a bucket for each of `n` slots, proportionally to the weights of the open buckets. */
export function allocateSlots(n: number, weights: FeedWeights, open: BucketName[], rng: () => number): BucketName[] {
  if (!open.length) return [];
  const total = open.reduce((sum, b) => sum + Math.max(0, weights[b]), 0);
  const slots: BucketName[] = [];
  for (let i = 0; i < n; i++) {
    if (total <= 0) {
      slots.push(open[Math.floor(rng() * open.length)]);
      continue;
    }
    let r = rng() * total;
    let chosen = open[open.length - 1];
    for (const b of open) {
      r -= Math.max(0, weights[b]);
      if (r < 0) {
        chosen = b;
        break;
      }
    }
    slots.push(chosen);
  }
  return slots;
}

/** Reads up to `n` more items from a bucket, wrapping around once. Mutates `state`. */
export async function readBucket<T extends Keyed>(
  bucket: BucketName,
  state: BucketState,
  start: number,
  n: number,
  now: number,
  query: BucketQuery<T>,
): Promise<T[]> {
  const out: T[] = [];
  if (state.d || n <= 0) return out;
  if (!state.w) {
    const range: KeyRange = state.k == null ? { gte: start } : { gt: state.k };
    const items = await query(bucket, range, n, now);
    out.push(...items);
    if (items.length) state.k = items[items.length - 1].shuffleKey;
    if (items.length < n) {
      state.w = true;
      state.k = null;
    }
  }
  if (state.w && out.length < n) {
    const range: KeyRange = state.k == null ? { lt: start } : { gt: state.k, lt: start };
    const need = n - out.length;
    const items = await query(bucket, range, need, now);
    out.push(...items);
    if (items.length) state.k = items[items.length - 1].shuffleKey;
    if (items.length < need) state.d = true;
  }
  return out;
}

export async function nextFeedPage<T extends Keyed>(options: {
  seed: string;
  cursor: FeedCursor | null;
  limit: number;
  weights: FeedWeights;
  now?: number;
  query: BucketQuery<T>;
}): Promise<{ items: T[]; cursor: FeedCursor | null }> {
  const state: FeedCursor = options.cursor ? structuredClone(options.cursor) : initialCursor(options.now ?? Date.now());
  const rng = seededRandom(options.seed, 'page', state.p);
  const open = () => BUCKETS.filter((b) => !state.b[b].d);
  const slots = allocateSlots(options.limit, options.weights, open(), rng);
  const fetched: Record<BucketName, T[]> = { recent: [], year: [], older: [] };

  // Fill each bucket's share; when a bucket runs dry, give its deficit to the others.
  let want: Record<BucketName, number> = { recent: 0, year: 0, older: 0 };
  for (const s of slots) want[s]++;
  for (let guard = 0; guard < 6; guard++) {
    let deficit = 0;
    for (const b of BUCKETS) {
      if (!want[b]) continue;
      const items = await readBucket(b, state.b[b], bucketStart(options.seed, b), want[b], state.now, options.query);
      fetched[b].push(...items);
      deficit += want[b] - items.length;
    }
    const remaining = open();
    if (!deficit || !remaining.length) break;
    want = { recent: 0, year: 0, older: 0 };
    for (const s of allocateSlots(deficit, options.weights, remaining, rng)) want[s]++;
  }

  // Interleave following the slot order, then append leftovers.
  const items: T[] = [];
  const idx: Record<BucketName, number> = { recent: 0, year: 0, older: 0 };
  for (const s of slots) {
    if (idx[s] < fetched[s].length) items.push(fetched[s][idx[s]++]);
  }
  const leftovers = BUCKETS.flatMap((b) => fetched[b].slice(idx[b]));
  // Spread leftovers deterministically instead of appending them in blocks.
  for (const item of leftovers) {
    const at = Math.floor(rng() * (items.length + 1));
    items.splice(at, 0, item);
  }

  state.p++;
  return { items, cursor: open().length ? state : null };
}
