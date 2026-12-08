/**
 * Pure crop math for the photo editor. Rectangles are fractions (0-1) of the
 * displayed (oriented) image; ratios are in pixels (width / height).
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Handle = 'nw' | 'ne' | 'sw' | 'se';

export interface Aspect {
  label: string;
  /** Landscape ratio; null = free. */
  ratio: number | null;
}

export const ASPECTS: Aspect[] = [
  { label: 'Free', ratio: null },
  { label: '1:1', ratio: 1 },
  { label: '4:3', ratio: 4 / 3 },
  { label: '3:2', ratio: 3 / 2 },
  { label: '16:9', ratio: 16 / 9 },
  { label: '5:3', ratio: 5 / 3 },
  { label: '5:4', ratio: 5 / 4 },
  { label: '7:5', ratio: 7 / 5 },
];

export const MIN_SIZE = 0.03;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** The ratio for an aspect in the chosen orientation. */
export function effectiveRatio(aspect: Aspect, portrait: boolean): number | null {
  if (aspect.ratio == null) return null;
  return portrait ? 1 / aspect.ratio : aspect.ratio;
}

/** Largest centered rectangle with this pixel ratio. */
export function fitAspect(ratio: number | null, width: number, height: number): Rect {
  if (ratio == null) return { x: 0, y: 0, w: 1, h: 1 };
  const imageRatio = width / height;
  if (ratio > imageRatio) {
    const h = imageRatio / ratio;
    return { x: 0, y: (1 - h) / 2, w: 1, h };
  }
  const w = ratio / imageRatio;
  return { x: (1 - w) / 2, y: 0, w, h: 1 };
}

export function moveRect(rect: Rect, dx: number, dy: number): Rect {
  return { ...rect, x: clamp(rect.x + dx, 0, 1 - rect.w), y: clamp(rect.y + dy, 0, 1 - rect.h) };
}

/**
 * Drags one corner to (px, py) while the opposite corner stays put, keeping
 * the pixel ratio when one is set and staying inside the image.
 */
export function resizeRect(rect: Rect, handle: Handle, px: number, py: number, ratio: number | null, width: number, height: number): Rect {
  const left = handle === 'nw' || handle === 'sw';
  const top = handle === 'nw' || handle === 'ne';
  const ax = left ? rect.x + rect.w : rect.x;
  const ay = top ? rect.y + rect.h : rect.y;
  const maxW = left ? ax : 1 - ax;
  const maxH = top ? ay : 1 - ay;
  let w = clamp(left ? ax - px : px - ax, MIN_SIZE, maxW);
  let h = clamp(top ? ay - py : py - ay, MIN_SIZE, maxH);
  if (ratio != null) {
    // Height fraction per width fraction for this pixel ratio.
    const k = width / (ratio * height);
    if (w * k >= h) h = w * k;
    else w = h / k;
    if (w > maxW) {
      w = maxW;
      h = w * k;
    }
    if (h > maxH) {
      h = maxH;
      w = h / k;
    }
  }
  return { x: left ? ax - w : ax, y: top ? ay - h : ay, w, h };
}

/** Pixel size of a crop, as the server computes it. */
export function cropSize(rect: Rect, width: number, height: number): { width: number; height: number } {
  return { width: Math.max(1, Math.round(rect.w * width)), height: Math.max(1, Math.round(rect.h * height)) };
}

export type ResizeMode = 'none' | 'percent' | 'longSide' | 'width' | 'height';

/** Output size after resizing; never larger than the crop. */
export function outputSize(width: number, height: number, mode: ResizeMode, value: number): { width: number; height: number } {
  if (mode === 'none' || !value) return { width, height };
  const scale =
    mode === 'percent'
      ? value / 100
      : mode === 'width'
        ? value / width
        : mode === 'height'
          ? value / height
          : value / Math.max(width, height);
  const s = Math.min(1, Math.max(0, scale));
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

/** True when the rectangle covers (almost) the whole image. */
export function isFullFrame(rect: Rect): boolean {
  return rect.x < 0.001 && rect.y < 0.001 && rect.w > 0.999 && rect.h > 0.999;
}
