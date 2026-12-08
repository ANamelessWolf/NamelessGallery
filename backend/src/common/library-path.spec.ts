import { folderFor, orderTags, placementFor, primaryTagFor, validateFolderName } from './library-path.js';

describe('placementFor', () => {
  const opts = { inboxFolders: ['Camera Roll'], unsortedFolder: '_Por clasificar' };

  it('maps the three folder levels', () => {
    expect(placementFor('Viajes/Oaxaca 2025/comida/20251102_141501.jpg', opts)).toMatchObject({
      category: 'Viajes',
      subcategory: 'Oaxaca 2025',
      primaryTag: 'comida',
      depth: 3,
      tooDeep: false,
    });
  });

  it('allows files at the category level ("No subcategory")', () => {
    expect(placementFor('Viajes/a.jpg', opts)).toMatchObject({ category: 'Viajes', subcategory: null, primaryTag: null });
  });

  it('reports deeper folders without flattening', () => {
    expect(placementFor('A/B/C/D/x.jpg', opts)).toMatchObject({ category: 'A', subcategory: 'B', primaryTag: 'C', tooDeep: true });
  });

  it('treats inbox and unsorted folders as non-categories', () => {
    expect(placementFor('Camera Roll/x.jpg', opts)).toMatchObject({ category: null, inbox: true });
    expect(placementFor('camera roll/2025/x.jpg', opts)).toMatchObject({ category: null, inbox: true });
    expect(placementFor('_Por clasificar/x.jpg', opts)).toMatchObject({ category: null, inbox: true });
  });

  it('handles files at the root and Windows separators', () => {
    expect(placementFor('x.jpg', opts)).toMatchObject({ category: null, depth: 0, inbox: false });
    expect(placementFor('Viajes\\Oaxaca\\x.jpg', opts)).toMatchObject({ category: 'Viajes', subcategory: 'Oaxaca' });
  });
});

describe('validateFolderName', () => {
  it.each(['a/b', 'a:b', 'a*', 'a?', 'a"b', 'a<b', 'a>b', 'a|b', 'a\\b', '', '  ', 'name.', 'name '])('rejects %j', (name) => {
    expect(validateFolderName(name)).not.toBeNull();
  });
  it('accepts normal names', () => {
    expect(validateFolderName('Oaxaca 2025')).toBeNull();
    expect(validateFolderName('Imágenes')).toBeNull();
  });
});

describe('orderTags', () => {
  it('puts the folder tag first and dedupes case-insensitively', () => {
    expect(orderTags(['mercado', 'Comida', 'mercado'], 'comida')).toEqual(['comida', 'mercado']);
  });
  it('adds the folder tag when metadata lacks it', () => {
    expect(orderTags(['mercado'], 'comida')).toEqual(['comida', 'mercado']);
  });
});

describe('folderFor', () => {
  it('only uses the primary tag with a subcategory', () => {
    expect(folderFor('Viajes', 'Oaxaca', 'comida')).toBe('Viajes/Oaxaca/comida');
    expect(folderFor('Viajes', null, 'comida')).toBe('Viajes');
    expect(folderFor(null, null, null)).toBe('');
  });
});

describe('primaryTagFor', () => {
  it('never uses a person as the primary tag', () => {
    expect(primaryTagFor('Ana', ['Ana'], new Set())).toBeNull();
    expect(primaryTagFor('ana', [], new Set(['ana']))).toBeNull();
    expect(primaryTagFor('comida', ['Ana'], new Set(['ana']))).toBe('comida');
    expect(primaryTagFor(null, [], new Set())).toBeNull();
  });
});
