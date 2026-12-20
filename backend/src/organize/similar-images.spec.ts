import { describe, expect, it } from 'vitest';
import { classify, COARSE, compare, findSimilar, FINE, missingData, versionNames, versionOf, type SimilarInput } from './similar-images.js';

type Picture = (x: number, y: number) => number;
/** A picture sampled at any size, with x and y from 0 to 1. */
const render = (p: Picture, side: number) =>
  Uint8Array.from({ length: side * side }, (_, i) => Math.max(0, Math.min(255, Math.round(p((i % side) / side, Math.floor(i / side) / side)))));

const scene: Picture = (x, y) => 120 + 60 * Math.sin(x * 9) + 50 * Math.cos(y * 7 + x * 3);
const recompressed: Picture = (x, y) => scene(x, y) + 2 * Math.sin(x * 900 + y * 700);
const enhanced: Picture = (x, y) => scene(x, y) * 1.15 - 25;
const moved: Picture = (x, y) => (x > 0.4 && x < 0.5 && y > 0.4 && y < 0.6 ? 20 : scene(x, y));

const pictures = new Map<string, Picture>();
function photo(name: string, picture: Picture, over: Partial<SimilarInput> = {}): SimilarInput {
  pictures.set(name, picture);
  return { id: name, name, hash: name, width: 2592, height: 1944, sizeBytes: 1_000_000, takenAt: 1_000_000, coarse: render(picture, COARSE), ...over };
}
const find = async (items: SimilarInput[]) =>
  (await findSimilar(items, async (i) => render(pictures.get(i.name)!, FINE))).map((g) => [g.best.name, ...g.others.map((o) => `${o.item.name}:${o.kind}`)]);

describe('similar photos', () => {
  it('finds a recompressed or smaller copy and keeps the best one', async () => {
    const google = photo('a_google.jpg', recompressed, { sizeBytes: 170_000 });
    const original = photo('a.jpg', scene, { sizeBytes: 1_800_000 });
    const small = photo('a_whatsapp.jpg', recompressed, { width: 1280, height: 959, sizeBytes: 2_000_000, takenAt: 9_000_000 });
    const expected = [['a.jpg', 'a_google.jpg:copy', 'a_whatsapp.jpg:copy']];
    expect(await find([google, small, original])).toEqual(expected);
    expect(await find([original, google, small])).toEqual(expected);
  });

  it('finds an enhanced version only when it was taken at the same moment', async () => {
    const a = photo('a.jpg', scene, { sizeBytes: 2_000_000 });
    expect(await find([a, photo('b.jpg', enhanced)])).toEqual([['a.jpg', 'b.jpg:edited']]);
    expect(await find([a, photo('b.jpg', enhanced, { takenAt: 1_005_000 })])).toEqual([]);
    expect(await find([{ ...a, takenAt: null }, photo('b.jpg', enhanced, { takenAt: null })])).toEqual([]);
  });

  it('leaves out bursts, other proportions and other pictures', async () => {
    const a = photo('a.jpg', scene);
    expect(await find([a, photo('b.jpg', moved)])).toEqual([]);
    expect(await find([a, photo('b.jpg', scene, { width: 1944 })])).toEqual([]);
    expect(await find([a, photo('b.jpg', (x, y) => 255 - scene(y, x))])).toEqual([]);
  });

  it('keeps the original of identical files, as the Copy badge does', async () => {
    const same = { hash: 'same' };
    expect(await find([photo('a.jpg', scene, { ...same, copy: true }), photo('organized_001.jpg', scene, same)])).toEqual([['organized_001.jpg', 'a.jpg:copy']]);
  });

  it('tells a small local change from compression', () => {
    expect(classify({ mean: 0.26, block: 5.2, fittedBlock: 5.2, correlation: 0.9997 }, false)).toBeNull();
    expect(classify({ mean: 1.66, block: 3.9, fittedBlock: 3.9, correlation: 0.9994 }, false)).toBe('copy');
  });

  it('handles flat pictures', () => {
    const black = new Uint8Array(FINE * FINE);
    expect(classify(compare(black, black, FINE), false)).toBe('copy');
    expect(classify(compare(black, black.map(() => 3), FINE), false)).toBeNull();
  });
});

describe('data only the other versions have', () => {
  const data = (over: object = {}) =>
    ({ people: [], characters: [], tags: ['Convoy'], description: null, location: null, rating: 0, takenAt: new Date('2018-12-01T08:24:58Z'), takenAtOffset: null, takenAtSource: 'exif', ...over }) as never;

  it('adds what the best one lacks', () => {
    const google = data({ people: ['Ana', 'Luis'], characters: ['Rei'], tags: ['convoy', 'Friends'], description: 'Hi', location: { type: 'Point', coordinates: [-99, 19] }, rating: 5 });
    expect(missingData(data({ people: ['ana'] }), [google, data({ people: ['luis'] })], 'UTC')).toEqual({
      addPeople: ['Luis'],
      addCharacters: ['Rei'],
      addTags: ['Friends'],
      description: 'Hi',
      location: { lat: 19, lng: -99 },
      favorite: true,
    });
  });

  it('never changes what the best one says', () => {
    const best = data({ description: 'Mine', location: { type: 'Point', coordinates: [1, 2] }, rating: 5 });
    expect(missingData(best, [data({ description: 'Other', location: { type: 'Point', coordinates: [3, 4] } })], 'UTC')).toBeNull();
  });

  it('takes the date only when the best one has none of its own', () => {
    expect(missingData(data({ takenAtSource: 'mtime' }), [data({ takenAtOffset: '-06:00' })], 'UTC')).toEqual({ takenAt: { local: '2018-12-01T02:24:58', offset: '-06:00' } });
    expect(missingData(data({ takenAtSource: 'mtime' }), [data({ takenAtSource: 'mtime' })], 'UTC')).toBeNull();
  });
});

describe('version names', () => {
  const names = async (best: string, others: string[], taken: string[] = []) =>
    Object.fromEntries(await versionNames({ best, others }, async (stem) => taken.includes(stem)));

  it('names the others after the best one, with their own extension', async () => {
    expect(await names('01122018_Convoy_001.jpg', ['01122018_Convoy_002.jpg', 'x.PNG'])).toEqual({
      '01122018_Convoy_002.jpg': '01122018_Convoy_001_v2.jpg',
      'x.PNG': '01122018_Convoy_001_v3.PNG',
    });
  });

  it('changes nothing the second time and never reuses a number', async () => {
    expect(await names('a.jpg', ['a_v2.jpg'])).toEqual({});
    expect(await names('a.jpg', ['a_v2.jpg', 'b.jpg'], ['a_v2'])).toEqual({ 'b.jpg': 'a_v3.jpg' });
    // A better one that appears later joins the existing versions.
    expect(await names('new.jpg', ['a.jpg', 'a_v2.jpg'], ['a_v2'])).toEqual({ 'new.jpg': 'a_v3.jpg' });
    // The first one was deleted: its version stays as it is.
    expect(await names('a_v2.jpg', ['b.jpg'], ['a_v2'])).toEqual({ 'b.jpg': 'a_v3.jpg' });
  });

  it('recognizes versions', () => {
    expect(versionOf('a_001_v2.jpg')).toBe('a_001');
    expect(versionOf('a_001.jpg')).toBeNull();
  });
});
