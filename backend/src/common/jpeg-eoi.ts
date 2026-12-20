import { open } from 'node:fs/promises';

/**
 * Samsung panoramas end their image data without the JPEG end marker (EOI,
 * FF D9) and continue with Samsung's own trailer. Viewers accept it; ExifTool
 * refuses to write ("JPEG EOI marker not found").
 *
 * The trailer ends with a directory:
 *   "SEFH" version:u32 count:u32 { pad:u16 type:u16 offset:u32 size:u32 }* length:u32 "SEFT"
 * Offsets count back from "SEFH", so moving the whole trailer keeps it valid.
 */

const EOI = Buffer.from([0xff, 0xd9]);
/** The trailer is a few hundred bytes here; larger ones hold videos and are not this case. */
const MAX_TRAILER = 4 * 1024 * 1024;

/**
 * Length of the Samsung trailer at the end of `tail` (the last bytes of a
 * file), or null when there is none, it doesn't fit, or it isn't intact.
 */
export function samsungTrailerLength(tail: Buffer): number | null {
  const end = tail.length;
  if (end < 20 || tail.toString('latin1', end - 4) !== 'SEFT') return null;
  const dirLength = tail.readUInt32LE(end - 8);
  const dir = end - 8 - dirLength;
  if (dirLength < 24 || dir < 0 || tail.toString('latin1', dir, dir + 4) !== 'SEFH') return null;
  const count = tail.readUInt32LE(dir + 8);
  if (count < 1 || 12 + count * 12 > dirLength) return null;
  let first = dir;
  for (let i = 0; i < count; i++) {
    const entry = dir + 12 + i * 12;
    const offset = tail.readUInt32LE(entry + 4);
    const size = tail.readUInt32LE(entry + 8);
    const start = dir - offset;
    // Each block starts with its own copy of the type.
    if (size < 8 || size > offset || start < 0 || tail.readUInt32LE(start) !== tail.readUInt32LE(entry)) return null;
    first = Math.min(first, start);
  }
  return end - first;
}

export function isMissingEoiError(error: unknown): boolean {
  return /JPEG EOI marker not found/i.test(error instanceof Error ? error.message : String(error));
}

/**
 * Adds the missing end marker before the Samsung trailer. Only the end of the
 * file is written: the image data stays as it is. Returns a function that puts
 * the original bytes back, or null when the file is not this case (e.g. a
 * truncated JPEG), which is left untouched.
 */
export async function addMissingEoi(path: string): Promise<(() => Promise<void>) | null> {
  const file = await open(path, 'r+');
  try {
    const { size } = await file.stat();
    const tail = Buffer.alloc(Math.min(size, MAX_TRAILER));
    await readFully(file, tail, size - tail.length);
    const length = samsungTrailerLength(tail);
    // The two bytes before the trailer must be there to be checked.
    if (length == null || length + 2 > tail.length) return null;
    const start = tail.length - length;
    if (tail.subarray(start - 2, start).equals(EOI)) return null;
    const trailer = tail.subarray(start);
    const at = size - length;
    await writeFully(file, Buffer.concat([EOI, trailer]), at);
    await file.sync();
    return async () => {
      const again = await open(path, 'r+');
      try {
        // Changed by something else since: these offsets no longer apply.
        if ((await again.stat()).size !== size + EOI.length) return;
        await writeFully(again, trailer, at);
        await again.truncate(size);
        await again.sync();
      } finally {
        await again.close();
      }
    };
  } finally {
    await file.close();
  }
}

type Handle = Awaited<ReturnType<typeof open>>;

async function readFully(file: Handle, buffer: Buffer, position: number): Promise<void> {
  for (let done = 0; done < buffer.length; ) {
    const { bytesRead } = await file.read(buffer, done, buffer.length - done, position + done);
    if (!bytesRead) throw new Error('The file ended while reading it');
    done += bytesRead;
  }
}

async function writeFully(file: Handle, buffer: Buffer, position: number): Promise<void> {
  for (let done = 0; done < buffer.length; ) {
    done += (await file.write(buffer, done, buffer.length - done, position + done)).bytesWritten;
  }
}
