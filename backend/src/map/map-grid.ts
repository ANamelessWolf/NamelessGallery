/**
 * Server-side clustering: points are grouped in a square grid whose cell is
 * about 1/4 of a 256 px map tile at the requested zoom (≈ 64 px on screen).
 */
export function cellSizeForZoom(zoom: number): number {
  const z = Math.max(0, Math.min(22, Math.floor(zoom)));
  return 360 / 2 ** z / 4;
}
