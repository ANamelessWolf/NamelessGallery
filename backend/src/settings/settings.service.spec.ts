import { describe, expect, it, vi } from 'vitest';
import { hiddenTags, hiddenTagsFilter } from './settings.service.js';

// The schema's decorators need emitted metadata, which Vitest does not produce.
vi.mock('../database/schemas/setting.schema.js', () => ({ Setting: class {} }));

/** What Mongo's `$nin` with regexes does for an array field. */
function visible(tags: string[], filter: ReturnType<typeof hiddenTagsFilter>): boolean {
  const nin = (filter as { tags?: { $nin: RegExp[] } }).tags?.$nin ?? [];
  return !tags.some((t) => nin.some((re) => re.test(t)));
}

describe('hidden tags', () => {
  it('hides both tags by default and none with both switches on', () => {
    expect(hiddenTags({ showNsfw: false, showPrivate: false })).toEqual(['NSFW', 'Private']);
    expect(hiddenTags({ showNsfw: true, showPrivate: true })).toEqual([]);
    expect(hiddenTagsFilter([])).toEqual({});
  });

  it('a file is shown only when every hiding tag it has is switched on', () => {
    const onlyNsfw = hiddenTagsFilter(hiddenTags({ showNsfw: true, showPrivate: false }));
    expect(visible(['Cosplay'], onlyNsfw)).toBe(true);
    expect(visible(['nsfw'], onlyNsfw)).toBe(true);
    expect(visible(['Private'], onlyNsfw)).toBe(false);
    expect(visible(['NSFW', 'private'], onlyNsfw)).toBe(false);

    const both = hiddenTagsFilter(hiddenTags({ showNsfw: true, showPrivate: true }));
    expect(visible(['NSFW', 'Private'], both)).toBe(true);
  });

  it('matches whole tags only', () => {
    const none = hiddenTagsFilter(hiddenTags({ showNsfw: false, showPrivate: false }));
    expect(visible(['NSFW art', 'Privateer'], none)).toBe(true);
  });
});
