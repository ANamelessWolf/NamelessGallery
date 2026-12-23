import { CategorySummary } from '../core/models';
import { arrangeAlbums } from './profiles';

const album = (name: string, count: number, latestAt: string | null, places: string[] = []): CategorySummary => ({
  name, count, photos: count, videos: 0, latestAt, earliestAt: latestAt, places, cover: null, subcategories: 0,
});

describe('arrangeAlbums', () => {
  const list = [album('Viajes', 5, '2025-01-01T00:00:00Z', ['Oaxaca']), album('anime', 9, '2026-01-01T00:00:00Z'), album('Memes', 1, null)];

  it('orders by last update, name or size', () => {
    expect(arrangeAlbums(list, '', 'updated').map((a) => a.name)).toEqual(['anime', 'Viajes', 'Memes']);
    expect(arrangeAlbums(list, '', 'name').map((a) => a.name)).toEqual(['anime', 'Memes', 'Viajes']);
    expect(arrangeAlbums(list, '', 'size').map((a) => a.name)).toEqual(['anime', 'Viajes', 'Memes']);
  });

  it('filters by album name or place, ignoring case', () => {
    expect(arrangeAlbums(list, 'oax', 'name').map((a) => a.name)).toEqual(['Viajes']);
    expect(arrangeAlbums(list, 'MEM', 'name').map((a) => a.name)).toEqual(['Memes']);
  });
});
