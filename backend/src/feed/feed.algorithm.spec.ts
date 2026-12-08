import { allocateSlots, bucketRange, nextFeedPage, type BucketName, type BucketQuery, type FeedCursor } from './feed.algorithm.js';
import { mulberry32 } from '../common/prng.js';

interface Item {
  id: string;
  shuffleKey: number;
  bucket: BucketName;
}

function makeItems(counts: Record<BucketName, number>): Item[] {
  const rng = mulberry32(42);
  const items: Item[] = [];
  for (const bucket of ['recent', 'year', 'older'] as BucketName[]) {
    for (let i = 0; i < counts[bucket]; i++) items.push({ id: `${bucket}-${i}`, shuffleKey: rng(), bucket });
  }
  return items;
}

function queryFor(items: Item[]): BucketQuery<Item> {
  return async (bucket, range, limit) =>
    items
      .filter((i) => i.bucket === bucket)
      .filter((i) => (range.gte == null || i.shuffleKey >= range.gte) && (range.gt == null || i.shuffleKey > range.gt) && (range.lt == null || i.shuffleKey < range.lt))
      .sort((a, b) => a.shuffleKey - b.shuffleKey)
      .slice(0, limit);
}

async function readAll(items: Item[], seed: string, limit: number) {
  const seen: Item[] = [];
  let cursor: FeedCursor | null = null;
  let pages = 0;
  do {
    const page: { items: Item[]; cursor: FeedCursor | null } = await nextFeedPage({
      seed,
      cursor,
      limit,
      weights: { recent: 60, year: 25, older: 15 },
      now: 0,
      query: queryFor(items),
    });
    seen.push(...page.items);
    cursor = page.cursor ? JSON.parse(JSON.stringify(page.cursor)) : null;
    if (++pages > 1000) throw new Error('feed never ends');
  } while (cursor);
  return seen;
}

describe('nextFeedPage', () => {
  it('returns every item exactly once', async () => {
    const items = makeItems({ recent: 37, year: 120, older: 403 });
    const seen = await readAll(items, 'seed-1', 25);
    expect(seen).toHaveLength(items.length);
    expect(new Set(seen.map((i) => i.id)).size).toBe(items.length);
  });

  it('is deterministic for a seed and differs between seeds', async () => {
    const items = makeItems({ recent: 50, year: 50, older: 50 });
    const a = (await readAll(items, 'same', 20)).map((i) => i.id);
    const b = (await readAll(items, 'same', 20)).map((i) => i.id);
    const c = (await readAll(items, 'other', 20)).map((i) => i.id);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('weights the first pages toward recent items', async () => {
    const items = makeItems({ recent: 1000, year: 1000, older: 1000 });
    const page = await nextFeedPage({ seed: 's', cursor: null, limit: 100, weights: { recent: 60, year: 25, older: 15 }, now: 0, query: queryFor(items) });
    const recent = page.items.filter((i) => i.bucket === 'recent').length;
    expect(recent).toBeGreaterThan(45);
    expect(recent).toBeLessThan(75);
  });

  it('handles empty buckets and an empty library', async () => {
    const onlyOld = makeItems({ recent: 0, year: 0, older: 10 });
    expect(await readAll(onlyOld, 'x', 4)).toHaveLength(10);
    expect(await readAll([], 'x', 4)).toHaveLength(0);
  });
});

describe('allocateSlots', () => {
  it('only uses open buckets', () => {
    const slots = allocateSlots(50, { recent: 60, year: 25, older: 15 }, ['older'], mulberry32(1));
    expect(new Set(slots)).toEqual(new Set(['older']));
  });
});

describe('bucketRange', () => {
  it('splits by 3 months and 1 year', () => {
    const now = new Date('2026-12-08T00:00:00Z').getTime();
    expect(bucketRange('recent', now).from?.toISOString().slice(0, 7)).toBe('2026-09');
    expect(bucketRange('older', now).to?.getFullYear()).toBe(2025);
  });
});
