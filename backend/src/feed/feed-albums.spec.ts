import { feedAlbumsFilter } from './feed-albums.js';

const unsorted = { libraryRoot: 'library', unsortedFolder: '_Por clasificar' };

describe('feedAlbumsFilter', () => {
  it('keeps every album when none is hidden', () => {
    expect(feedAlbumsFilter([], unsorted)).toEqual({});
  });

  it('leaves out hidden categories and the unsorted folder', () => {
    expect(feedAlbumsFilter(['Memes', '_por clasificar'], unsorted)).toEqual({
      $nor: [{ category: 'Memes' }, { root: 'library', category: null, path: /^_Por clasificar\//i }],
    });
  });
});
