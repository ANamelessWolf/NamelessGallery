import { freeNormalizedPath, hasNormalizedName, nameToken, normalizedBase, normalizedName } from './file-naming.js';

const base = {
  takenAt: '2023-11-14T18:30:00.000Z',
  takenAtOffset: '-06:00',
  subcategory: 'Full Metal Alchemist',
  people: [] as string[],
  characters: ['Edward Elric'],
};

describe('file naming', () => {
  it('keeps only letters and digits, without accents', () => {
    expect(nameToken('Full Metal Alchemist')).toBe('FullMetalAlchemist');
    expect(nameToken('Cumpleaños de José!')).toBe('CumpleanosdeJose');
    expect(nameToken('Oaxaca 2025')).toBe('Oaxaca2025');
    expect(nameToken('アスカ')).toBe('');
    expect(nameToken(null)).toBe('');
  });

  it('builds ddmmyyyy_Sub_Name from the local capture date', () => {
    expect(normalizedBase(base)).toBe('14112023_FullMetalAlchemist_EdwardElric');
    // 2023-11-15 01:00 UTC is still the 14th at -06:00.
    expect(normalizedBase({ ...base, takenAt: '2023-11-15T01:00:00.000Z' })).toBe('14112023_FullMetalAlchemist_EdwardElric');
  });

  it('prefers the first person, else the first character, and leaves out empty parts', () => {
    expect(normalizedBase({ ...base, people: ['Ana López', 'Luis'] })).toBe('14112023_FullMetalAlchemist_AnaLopez');
    expect(normalizedBase({ ...base, characters: [] })).toBe('14112023_FullMetalAlchemist');
    expect(normalizedBase({ ...base, subcategory: null })).toBe('14112023_EdwardElric');
  });

  it('pads the index and keeps the extension', () => {
    expect(normalizedName('14112023_Anime', 1, '.jpg')).toBe('14112023_Anime_001.jpg');
    expect(normalizedName('14112023_Anime', 12, '.HEIC')).toBe('14112023_Anime_012.HEIC');
  });

  it('recognizes names that already follow the rule', () => {
    expect(hasNormalizedName('14112023_Anime_002.jpg', '14112023_Anime')).toBe(true);
    expect(hasNormalizedName('14112023_Anime_Ana_002.jpg', '14112023_Anime')).toBe(false);
    expect(hasNormalizedName('IMG_1234.jpg', '14112023_Anime')).toBe(false);
  });

  it('takes the first free index', async () => {
    const used = new Set(['Anime/FMA/14112023_FMA_001.jpg', 'Anime/FMA/14112023_FMA_002.jpg']);
    const path = await freeNormalizedPath('Anime/FMA', '14112023_FMA', '.jpg', async (p) => used.has(p));
    expect(path).toBe('Anime/FMA/14112023_FMA_003.jpg');
  });
});
