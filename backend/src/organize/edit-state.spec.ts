import { applyChanges, changesSchema, metadataDiff, wallTime, type EditableState } from './edit-state.js';
import { tagsToWrite } from './metadata-writer.js';

const base: EditableState = {
  tags: ['Beach', 'Summer'],
  people: ['Ana'],
  characters: [],
  description: null,
  rating: 0,
  takenAt: '2025-11-02T20:15:01.000Z',
  takenAtOffset: '-06:00',
  location: null,
  category: 'Travel',
  subcategory: 'Mexico',
  primaryTag: 'Beach',
};
const ctx = { personKeys: new Set(['ana', 'luis']) };

describe('applyChanges', () => {
  it('adds and removes tags without duplicates', () => {
    const { after, placementRequested } = applyChanges(base, { addTags: ['summer', 'Sunset'], removeTags: [] }, ctx);
    expect(after.tags).toEqual(['Beach', 'Summer', 'Sunset']);
    expect(placementRequested).toBe(false);
  });

  it('moves the file up when its primary tag is removed', () => {
    const { after, placementRequested } = applyChanges(base, { removeTags: ['beach'] }, ctx);
    expect(after.primaryTag).toBeNull();
    expect(after.tags).toEqual(['Summer']);
    expect(placementRequested).toBe(true);
  });

  it('never makes a person the primary tag', () => {
    const { after, warnings } = applyChanges(base, { primaryTag: 'Luis' }, ctx);
    expect(after.primaryTag).toBeNull();
    expect(warnings[0]).toMatch(/person/);
  });

  it('sets a primary tag and adds it to the tags', () => {
    const { after } = applyChanges(base, { primaryTag: 'Sunset' }, ctx);
    expect(after.primaryTag).toBe('Sunset');
    expect(after.tags[0]).toBe('Sunset');
  });

  it('drops the primary tag without a subcategory (three-level rule)', () => {
    const { after, warnings } = applyChanges(base, { placement: { category: 'Pets', subcategory: null } }, ctx);
    expect(after.category).toBe('Pets');
    expect(after.primaryTag).toBeNull();
    expect(after.tags).toContain('Beach');
    expect(warnings).toEqual([]);
  });

  it('leaves the collection when moved to another subcategory, keeping the tag', () => {
    const { after, placementRequested } = applyChanges(base, { placement: { category: 'Travel', subcategory: 'Peru' } }, ctx);
    expect(after.subcategory).toBe('Peru');
    expect(after.primaryTag).toBeNull();
    expect(after.tags).toEqual(['Beach', 'Summer']);
    expect(placementRequested).toBe(true);
  });

  it('keeps the collection when the subcategory does not change', () => {
    const { after } = applyChanges(base, { placement: { category: 'travel', subcategory: 'MEXICO' } }, ctx);
    expect(after.primaryTag).toBe('Beach');
  });

  it('moves into a collection of the new subcategory, adding its tag', () => {
    const { after } = applyChanges(base, { placement: { category: 'Travel', subcategory: 'Peru' }, primaryTag: 'Cusco' }, ctx);
    expect(after.subcategory).toBe('Peru');
    expect(after.primaryTag).toBe('Cusco');
    expect(after.tags).toEqual(['Cusco', 'Beach', 'Summer']);
  });

  it('adding a tag alone never moves the file into a collection', () => {
    const loose = { ...base, primaryTag: null };
    const { after, placementRequested } = applyChanges(loose, { addTags: ['Cusco'] }, ctx);
    expect(after.primaryTag).toBeNull();
    expect(placementRequested).toBe(false);
  });

  it('renames a tag and its folder', () => {
    const { after, placementRequested } = applyChanges(base, { renameTag: { from: 'beach', to: 'Playa' } }, ctx);
    expect(after.tags).toEqual(['Playa', 'Summer']);
    expect(after.primaryTag).toBe('Playa');
    expect(placementRequested).toBe(true);
  });

  it('turns a topic into a person and moves the file out of its folder', () => {
    const { after, placementRequested } = applyChanges(base, { tagToPerson: 'Beach' }, ctx);
    expect(after.people).toEqual(['Ana', 'Beach']);
    expect(after.tags).toEqual(['Summer']);
    expect(after.primaryTag).toBeNull();
    expect(placementRequested).toBe(true);
  });

  it('sets favorite through the rating', () => {
    expect(applyChanges(base, { favorite: true }, ctx).after.rating).toBe(5);
    expect(applyChanges({ ...base, rating: 4 }, { favorite: false }, ctx).after.rating).toBe(0);
    expect(applyChanges({ ...base, rating: 2 }, { favorite: false }, ctx).after.rating).toBe(2);
  });

  it('sets and shifts the capture time', () => {
    const set = applyChanges(base, { takenAt: { local: '2024-01-05T10:30', offset: '+01:00' } }, ctx).after;
    expect(set.takenAt).toBe('2024-01-05T09:30:00.000Z');
    expect(set.takenAtOffset).toBe('+01:00');
    const shifted = applyChanges(base, { shiftMinutes: 60 }, ctx).after;
    expect(shifted.takenAt).toBe('2025-11-02T21:15:01.000Z');
    expect(shifted.takenAtOffset).toBe('-06:00');
  });
});

describe('changesSchema', () => {
  it('rejects empty and conflicting requests', () => {
    expect(changesSchema.safeParse({}).success).toBe(false);
    expect(changesSchema.safeParse({ shiftMinutes: 5, takenAt: { local: '2024-01-01T00:00', offset: '+00:00' } }).success).toBe(false);
    expect(changesSchema.safeParse({ addTags: ['a;b'] }).success).toBe(false);
    expect(changesSchema.safeParse({ primaryTag: 'bad/name' }).success).toBe(false);
    expect(changesSchema.safeParse({ addTags: ['ok'] }).success).toBe(true);
  });
});

