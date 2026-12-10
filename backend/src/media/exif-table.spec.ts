import { describe, expect, it } from 'vitest';
import { exifTable, formatValue } from './exif-table.js';

describe('exifTable', () => {
  it('keeps ExifTool order and hides container paths and bookkeeping', () => {
    const rows = exifTable({
      SourceFile: '/media/Main/a.jpg',
      Directory: '/media/Main',
      FileName: 'a.jpg',
      Make: 'samsung',
      ISO: 50,
      Subject: ['Concert', '#Convoy'],
      Empty: '',
      errors: [],
    });
    expect(rows).toEqual([
      { name: 'FileName', value: 'a.jpg' },
      { name: 'Make', value: 'samsung' },
      { name: 'ISO', value: '50' },
      { name: 'Subject', value: 'Concert, #Convoy' },
    ]);
  });

  it('prints dates through their own toString and structs as JSON', () => {
    const date = { toString: () => '2023:07:01 22:51:43-06:00' };
    expect(formatValue(date)).toBe('2023:07:01 22:51:43-06:00');
    expect(formatValue({ Name: 'Ana' })).toBe('{"Name":"Ana"}');
  });

  it('cuts very long values', () => {
    const [row] = exifTable({ Note: 'x'.repeat(600) });
    expect(row.value).toHaveLength(501);
  });
});
