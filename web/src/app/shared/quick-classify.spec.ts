import { Media } from '../core/models';
import { FolderSuggestions, quickActions, quickChanges } from './quick-classify';

const media = (patch: Partial<Media> = {}): Media =>
  ({ id: '1', category: 'Camera', subcategory: null, primaryTag: null, tags: [], people: [], characters: [], favorite: false, ...patch }) as Media;

const s: FolderSuggestions = {
  subcategories: [{ name: 'Conciertos', count: 9 }],
  primaryTags: [{ name: 'Corona Capital 2023', count: 5 }],
  people: [{ name: 'Ana', count: 3 }],
  characters: [{ name: 'Asuka Langley', count: 4 }],
  tags: [{ name: 'Night', count: 2 }],
};

describe('quick classification', () => {
  it('offers subcategories at the root and primary tags, people and tags in a subcategory', () => {
    expect(quickActions(media(), s).map((a) => `${a.kind}:${a.name}`)).toEqual(['subcategory:Conciertos']);
    expect(quickActions(media({ subcategory: 'Conciertos' }), s).map((a) => `${a.kind}:${a.name}`)).toEqual([
      'primaryTag:Corona Capital 2023',
      'person:Ana',
      'character:Asuka Langley',
      'tag:Night',
    ]);
    expect(quickActions(media({ category: null }), s)).toEqual([]);
  });

  it('toggles', () => {
    expect(quickChanges(media(), { kind: 'favorite', name: '' })).toEqual({ favorite: true });
    expect(quickChanges(media(), { kind: 'subcategory', name: 'Conciertos' })).toEqual({
      placement: { category: 'Camera', subcategory: 'Conciertos' },
    });
    expect(quickChanges(media({ subcategory: 'C', primaryTag: 'x' }), { kind: 'primaryTag', name: 'X' })).toEqual({ primaryTag: null });
    expect(quickChanges(media({ people: ['ana'] }), { kind: 'person', name: 'Ana' })).toEqual({ removePeople: ['Ana'] });
    expect(quickChanges(media(), { kind: 'tag', name: 'Night' })).toEqual({ addTags: ['Night'] });
    expect(quickChanges(media(), { kind: 'character', name: 'Asuka Langley' })).toEqual({ addCharacters: ['Asuka Langley'] });
    expect(quickChanges(media({ characters: ['asuka langley'] }), { kind: 'character', name: 'Asuka Langley' })).toEqual({
      removeCharacters: ['Asuka Langley'],
    });
  });
});
