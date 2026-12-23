import { countKinds } from './media-stats.js';

describe('countKinds', () => {
  it('adds photos, videos and their favorites', () => {
    expect(
      countKinds([
        { _id: { type: 'image', favorite: false }, n: 10 },
        { _id: { type: 'image', favorite: true }, n: 2 },
        { _id: { type: 'image', favorite: null }, n: 1 },
        { _id: { type: 'video', favorite: true }, n: 3 },
        { _id: { type: 'video', favorite: false }, n: 4 },
      ]),
    ).toEqual({ images: 13, videos: 7, favoriteImages: 2, favoriteVideos: 3 });
  });

  it('is all zero without files', () => {
    expect(countKinds([])).toEqual({ images: 0, videos: 0, favoriteImages: 0, favoriteVideos: 0 });
  });
});
