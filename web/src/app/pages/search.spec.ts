import { MediaStats } from '../core/models';
import { countFor } from './search';

describe('countFor', () => {
  const s: MediaStats = { images: 10, videos: 4, favoriteImages: 3, favoriteVideos: 1, albums: 2, people: 5, places: 6 };

  it('counts the results of each kind chip', () => {
    expect(countFor(s, undefined, false)).toBe(14);
    expect(countFor(s, 'image', false)).toBe(10);
    expect(countFor(s, 'video', false)).toBe(4);
    expect(countFor(s, undefined, true)).toBe(4);
  });

  it('counts favorites of one kind when both filters are in the URL', () => {
    expect(countFor(s, 'image', true)).toBe(3);
    expect(countFor(s, 'video', true)).toBe(1);
  });
});
