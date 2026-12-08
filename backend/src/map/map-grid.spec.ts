import { cellSizeForZoom } from './map-grid.js';

describe('cellSizeForZoom', () => {
  it('halves the cell with every zoom level', () => {
    expect(cellSizeForZoom(0)).toBe(90);
    expect(cellSizeForZoom(1)).toBe(45);
    expect(cellSizeForZoom(10)).toBeCloseTo(360 / 1024 / 4);
  });
  it('clamps zoom', () => {
    expect(cellSizeForZoom(-3)).toBe(90);
    expect(cellSizeForZoom(40)).toBe(cellSizeForZoom(22));
  });
});
