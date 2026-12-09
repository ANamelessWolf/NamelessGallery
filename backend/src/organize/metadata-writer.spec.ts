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
    expect(exifFallbackProblem(dated, {}, true)).toMatch(/date/);

    const tags = tagsToWrite({ tags: ['Concerts'], people: [], characters: [] }, jpeg);
    expect(exifFallbackProblem(tags, { XPKeywords: 'Devotchka 2026' }, false)).toMatch(/XPKeywords/);
  });
});
