import { describe, expect, it } from 'vitest';
import { exifFallbackProblem, isDamagedExifError, tagsToWrite, withoutExifTags } from './metadata-writer.js';

const jpeg = { path: 'Concerts/a.jpg', type: 'image' as const };

describe('damaged EXIF fallback', () => {
  it('recognizes ExifTool errors reading the EXIF block', () => {
    expect(isDamagedExifError(new Error('Error reading OtherImageStart data in IFD0 - /media/a.jpg'))).toBe(true);
    expect(isDamagedExifError(new Error('Error reading ThumbnailImage data in IFD1 - /media/a.jpg'))).toBe(true);
    expect(isDamagedExifError(new Error('Not a valid PNG (looks more like a JPEG) - /media/a.png'))).toBe(false);
    expect(isDamagedExifError(new Error('Permission denied'))).toBe(false);
  });

  it('leaves out only the EXIF tags', () => {
    const tags = tagsToWrite({ tags: ['Concerts'], people: [], characters: [] }, jpeg);
    expect(Object.keys(withoutExifTags(tags)).sort()).toEqual([
      'IPTC:CodedCharacterSet',
      'IPTC:Keywords',
      'XMP-dc:Subject',
      'XMP-iptcExt:PersonInImage',
      'XMP-lr:HierarchicalSubject',
    ]);
  });

  it('allows it when nothing would be lost', () => {
    const tags = tagsToWrite({ tags: ['Concerts'], people: [], characters: [] }, jpeg);
    expect(exifFallbackProblem(tags, {}, false)).toBeNull();
    // The file already says the same in its Windows keywords.
    expect(exifFallbackProblem(tags, { XPKeywords: 'Concerts' }, false)).toBeNull();
  });

  it('refuses when the date changes or old Windows keywords would come back', () => {
    const dated = tagsToWrite({ takenAt: '2026-09-19T16:15:34.000Z', takenAtOffset: null }, jpeg);
    expect(exifFallbackProblem(dated, { DateTimeOriginal: '2026:01:01 00:00:00' }, true)).toMatch(/date/);

    const tags = tagsToWrite({ tags: ['Concerts'], people: [], characters: [] }, jpeg);
    expect(exifFallbackProblem(tags, { XPKeywords: 'Devotchka 2026' }, false)).toMatch(/XPKeywords/);
  });
});

describe('dates without EXIF', () => {
  const date = { takenAt: '2012-06-08T18:53:18.000Z', takenAtOffset: '-05:00' };

  it('writes the date of a GIF to XMP', () => {
    expect(tagsToWrite(date, { path: 'a.GIF', type: 'image' })).toEqual({ 'XMP-exif:DateTimeOriginal': '2012:06:08 13:53:18-05:00' });
  });

  it('writes it to XMP when a damaged EXIF block has none', () => {
    const tags = tagsToWrite(date, jpeg);
    expect(exifFallbackProblem(tags, {}, true)).toBeNull();
    expect(withoutExifTags(tags)).toEqual({ 'XMP-exif:DateTimeOriginal': '2012:06:08 13:53:18-05:00' });
  });
});

describe('damaged EXIF messages', () => {
  it('recognizes every way ExifTool reports a broken directory', () => {
    for (const message of [
      'Error reading OtherImageStart data in IFD0 - /media/Main/a.jpg',
      'Bad GPS offset for GPSVersionID - /media/Main/a.jpg',
      'Error reading value for ExifIFD entry 3, ID 0x927c',
      'Bad IFD or truncated file in GPS',
      'Truncated IFD1 directory',
      'Bad format (65535) for GPS entry 2',
    ]) {
      expect(isDamagedExifError(new Error(message)), message).toBe(true);
    }
  });

  it('is not fooled by other errors or by the file name', () => {
    expect(isDamagedExifError(new Error('JPEG EOI marker not found - /media/Main/a.jpg'))).toBe(false);
    expect(isDamagedExifError(new Error('Error opening file - /media/Main/in GPS/a.jpg'))).toBe(false);
    expect(isDamagedExifError(new Error('Error reading file - /media/Main/in GPS/a.jpg'))).toBe(false);
  });

  it('refuses a location change, which only EXIF can hold', () => {
    expect(exifFallbackProblem({ GPSLatitude: 1, GPSLongitude: 2 }, {}, false)).toMatch(/location/);
    expect(exifFallbackProblem({ 'XMP-dc:Subject': ['a'], XPKeywords: 'a' }, {}, false)).toBeNull();
  });
});
