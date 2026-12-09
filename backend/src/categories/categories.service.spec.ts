import { describe, expect, it, vi } from 'vitest';
import type { Model } from 'mongoose';
import type { Media } from '../database/schemas/media.schema.js';
import type { LibraryService } from '../library/library.service.js';
import type { SettingsService } from '../settings/settings.service.js';
import { CategoriesService } from './categories.service.js';

// The schema's decorators need emitted metadata, which Vitest does not produce.
vi.mock('../database/schemas/media.schema.js', () => ({ Media: class {} }));
vi.mock('../library/library.service.js', () => ({ LibraryService: class {} }));
vi.mock('../database/schemas/setting.schema.js', () => ({ Setting: class {} }));

function service() {
  const aggregate = vi.fn(async (pipeline: Array<Record<string, unknown>>) => {
    const unwind = pipeline.find((s) => '$unwind' in s)?.$unwind;
    return [{ _id: `${String(unwind)}-name`, count: 2 }];
  });
  const media = { aggregate } as unknown as Model<Media>;
  const library = { libraryRoot: '/library' } as LibraryService;
  const settings = { hiddenMediaFilter: async () => ({}) } as unknown as SettingsService;
  return { svc: new CategoriesService(media, library, settings), aggregate };
}

describe('CategoriesService.filters', () => {
  it('counts the names used in one highlight', async () => {
    const { svc, aggregate } = service();
    const names = await svc.filters('Cosplay', 'Ranma');
    expect(names).toEqual({
      tags: [{ name: '$tags-name', count: 2 }],
      people: [{ name: '$people-name', count: 2 }],
      characters: [{ name: '$characters-name', count: 2 }],
    });
    for (const [pipeline] of aggregate.mock.calls) {
      expect(pipeline[0]).toEqual({
        $match: { missing: false, root: '/library', category: 'Cosplay', subcategory: 'Ranma' },
      });
    }
  });

  it('"__none__" means files directly in the category', async () => {
    const { svc, aggregate } = service();
    await svc.filters('Cosplay', '__none__');
    expect(aggregate.mock.calls[0][0][0]).toMatchObject({ $match: { category: 'Cosplay', subcategory: null } });
  });
});
