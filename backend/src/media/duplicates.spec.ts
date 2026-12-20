import { describe, expect, it } from 'vitest';
import { copyGroups, copyIds, isNormalizedName, looksLikeCopy, type CopyCandidate } from './duplicates.js';

const file = (id: string, hash: string, name: string, mtimeMs = 0, path = `a/${name}`): CopyCandidate => ({
  id,
  hash,
  name,
  path,
  mtimeMs,
});

describe('duplicates', () => {
  it('recognizes normalized names', () => {
    expect(isNormalizedName('24122023_Cosplay_Ranma_001.jpg')).toBe(true);
    expect(isNormalizedName('24122023_001.jpg')).toBe(true);
    expect(isNormalizedName('IMG_20231224_001.jpg')).toBe(false);
    expect(isNormalizedName('photo.jpg')).toBe(false);
  });

  it('files without a twin are not copies', () => {
    expect(copyIds([file('1', 'a', 'x.jpg'), file('2', 'b', 'y.jpg')])).toEqual(new Set());
  });

  it('keeps a normalized name as the original, even if newer', () => {
    const copies = copyIds([file('1', 'a', 'IMG_1.jpg', 1), file('2', 'a', '24122023_Cosplay_001.jpg', 9)]);
    expect(copies).toEqual(new Set(['1']));
  });

  it('a name like a Windows copy is not the original, even if older', () => {
    expect(looksLikeCopy('Brindando - Copy.JPG')).toBe(true);
    expect(looksLikeCopy('Brindando - copia (2).jpg')).toBe(true);
    expect(looksLikeCopy('Brindando (3).jpg')).toBe(true);
    expect(looksLikeCopy('Brindando 2023.jpg')).toBe(false);
    expect(copyIds([file('1', 'a', 'Brindando - Copy.JPG', 1), file('2', 'a', 'Brindando.JPG', 9)])).toEqual(
      new Set(['1']),
    );
  });

  it('otherwise keeps the oldest, then the first path', () => {
    expect(copyIds([file('1', 'a', 'b.jpg', 5), file('2', 'a', 'a.jpg', 3), file('3', 'a', 'c.jpg', 4)])).toEqual(
      new Set(['1', '3']),
    );
    expect(copyIds([file('1', 'a', 'b.jpg', 3, 'z/b.jpg'), file('2', 'a', 'a.jpg', 3, 'y/a.jpg')])).toEqual(
      new Set(['1']),
    );
  });
});

describe('originals', () => {
  it('gives the original of each group, and nothing for a file without copies', () => {
    expect(copyGroups([file('1', 'a', 'x - Copy.jpg', 1), file('2', 'a', 'x.jpg', 2), file('3', 'b', 'y.jpg')])).toEqual({
      copies: new Set(['1']),
      originals: new Set(['2']),
    });
  });
});
