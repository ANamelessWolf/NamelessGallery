import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addMissingEoi, isMissingEoiError, samsungTrailerLength } from './jpeg-eoi.js';

function trailer(): Buffer {
  const block = (type: number, name: string, data: string) => {
    const head = Buffer.alloc(8);
    head.writeUInt16LE(type, 2);
    head.writeUInt32LE(name.length, 4);
    return Buffer.concat([head, Buffer.from(name + data)]);
  };
  const a = block(0x0a01, 'Image_UTC_Data', '1582477869000');
  const b = block(0x0aa1, 'MCC_Data', '730');
  const dir = Buffer.alloc(12 + 24);
  dir.write('SEFH', 0);
  dir.writeUInt32LE(106, 4);
  dir.writeUInt32LE(2, 8);
  dir.writeUInt16LE(0x0a01, 14);
  dir.writeUInt32LE(a.length + b.length, 16);
  dir.writeUInt32LE(a.length, 20);
  dir.writeUInt16LE(0x0aa1, 26);
  dir.writeUInt32LE(b.length, 28);
  dir.writeUInt32LE(b.length, 32);
  const foot = Buffer.alloc(8);
  foot.writeUInt32LE(dir.length, 0);
  foot.write('SEFT', 4);
  return Buffer.concat([a, b, dir, foot]);
}

const image = Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 3, 4, 5]);
const eoi = Buffer.from([0xff, 0xd9]);

describe('missing JPEG end marker', () => {
  let dir: string;
  let path: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ng-eoi-'));
    path = join(dir, 'a.jpg');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('measures the Samsung trailer', () => {
    expect(samsungTrailerLength(Buffer.concat([image, trailer()]))).toBe(trailer().length);
    expect(samsungTrailerLength(image)).toBeNull();
    const broken = trailer();
    broken.writeUInt16LE(0x0bad, 2); // the first block is not what the directory says
    expect(samsungTrailerLength(broken)).toBeNull();
  });

  it('adds the marker between the image and the trailer, and can undo it', async () => {
    const before = Buffer.concat([image, trailer()]);
    await writeFile(path, before);
    const revert = await addMissingEoi(path);
    expect(await readFile(path)).toEqual(Buffer.concat([image, eoi, trailer()]));
    await revert!();
    expect(await readFile(path)).toEqual(before);
  });

  it('leaves other files alone: marker present, or a truncated JPEG', async () => {
    for (const content of [Buffer.concat([image, eoi, trailer()]), image]) {
      await writeFile(path, content);
      expect(await addMissingEoi(path)).toBeNull();
      expect(await readFile(path)).toEqual(content);
    }
  });

  it('recognizes the ExifTool error', () => {
    expect(isMissingEoiError(new Error('JPEG EOI marker not found - /media/Main/a.jpg'))).toBe(true);
    expect(isMissingEoiError(new Error('Not a valid JPG'))).toBe(false);
  });
});
