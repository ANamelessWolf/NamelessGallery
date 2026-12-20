import { describe, expect, it } from 'vitest';
import { orientationFor } from './metadata-copy.service.js';

const frame = (width: number, height: number, orientation = 1) => ({ width, height, orientation });

describe('orientation of an edited photo', () => {
  it('keeps its own when the editor turned the pixels', () => {
    expect(orientationFor(frame(4000, 3000, 6), frame(1500, 2000))).toBe(1);
    expect(orientationFor(frame(2592, 1944), frame(1152, 864))).toBe(1);
  });
  it('takes the original one when the editor only lost the tag', () => {
    expect(orientationFor(frame(4000, 3000, 6), frame(2000, 1500))).toBe(6);
  });
  it('keeps its own when it was cropped to something else', () => {
    expect(orientationFor(frame(4000, 3000, 6), frame(1000, 1000))).toBe(1);
  });
});
