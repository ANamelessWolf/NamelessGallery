import { dateFromFileName, isFavorite, normalizeMetadata, parseDuration } from './metadata.mapping.js';

const ctxImage = { type: 'image' as const, fileName: 'x.jpg', mtime: new Date('2020-01-01T00:00:00Z') };
const exifDate = (iso: string, offsetMinutes?: number) => ({
  toDate: () => new Date(iso),
  tzoffsetMinutes: offsetMinutes,
  hasZone: offsetMinutes != null,
});

describe('normalizeMetadata', () => {
  it('removes people from tags and merges keyword fields', () => {
    const m = normalizeMetadata(
      { Subject: ['comida', 'Ana', 'mercado'], Keywords: 'comida', XPKeywords: 'mercado;noche', PersonInImage: ['Ana'] },
      ctxImage,
    );
    expect(m.tags).toEqual(['comida', 'mercado', 'noche']);
    expect(m.people).toEqual(['Ana']);
  });

  it('reads characters from the Characters hierarchy and removes them from tags', () => {
    const m = normalizeMetadata(
      {
        Subject: ['Evangelion', 'Characters', 'Asuka Langley', 'Japan'],
        HierarchicalSubject: ['Characters|Asuka Langley', 'Places|Japan'],
      },
      ctxImage,
    );
    expect(m.characters).toEqual(['Asuka Langley']);
    expect(m.tags).toEqual(['Evangelion', 'Japan']);
  });

  it('reads the EXIF date with its offset', () => {
    const m = normalizeMetadata({ DateTimeOriginal: exifDate('2025-11-02T20:15:01Z', -360) }, ctxImage);
    expect(m.takenAt?.toISOString()).toBe('2025-11-02T20:15:01.000Z');
    expect(m.takenAtOffset).toBe('-06:00');
    expect(m.takenAtSource).toBe('exif');
  });

  it('falls back to the file name, then mtime', () => {
    const byName = normalizeMetadata({}, { ...ctxImage, fileName: '20251102_141501.jpg' });
    expect(byName.takenAtSource).toBe('filename');
    expect(byName.takenAt?.getFullYear()).toBe(2025);
    const byMtime = normalizeMetadata({}, ctxImage);
    expect(byMtime.takenAtSource).toBe('mtime');
  });

  it('ignores 1904 QuickTime dates on videos', () => {
    const m = normalizeMetadata(
      { CreateDate: exifDate('1904-01-01T00:00:00Z', 0), Duration: 12.5, CompressorID: 'hvc1' },
      { type: 'video', fileName: 'v.mp4', mtime: new Date('2021-05-05T00:00:00Z') },
    );
    expect(m.takenAtSource).toBe('mtime');
    expect(m.durationSec).toBe(12.5);
    expect(m.videoCodec).toBe('hvc1');
  });

  it('reads GPS and place names, ignoring 0,0', () => {
    const m = normalizeMetadata(
      { GPSLatitude: 17.0732, GPSLongitude: -96.7266, GeolocationCity: 'Oaxaca', GeolocationCountry: 'Mexico' },
      ctxImage,
    );
    expect(m.location).toEqual({ lat: 17.0732, lon: -96.7266 });
    expect(m.placeName).toBe('Oaxaca, Mexico');
    expect(
      normalizeMetadata({ GPSLatitude: 19.4, GPSLongitude: -99.1, GeolocationCity: 'Mexico City', GeolocationRegion: 'Mexico City', GeolocationCountry: 'Mexico' }, ctxImage).placeName,
    ).toBe('Mexico City, Mexico');
    expect(normalizeMetadata({ GPSLatitude: 0, GPSLongitude: 0 }, ctxImage).location).toBeNull();
  });

  it('swaps dimensions for rotated images', () => {
    const m = normalizeMetadata({ ImageWidth: 4000, ImageHeight: 3000, Orientation: 6 }, ctxImage);
    expect([m.width, m.height]).toEqual([3000, 4000]);
  });

  it('detects Samsung / Google motion photos', () => {
    expect(normalizeMetadata({ MotionPhoto: 1 }, ctxImage).motionPhoto).toBe(true);
    expect(normalizeMetadata({ EmbeddedVideoType: 'MotionPhoto_Data' }, ctxImage).motionPhoto).toBe(true);
    expect(normalizeMetadata({}, ctxImage).motionPhoto).toBe(false);
  });

  it('clamps rating and derives favorite', () => {
    expect(normalizeMetadata({ Rating: 5 }, ctxImage).rating).toBe(5);
    expect(normalizeMetadata({ Rating: 9 }, ctxImage).rating).toBe(5);
    expect(isFavorite(5)).toBe(true);
    expect(isFavorite(3)).toBe(false);
  });
});

describe('helpers', () => {
  it('parses durations', () => {
    expect(parseDuration('0:01:02')).toBe(62);
    expect(parseDuration('12.5 s')).toBe(12.5);
    expect(parseDuration(undefined)).toBeNull();
  });
  it('parses dates from file names', () => {
    expect(dateFromFileName('IMG-20240102-030405.jpg')?.getMonth()).toBe(0);
    expect(dateFromFileName('photo.jpg')).toBeNull();
    expect(dateFromFileName('20241399_000000.jpg')).toBeNull();
  });
});
