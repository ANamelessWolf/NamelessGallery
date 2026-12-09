import { describe, expect, it } from 'vitest';
import { isAnilistImage, toAnilistCharacter, TtlCache } from './anilist.js';

describe('AniList mapping', () => {
  it('maps a character with its most popular series', () => {
    const c = toAnilistCharacter({
      id: 1,
      name: { full: ' Asuka Langley Souryuu ', native: '惣流・アスカ・ラングレー', alternative: ['Asuka', null, ''] },
      image: { large: 'https://s4.anilist.co/file/a.jpg', medium: null },
      favourites: 900,
      media: {
        nodes: [
          { title: { english: 'Neon Genesis Evangelion', romaji: 'Shinseiki Evangelion' } },
          { title: { english: null, romaji: 'Evangelion Shin Gekijouban: Ha' } },
          { title: { english: 'Neon Genesis Evangelion', romaji: 'x' } },
        ],
      },
    });
    expect(c).toEqual({
      id: 1,
      name: 'Asuka Langley Souryuu',
      nativeName: '惣流・アスカ・ラングレー',
      alternative: ['Asuka'],
      imageUrl: 'https://s4.anilist.co/file/a.jpg',
      series: ['Neon Genesis Evangelion', 'Evangelion Shin Gekijouban: Ha'],
      favourites: 900,
    });
  });

  it('skips characters without a name and removes ";"', () => {
    expect(toAnilistCharacter({ id: 2, name: { full: '  ' } })).toBeNull();
    expect(toAnilistCharacter({ id: 3, name: { full: 'A;B' } })?.name).toBe('A,B');
  });

  it('only accepts pictures from AniList over https', () => {
    expect(isAnilistImage('https://s4.anilist.co/file/x.jpg')).toBe(true);
    expect(isAnilistImage('http://s4.anilist.co/file/x.jpg')).toBe(false);
    expect(isAnilistImage('https://anilist.co.evil.com/x.jpg')).toBe(false);
    expect(isAnilistImage('not a url')).toBe(false);
  });
});

describe('TtlCache', () => {
  it('expires entries and keeps at most `max`', () => {
    let now = 0;
    const cache = new TtlCache<number>(1000, 2, () => now);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe(2);
    now = 2000;
    expect(cache.get('c')).toBeUndefined();
  });
});
