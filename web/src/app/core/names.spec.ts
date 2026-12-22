import { describe, expect, it } from 'vitest';
import { joinNames, splitNames, splitTyped } from './names';

describe('name lists', () => {
  it('joins with commas, or ";" when a name has a comma', () => {
    expect(joinNames(['Ana', 'Luis'])).toBe('Ana,Luis');
    expect(joinNames(['Alanis Montes, Sama'])).toBe('Alanis Montes, Sama;');
    expect(splitNames(joinNames(['Ana', 'Alanis Montes, Sama']))).toEqual(['Ana', 'Alanis Montes, Sama']);
    expect(splitNames('Ana,Luis')).toEqual(['Ana', 'Luis']);
  });

  it('keeps known names with commas whole when typed', () => {
    const known = ['Miguel Angel Alanis Montes, Sama', 'Ana'];
    expect(splitTyped('Ana, miguel angel alanis montes,  Sama, Luis', known)).toEqual([
      'Ana',
      'Miguel Angel Alanis Montes, Sama',
      'Luis',
    ]);
    expect(splitTyped('Ana, Luis', known)).toEqual(['Ana', 'Luis']);
  });
});
