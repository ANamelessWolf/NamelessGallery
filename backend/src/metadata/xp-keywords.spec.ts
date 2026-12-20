import { describe, expect, it } from 'vitest';
import { normalizeMetadata } from './metadata.mapping.js';

const ctx = { type: 'image' as const, fileName: 'a.jpg', mtime: new Date(0) };
const tags = (raw: Record<string, unknown>) => normalizeMetadata(raw, ctx).tags;

describe('emoji in Windows keywords', () => {
  const flag = '🇨🇱';
  const cut = '\uf1e8\uf1f1';

  it('ignores the 16-bit copy of a tag the file has intact', () => {
    expect(tags({ Subject: [flag, 'Santiago'], Keywords: [flag, 'Santiago'], XPKeywords: `${cut};Santiago` })).toEqual([flag, 'Santiago']);
    expect(tags({ Subject: flag, XPKeywords: flag })).toEqual([flag]);
    // An edit made meanwhile wrote it to the other fields.
    expect(tags({ Subject: ['Valdivia', flag, cut], Keywords: [flag, cut], XPKeywords: cut })).toEqual(['Valdivia', flag]);
  });

  it('keeps every other Windows keyword', () => {
    expect(tags({ Subject: 'Santiago', XPKeywords: `Viña;メメ;${cut}` })).toEqual(['Santiago', 'Viña', 'メメ', cut]);
  });
});
