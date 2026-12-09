import { describe, expect, it } from 'vitest';
import { correctedExtension, imageExtensionFromBytes } from './file-signature.js';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);

describe('file signature', () => {
  it('recognizes images by their first bytes', () => {
    expect(imageExtensionFromBytes(JPEG)).toBe('.jpg');
    expect(imageExtensionFromBytes(PNG)).toBe('.png');
    expect(imageExtensionFromBytes(WEBP)).toBe('.webp');
    expect(imageExtensionFromBytes(new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70]))).toBeNull();
  });

  it('corrects only a wrong extension', () => {
    expect(correctedExtension('c9dc1650.png', JPEG)).toBe('.jpg');
    expect(correctedExtension('a.jpg', JPEG)).toBeNull();
    expect(correctedExtension('a.JPEG', JPEG)).toBeNull();
    expect(correctedExtension('a.PNG', PNG)).toBeNull();
    expect(correctedExtension('a.jpg', PNG)).toBe('.png');
    // Unknown content (HEIC, video): nothing to correct.
    expect(correctedExtension('a.heic', new Uint8Array(8))).toBeNull();
  });
});
