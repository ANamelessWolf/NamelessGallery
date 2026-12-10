import { extname } from 'node:path';

export type MediaType = 'image' | 'video';

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp', '.gif', '.tif', '.tiff', '.dng']);
const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.3gp', '.mkv', '.avi', '.webm']);

export function mediaTypeOf(path: string): MediaType | null {
  const ext = extname(path).toLowerCase();
  if (IMAGE_EXT.has(ext)) return 'image';
  if (VIDEO_EXT.has(ext)) return 'video';
  return null;
}

export function isHeic(path: string): boolean {
  const ext = extname(path).toLowerCase();
  return ext === '.heic' || ext === '.heif';
}

/** Camera RAW files: decoded through their embedded JPEG preview. */
export function isRaw(path: string): boolean {
  return extname(path).toLowerCase() === '.dng';
}

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.dng': 'image/x-adobe-dng',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.3gp': 'video/3gpp',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.webm': 'video/webm',
};

export function mimeTypeOf(path: string): string {
  return MIME[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

/** Codecs every target browser / Android device can play without transcoding. */
export function needsTranscode(videoCodec: string | null | undefined, path: string): boolean {
  const ext = extname(path).toLowerCase();
  if (ext === '.avi' || ext === '.mkv' || ext === '.3gp') return true;
  if (!videoCodec) return false;
  const codec = videoCodec.toLowerCase();
  return codec.includes('hev') || codec.includes('hvc') || codec.includes('h265') || codec.includes('hevc');
}
