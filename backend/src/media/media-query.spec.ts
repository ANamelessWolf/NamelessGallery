import { buildMediaFilter, mediaQuerySchema, NO_SUBCATEGORY, splitNames, unknownFilter, untaggedFilter } from './media-query.js';
import { parseRange } from './file-streaming.js';

const parse = (q: Record<string, string>) => mediaQuerySchema.parse(q);

describe('buildMediaFilter', () => {
  it('finds the unsorted folder by its name, as an album', () => {
    const unsorted = { libraryRoot: 'Main', unsortedFolder: '_Por clasificar' };
    expect(buildMediaFilter(parse({ category: '_Por clasificar' }), unsorted)).toEqual({
      $and: [{ missing: false }, { root: 'Main', category: null, path: /^_Por clasificar\//i }],
    });
    expect(buildMediaFilter(parse({ category: 'Travels' }), unsorted)).toEqual({ $and: [{ missing: false }, { category: 'Travels' }] });
  });

  it('always excludes missing files', () => {
    expect(buildMediaFilter(parse({}))).toEqual({ missing: false });
  });

  it('untagged adds the "no names" condition', () => {
    expect(buildMediaFilter(parse({ category: 'Cosplay', untagged: 'true' }))).toEqual({
      $and: [{ missing: false }, { category: 'Cosplay' }, untaggedFilter()],
    });
    expect(buildMediaFilter(parse({ untagged: 'false' }))).toEqual({ missing: false });
  });

  it('unknown keeps files without people or characters', () => {
    expect(buildMediaFilter(parse({ sub: 'Ranma', unknown: 'true' }))).toEqual({
      $and: [{ missing: false }, { subcategory: 'Ranma' }, { 'people.0': { $exists: false }, 'characters.0': { $exists: false } }],
    });
    expect(unknownFilter()).toEqual({ 'people.0': { $exists: false }, 'characters.0': { $exists: false } });
  });

  it('combines category, subcategory, tags and people', () => {
    const filter = buildMediaFilter(parse({ category: 'Viajes', sub: NO_SUBCATEGORY, tags: 'comida,mercado', person: 'Ana' })) as {
      $and: Record<string, unknown>[];
    };
    expect(filter.$and).toContainEqual({ category: 'Viajes' });
    expect(filter.$and).toContainEqual({ subcategory: null });
    const tags = filter.$and.find((f) => 'tags' in f) as { tags: { $all: RegExp[] } };
    expect(tags.tags.$all.map((r) => r.source)).toEqual(['^comida$', '^mercado$']);
  });

  it('tagMatch=any matches files with any of the tags', () => {
    const filter = buildMediaFilter(parse({ tags: 'Natalie Cartman,Nelliel', tagMatch: 'any' })) as {
      $and: Record<string, unknown>[];
    };
    const tags = filter.$and.find((f) => 'tags' in f) as { tags: { $in: RegExp[] } };
    expect(tags.tags.$in.map((r) => r.source)).toEqual(['^Natalie Cartman$', '^Nelliel$']);
  });

  it('makes a plain "to" date inclusive of the whole day', () => {
    const filter = buildMediaFilter(parse({ from: '2025-01-01', to: '2025-01-31' })) as { $and: Array<{ takenAt?: Record<string, Date> }> };
    const range = filter.$and.find((f) => f.takenAt)!.takenAt!;
    expect(range.$gte.toISOString()).toBe('2025-01-01T00:00:00.000Z');
    expect(range.$lt.toISOString()).toBe('2025-02-01T00:00:00.000Z');
  });

  it('escapes free text', () => {
    const filter = buildMediaFilter(parse({ q: 'a.b(' })) as { $and: Array<{ $or?: Array<{ name?: RegExp }> }> };
    expect(filter.$and[1].$or![0].name!.test('xa.b(y')).toBe(true);
    expect(filter.$and[1].$or![0].name!.test('aXb(')).toBe(false);
  });

  it('splits a bbox that crosses the antimeridian', () => {
    const filter = buildMediaFilter(parse({ bbox: '170,-10,-170,10' })) as { $and: Array<Record<string, unknown>> };
    expect(filter.$and[1].$or).toHaveLength(2);
  });

  it('rejects an invalid bbox', () => {
    expect(() => parse({ bbox: '1,2,3' })).toThrow();
  });
});

describe('splitNames', () => {
  it('splits on commas, or on ";" when a name has a comma', () => {
    expect(splitNames('Ana, Luis')).toEqual(['Ana', 'Luis']);
    expect(splitNames('Miguel Angel Alanis Montes, Sama;')).toEqual(['Miguel Angel Alanis Montes, Sama']);
    expect(splitNames('Ana;Montes, Sama')).toEqual(['Ana', 'Montes, Sama']);
    expect(splitNames(undefined)).toEqual([]);
  });

  it('parses the person filter with the same rule', () => {
    const q = mediaQuerySchema.parse({ person: 'Miguel Angel Alanis Montes, Sama;' });
    expect(q.person).toEqual(['Miguel Angel Alanis Montes, Sama']);
  });
});

describe('parseRange', () => {
  it('parses ranges', () => {
    expect(parseRange(undefined, 100)).toBeNull();
    expect(parseRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=0-1000', 100)).toEqual({ start: 0, end: 99 });
  });
  it('rejects unsatisfiable ranges', () => {
    expect(parseRange('bytes=100-', 100)).toBe('invalid');
    expect(parseRange('bytes=5-1', 100)).toBe('invalid');
    expect(parseRange('items=0-1', 100)).toBe('invalid');
  });
});
