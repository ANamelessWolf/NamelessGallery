import { open } from 'node:fs/promises';
import { extname } from 'node:path';

/**
 * Image type from a file's first bytes. Some apps save a file with the wrong
 * extension (a JPEG named .png); ExifTool refuses to write those.
 */
export function imageExtensionFromBytes(head: Uint8Array): '.jpg' | '.png' | '.gif' | '.webp' | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => head[i + k] === b);
  if (at(0, 0xff, 0xd8, 0xff)) return '.jpg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return '.png';
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return '.gif';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return '.webp';
  return null;
}

const SAME_TYPE: Record<string, string> = { '.jpeg': '.jpg', '.jpe': '.jpg' };

/**
 * The extension a file should have when its content is a different image type
 * than its name says (".png" holding a JPEG -> ".jpg"); null when it matches or
 * the type is not recognized.
 */
export function correctedExtension(fileName: string, head: Uint8Array): string | null {
  const real = imageExtensionFromBytes(head);
  if (!real) return null;
  const ext = extname(fileName).toLowerCase();
  return (SAME_TYPE[ext] ?? ext) === real ? null : real;
}

/** Reads the first bytes of a file and calls {@link correctedExtension}. */
export async function correctedExtensionOf(abs: string): Promise<string | null> {
  const handle = await open(abs, 'r');
  try {
    const head = new Uint8Array(16);
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    return correctedExtension(abs, head.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}
