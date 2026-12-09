import { isTagUsed, tagUsageFilter } from './tag-usage.js';

describe('tag usage', () => {
  it('matches the field of the kind, case-insensitively, on present files', () => {
    expect(tagUsageFilter('character', 'mikasa')).toEqual({
      missing: false,
      $expr: { $in: ['mikasa', { $map: { input: { $ifNull: ['$characters', []] }, in: { $toLower: '$$this' } } }] },
    });
    expect(JSON.stringify(tagUsageFilter('topic', 'x'))).toContain('"$tags"');
    expect(JSON.stringify(tagUsageFilter('person', 'x'))).toContain('"$people"');
  });

  it('reports whether a file carries the tag', async () => {
    const media = (found: boolean) => ({ exists: async () => (found ? { _id: 1 } : null) }) as never;
    expect(await isTagUsed(media(true), 'topic', 'mikasa')).toBe(true);
    expect(await isTagUsed(media(false), 'topic', 'mikasa')).toBe(false);
  });
});
