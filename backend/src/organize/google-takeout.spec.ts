import { describe, expect, it } from 'vitest';
import { googleChanges, mergeInfo, parseSidecar, personResolver, SidecarIndex, takeoutPath, zonedTime, type GoogleInfo } from './google-takeout.js';

const info = (over: Partial<GoogleInfo> = {}): GoogleInfo => ({ takenAt: null, location: null, description: null, people: [], favorite: false, ...over });

describe('Google Takeout', () => {
  it('reads the fields of a photo and ignores album files', () => {
    expect(
      parseSidecar({
        photoTakenTime: { timestamp: '1331420635' },
        geoData: { latitude: 0, longitude: 0 },
        geoDataExif: { latitude: 19.37, longitude: -99.14 },
        description: ' Hola ',
        people: [{ name: 'Ana' }, {}],
        favorited: true,
      }),
    ).toEqual({ takenAt: '2012-03-10T23:03:55.000Z', location: { lat: 19.37, lng: -99.14 }, description: 'Hola', people: ['Ana'], favorite: true });
    expect(parseSidecar({ title: 'Las Vegas' })).toBeNull();
    expect(parseSidecar({ photoTakenTime: { timestamp: '0' }, geoData: { latitude: 0, longitude: 0 } })).toEqual(info());
  });

  it('gives the path shared by the parts of an export', () => {
    expect(takeoutPath('takeout-1-002/Takeout/Google Photos/Las Vegas/a.jpg')).toBe('Las Vegas/a.jpg');
    expect(takeoutPath('Camera/a.jpg')).toBeNull();
  });

  it('matches numbered, edited, cut and older names', () => {
    const index = new SidecarIndex();
    const named = (description: string) => info({ description });
    index.add('A/a.jpg.supplemental-metadata.json', named('a'));
    index.add('A/a.jpg.supplemental-metadata(2).json', named('a2'));
    index.add('A/b(1).jpg.supplemental-metadata.json', named('b literal'));
    index.add('A/old.jpg.json', named('old'));
    const long = 'sample-d87300f50be43b6200628aa3f514fba4.jpg';
    index.add(`A/${`${long}.supplemental-metadata`.slice(0, 46)}.json`, named('long'));
    const find = (p: string) => index.find(p)?.description;
    expect(find('A/a.jpg')).toBe('a');
    expect(find('A/a(2).jpg')).toBe('a2');
    expect(find('A/a-edited.jpg')).toBe('a');
    expect(find('A/a-edited(2).jpg')).toBe('a2');
    expect(find('A/b(1).jpg')).toBe('b literal');
    expect(find('A/old.jpg')).toBe('old');
    expect(find(`A/${long}`)).toBe('long');
    // Never the one of another copy or folder.
    expect(find('A/a(3).jpg')).toBeUndefined();
    expect(find('B/a.jpg')).toBeUndefined();
  });

  it('merges identical files the same way in any order', () => {
    const a = info({ takenAt: '2012-01-02T00:00:00.000Z', people: ['B'] });
    const b = info({ takenAt: '2012-01-01T00:00:00.000Z', people: ['A', 'B'], description: 'x' });
    expect(mergeInfo([a, b])).toEqual(mergeInfo([b, a]));
    expect(mergeInfo([a, b])).toEqual(info({ takenAt: '2012-01-01T00:00:00.000Z', people: ['A', 'B'], description: 'x' }));
  });

  it('resolves people to the names in the library', () => {
    const person = personResolver(
      ['Emmanuel García Ruiz', 'Ana López Uno', 'Ana López Dos', 'Miguel Montes', 'Miguel Montes, Sama'],
      ['Erik López', 'Cynthia Esther Becerril Torres'],
      new Map([['Jenny Rodríguez', 'Jennifer Rodríguez'], ['Nobody', null]]),
    );
    expect(person('Emmanuel García')).toBe('Emmanuel García Ruiz');
    expect(person('ERIK LOPEZ')).toBe('Erik López');
    expect(person('Cynthia Becerril')).toBe('Cynthia Esther Becerril Torres');
    expect(person('Ana López')).toBe('Ana López'); // two fit: not guessed
    expect(person('Miguel Montes, Sama')).toBe('Miguel Montes');
    expect(person('Jenny Rodríguez, Rodriguez')).toBe('Jennifer Rodríguez');
    expect(person('Nobody')).toBeNull();
    expect(person('Ben Gibbard')).toBe('Ben Gibbard');
  });

  it('converts to local time with the offset of that date', () => {
    expect(zonedTime('2012-03-10T23:03:55.000Z', 'America/Mexico_City')).toEqual({ local: '2012-03-10T17:03:55', offset: '-06:00' });
    expect(zonedTime('2012-04-19T03:43:18.000Z', 'America/Mexico_City')).toEqual({ local: '2012-04-18T22:43:18', offset: '-05:00' });
  });

  it('only adds what the file lacks', () => {
    const google = info({ takenAt: '2012-03-10T23:03:55.000Z', location: { lat: 1, lng: 2 }, description: 'G', people: ['Ana', 'Luis'], favorite: true });
    const own = { takenAtSource: 'exif', location: { type: 'Point', coordinates: [3, 4] }, description: 'Own', people: ['ana'], rating: 5 };
    expect(googleChanges(own as never, google, (n) => n, 'UTC')).toEqual({ addPeople: ['Luis'] });
    const empty = { takenAtSource: 'mtime', location: null, description: null, people: [], rating: 0 };
    expect(googleChanges(empty as never, google, (n) => n, 'UTC')).toEqual({
      takenAt: { local: '2012-03-10T23:03:55', offset: '+00:00' },
      location: { lat: 1, lng: 2 },
      description: 'G',
      addPeople: ['Ana', 'Luis'],
      favorite: true,
    });
    expect(googleChanges(own as never, info(), (n) => n, 'UTC')).toBeNull();
  });
});
