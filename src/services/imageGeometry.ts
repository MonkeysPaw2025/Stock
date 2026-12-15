/**
 * Pixel maths for the image pipeline. Pure, so it can be unit tested without a device.
 */
import type { BoundingBox } from '@/shared/api';

/** A rectangle in image pixels, origin top-left. All values are integers. */
export interface PixelRect {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

const isPositiveFinite = (value: number): boolean => Number.isFinite(value) && value > 0;

/**
 * Converts a normalised bounding box into a pixel crop rectangle.
 *
 * `paddingFraction` grows the box on every side by that fraction of the box's own width and
 * height (0.05 adds 5% per side), so a tight detection keeps a little breathing room. The result
 * is clamped to the image and is at least one pixel in each direction.
 *
 * @returns `null` when the image size is unusable or the box has no area inside the image.
 */
export function cropRectForBox(
  box: BoundingBox,
  imageWidth: number,
  imageHeight: number,
  paddingFraction = 0,
): PixelRect | null {
  if (!isPositiveFinite(imageWidth) || !isPositiveFinite(imageHeight)) return null;
  const values = [box.x, box.y, box.width, box.height];
  if (!values.every(Number.isFinite) || box.width <= 0 || box.height <= 0) return null;

  const padding = Number.isFinite(paddingFraction) ? Math.min(Math.max(paddingFraction, 0), 1) : 0;
  const left = Math.max(0, box.x - box.width * padding);
  const top = Math.max(0, box.y - box.height * padding);
  const right = Math.min(1, box.x + box.width * (1 + padding));
  const bottom = Math.min(1, box.y + box.height * (1 + padding));
  if (right <= left || bottom <= top) return null;

  const width = Math.floor(imageWidth);
  const height = Math.floor(imageHeight);
  if (width < 1 || height < 1) return null;

  const originX = Math.min(width - 1, Math.max(0, Math.floor(left * width)));
  const originY = Math.min(height - 1, Math.max(0, Math.floor(top * height)));
  const endX = Math.min(width, Math.max(originX + 1, Math.ceil(right * width)));
  const endY = Math.min(height, Math.max(originY + 1, Math.ceil(bottom * height)));
  return { originX, originY, width: endX - originX, height: endY - originY };
}

/**
 * The size an image should be scaled to so its longest edge is at most `maxEdge`, keeping the
 * aspect ratio. Never enlarges, and never returns a zero dimension.
 */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  if (!isPositiveFinite(width) || !isPositiveFinite(height) || !isPositiveFinite(maxEdge)) {
    return { width: Math.max(1, Math.round(width) || 1), height: Math.max(1, Math.round(height) || 1) };
  }
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width: Math.round(width), height: Math.round(height) };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
