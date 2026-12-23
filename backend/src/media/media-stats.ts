/** What the counters of the search page show (GET /api/media/stats). */
export interface MediaStats {
  /** Files that match the filters, by kind; `type` and `favorite` are left out so every chip has its count. */
  images: number;
  videos: number;
  favoriteImages: number;
  favoriteVideos: number;
  /** Whole library (visible files): albums, people and places. */
  albums: number;
  people: number;
  places: number;
}

export type KindRow = { _id: { type: string; favorite: boolean | null }; n: number };

/** Adds up the rows of the by-kind aggregation. Pure, so it is unit-tested. */
export function countKinds(rows: KindRow[]): Pick<MediaStats, 'images' | 'videos' | 'favoriteImages' | 'favoriteVideos'> {
  const out = { images: 0, videos: 0, favoriteImages: 0, favoriteVideos: 0 };
  for (const r of rows) {
    const video = r._id.type === 'video';
    if (video) out.videos += r.n;
    else out.images += r.n;
    if (r._id.favorite) {
      if (video) out.favoriteVideos += r.n;
      else out.favoriteImages += r.n;
    }
  }
  return out;
}