describe('metadataDiff', () => {
  it('ignores tag order and reports tags with people', () => {
    expect(metadataDiff(base, { ...base, tags: ['Summer', 'Beach'] })).toBeNull();
    const diff = metadataDiff(base, { ...base, people: [] });
    expect(diff?.after).toEqual({ tags: base.tags, people: [], characters: [] });
    expect(diff?.before).toEqual({ tags: base.tags, people: ['Ana'], characters: [] });
  });
});

describe('characters', () => {
  const anime: EditableState = { ...base, category: 'Drawings', subcategory: 'Evangelion', primaryTag: null, tags: ['Manga'], people: [] };
  const charCtx = { ...ctx, characterKeys: new Set(['asuka langley', 'rei ayanami']) };

  it('adds and removes characters, never also as tags', () => {
    const { after } = applyChanges({ ...anime, tags: ['Manga', 'Rei Ayanami'] }, { addCharacters: ['Rei Ayanami', 'Asuka Langley'] }, charCtx);
    expect(after.characters).toEqual(['Rei Ayanami', 'Asuka Langley']);
    expect(after.tags).toEqual(['Manga']);
    const removed = applyChanges(after, { removeCharacters: ['rei ayanami'] }, charCtx).after;
    expect(removed.characters).toEqual(['Asuka Langley']);
  });

  it('lets a character be the primary tag (folder)', () => {
    const { after, placementRequested, warnings } = applyChanges(anime, { primaryTag: 'Asuka Langley' }, charCtx);
    expect(warnings).toEqual([]);
    expect(placementRequested).toBe(true);
    expect(after.primaryTag).toBe('Asuka Langley');
    expect(after.characters).toEqual(['Asuka Langley']);
    expect(after.tags).toEqual(['Manga']);
  });

  it('moves the file up when its folder character is removed', () => {
    const inFolder = { ...anime, primaryTag: 'Asuka Langley', characters: ['Asuka Langley'] };
    const { after, placementRequested } = applyChanges(inFolder, { removeCharacters: ['Asuka Langley'] }, charCtx);
    expect(after.primaryTag).toBeNull();
    expect(placementRequested).toBe(true);
  });

  it('converts between topic, character and person', () => {
    const asTopic = { ...anime, tags: ['Manga', 'Misato'] };
    const toChar = applyChanges(asTopic, { tagToCharacter: 'Misato' }, charCtx).after;
    expect(toChar).toMatchObject({ tags: ['Manga'], characters: ['Misato'] });
    const toPerson = applyChanges(toChar, { characterToTag: 'Misato', tagToPerson: 'Misato' }, charCtx).after;
    expect(toPerson).toMatchObject({ tags: ['Manga'], characters: [], people: ['Misato'] });
  });

  it('diffs characters together with tags and people', () => {
    const diff = metadataDiff(anime, { ...anime, characters: ['Rei Ayanami'] });
    expect(diff?.after).toMatchObject({ tags: ['Manga'], people: [], characters: ['Rei Ayanami'] });
  });
});

describe('tagsToWrite', () => {
  it('writes characters to dc:subject and the hierarchy, keeping entries of other apps', () => {
    const out = tagsToWrite(
      { tags: ['Manga'], people: [], characters: ['Rei Ayanami'] },
      { path: 'a.png', type: 'image', hierarchy: ['Places|Japan', 'Characters|Asuka Langley'] },
    );
    expect(out['XMP-dc:Subject']).toEqual(['Manga', 'Rei Ayanami']);
    expect(out['XMP-lr:HierarchicalSubject']).toEqual(['Places|Japan', 'Characters|Rei Ayanami']);
  });

  it('leaves the hierarchy alone for operations without characters', () => {
    const out = tagsToWrite({ tags: ['Beach'], people: [] }, { path: 'a.jpg', type: 'image' });
    expect(out).not.toHaveProperty('XMP-lr:HierarchicalSubject');
  });

  it('writes subjects, people and Windows keywords for JPEG', () => {
    const out = tagsToWrite({ tags: ['Beach'], people: ['Ana'] }, { path: 'a.jpg', type: 'image' });
    expect(out['XMP-dc:Subject']).toEqual(['Beach', 'Ana']);
    expect(out['XMP-iptcExt:PersonInImage']).toEqual(['Ana']);
    expect(out['IPTC:Keywords']).toEqual(['Beach']);
    expect(out.XPKeywords).toBe('Beach');
  });

  it('writes local time and offset for photos, UTC for videos', () => {
    const fields = { takenAt: '2025-11-02T20:15:01.000Z', takenAtOffset: '-06:00' };
    const photo = tagsToWrite(fields, { path: 'a.heic', type: 'image' });
    expect(photo['EXIF:DateTimeOriginal']).toBe('2025:11:02 14:15:01');
    expect(photo['EXIF:OffsetTimeOriginal']).toBe('-06:00');
    const video = tagsToWrite(fields, { path: 'a.mp4', type: 'video' });
    expect(video['QuickTime:CreateDate']).toBe('2025:11:02 20:15:01');
    expect(video['Keys:CreationDate']).toBe('2025:11:02 14:15:01-06:00');
  });

  it('removes GPS and rating when cleared', () => {
    const out = tagsToWrite({ location: null, rating: 0 }, { path: 'a.jpg', type: 'image' });
    expect(out.GPSLatitude).toBeNull();
    expect(out['XMP-xmp:Rating']).toBeNull();
  });

  it('formats wall time at an offset', () => {
    expect(wallTime('2025-01-01T00:30:00.000Z', '-06:00')).toBe('2024-12-31T18:30:00');
  });
});
