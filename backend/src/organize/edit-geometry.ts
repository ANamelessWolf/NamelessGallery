import { posix } from 'node:path';
import { z } from 'zod';

/**
 * Pure geometry for the photo editor. Crops are fractions (0-1) of the image
 * as displayed, i.e. after applying the EXIF orientation, so they do not
 * depend on the thumbnail size the client showed.
 */

const fraction = z.number().min(0).max(1);

export const editSchema = z
  .object({
    crop: z
      .object({ x: fraction, y: fraction, width: fraction.positive(), height: fraction.positive() })
      .refine((c) => c.x + c.width <= 1.0001 && c.y + c.height <= 1.0001, 'Crop exceeds the image'),
    resize: z.union([
      z.object({ percent: z.number().min(1).max(100) }),
      z.object({ longSide: z.number().int().min(16).max(30000) }),
      /** Fixed width, height follows the aspect ratio. */
      z.object({ width: z.number().int().min(16).max(30000) }),
      /** Fixed height, width follows the aspect ratio. */
      z.object({ height: z.number().int().min(16).max(30000) }),
    ]),
  })
  .partial()
  .refine((e) => e.crop || e.resize, 'Nothing to edit');

export type EditRequest = z.infer<typeof editSchema>;

export interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Crop rectangle in pixels of the oriented image, clamped and at least 1x1. */
export function cropPixels(width: number, height: number, crop: EditRequest['crop']): PixelRect {
  if (!crop) return { left: 0, top: 0, width, height };
  const left = Math.min(width - 1, Math.max(0, Math.round(crop.x * width)));
  const top = Math.min(height - 1, Math.max(0, Math.round(crop.y * height)));
  const w = Math.max(1, Math.min(width - left, Math.round(crop.width * width)));
  const h = Math.max(1, Math.min(height - top, Math.round(crop.height * height)));
  return { left, top, width: w, height: h };
}

/** Final size after resizing a crop. Never upscales. */
export function outputSize(width: number, height: number, resize: EditRequest['resize']): { width: number; height: number } {
  if (!resize) return { width, height };
  const scale =
    'percent' in resize
      ? resize.percent / 100
      : 'longSide' in resize
        ? resize.longSide / Math.max(width, height)
        : 'width' in resize
          ? resize.width / width
          : resize.height / height;
  const s = Math.min(1, scale);
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

/** "Folder/IMG_1.heic" -> "Folder/IMG_1_edit.jpg" */
export function editedName(relPath: string): string {
  const dir = posix.dirname(relPath);
  const ext = posix.extname(relPath);
  const stem = posix.basename(relPath, ext);
  const name = `${stem}_edit.jpg`;
  return dir === '.' ? name : `${dir}/${name}`;
}

/** EXIF orientations 5-8 swap width and height. */
export function orientedSize(width: number, height: number, orientation: number | undefined): { width: number; height: number } {
  return orientation && orientation >= 5 && orientation <= 8 ? { width: height, height: width } : { width, height };
}
