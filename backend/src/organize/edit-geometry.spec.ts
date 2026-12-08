import { describe, expect, it } from 'vitest';
import { cropPixels, editSchema, editedName, orientedSize, outputSize } from './edit-geometry.js';

describe('edit geometry', () => {
  it('converts fractions to a clamped pixel rectangle', () => {
    expect(cropPixels(4000, 3000, { x: 0.25, y: 0.1, width: 0.5, height: 0.5 })).toEqual({ left: 1000, top: 300, width: 2000, height: 1500 });
    expect(cropPixels(100, 100, { x: 0.99, y: 0.99, width: 0.5, height: 0.5 })).toEqual({ left: 99, top: 99, width: 1, height: 1 });
    expect(cropPixels(640, 480, undefined)).toEqual({ left: 0, top: 0, width: 640, height: 480 });
  });

  it('resizes by percent or long side and never upscales', () => {
    expect(outputSize(4000, 3000, { percent: 50 })).toEqual({ width: 2000, height: 1500 });
    expect(outputSize(3000, 4000, { longSide: 2000 })).toEqual({ width: 1500, height: 2000 });
    expect(outputSize(800, 600, { longSide: 4000 })).toEqual({ width: 800, height: 600 });
    expect(outputSize(800, 600, undefined)).toEqual({ width: 800, height: 600 });
    expect(outputSize(4000, 3000, { width: 1000 })).toEqual({ width: 1000, height: 750 });
    expect(outputSize(4000, 3000, { height: 600 })).toEqual({ width: 800, height: 600 });
    expect(outputSize(800, 600, { width: 2000 })).toEqual({ width: 800, height: 600 });
  });

  it('names the copy next to the original as JPEG', () => {
    expect(editedName('Viajes/CDMX/IMG_1.heic')).toBe('Viajes/CDMX/IMG_1_edit.jpg');
    expect(editedName('a.jpg')).toBe('a_edit.jpg');
  });

  it('swaps sizes for rotated orientations', () => {
    expect(orientedSize(4000, 3000, 6)).toEqual({ width: 3000, height: 4000 });
    expect(orientedSize(4000, 3000, 1)).toEqual({ width: 4000, height: 3000 });
  });

  it('validates requests', () => {
    expect(editSchema.safeParse({}).success).toBe(false);
    expect(editSchema.safeParse({ crop: { x: 0.6, y: 0, width: 0.5, height: 1 } }).success).toBe(false);
    expect(editSchema.safeParse({ resize: { percent: 150 } }).success).toBe(false);
    expect(editSchema.safeParse({ crop: { x: 0, y: 0, width: 1, height: 0.5 }, resize: { longSide: 1200 } }).success).toBe(true);
  });
});
