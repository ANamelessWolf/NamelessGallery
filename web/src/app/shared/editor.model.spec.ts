import { describe, expect, it } from 'vitest';
import { cropSize, effectiveRatio, fitAspect, isFullFrame, moveRect, outputSize, resizeRect, ASPECTS } from './editor.model';

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

describe('editor crop math', () => {
  it('fits an aspect ratio centered in the image', () => {
    const r = fitAspect(1, 4000, 3000);
    expect(close(r.w, 0.75) && close(r.h, 1) && close(r.x, 0.125)).toBe(true);
    expect(cropSize(r, 4000, 3000)).toEqual({ width: 3000, height: 3000 });
    const wide = fitAspect(16 / 9, 3000, 4000);
    expect(cropSize(wide, 3000, 4000)).toEqual({ width: 3000, height: 1688 });
    expect(fitAspect(null, 10, 10)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('flips the ratio for portrait', () => {
    expect(effectiveRatio(ASPECTS[2], true)).toBeCloseTo(3 / 4);
    expect(effectiveRatio(ASPECTS[0], true)).toBeNull();
  });

  it('moves inside the image', () => {
    expect(moveRect({ x: 0.5, y: 0.5, w: 0.4, h: 0.4 }, 0.5, -1)).toEqual({ x: 0.6, y: 0, w: 0.4, h: 0.4 });
  });

  it('resizes from a corner keeping the opposite one and the ratio', () => {
    const start = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
    const free = resizeRect(start, 'se', 0.9, 0.7, null, 1000, 1000);
    expect(free.x).toBe(0.2);
    expect(close(free.w, 0.7) && close(free.h, 0.5)).toBe(true);
    const square = resizeRect(start, 'se', 0.9, 0.7, 1, 1000, 1000);
    expect(close(square.w, 0.7) && close(square.h, 0.7)).toBe(true);
    const nw = resizeRect(start, 'nw', -1, -1, 1, 1000, 1000);
    expect(close(nw.x, 0) && close(nw.y, 0) && close(nw.w, 0.6)).toBe(true);
    // Ratio in pixels on a non-square image: 1:1 on 2000x1000 is twice as tall in fractions.
    const px = resizeRect({ x: 0, y: 0, w: 0.2, h: 0.4 }, 'se', 0.3, 0.1, 1, 2000, 1000);
    expect(cropSize(px, 2000, 1000).width).toBe(cropSize(px, 2000, 1000).height);
  });

  it('computes the output size without enlarging', () => {
    expect(outputSize(3000, 2000, 'longSide', 1500)).toEqual({ width: 1500, height: 1000 });
    expect(outputSize(3000, 2000, 'longSide', 6000)).toEqual({ width: 3000, height: 2000 });
    expect(outputSize(3000, 2000, 'percent', 25)).toEqual({ width: 750, height: 500 });
    expect(outputSize(3000, 2000, 'width', 1200)).toEqual({ width: 1200, height: 800 });
    expect(outputSize(3000, 2000, 'height', 500)).toEqual({ width: 750, height: 500 });
    expect(outputSize(3000, 2000, 'width', 9000)).toEqual({ width: 3000, height: 2000 });
    expect(isFullFrame({ x: 0, y: 0, w: 1, h: 1 })).toBe(true);
  });
});
