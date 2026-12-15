/**
 * Background removal for garment photos. No AI: sharp for decoding and encoding, plain typed-array
 * maths in between.
 *
 * Method
 * 1. Work on a copy at most `WORK_MAX_EDGE_PX` on the long edge, in OKLab (a perceptual colour
 *    space: equal distances look equally different, so one tolerance works for light and dark
 *    backgrounds alike).
 * 2. Estimate the background colour as the median of the border ring. If too few border pixels are
 *    close to it, the background is not uniform and nothing is removed.
 * 3. Flood fill from the border. A pixel joins the background when it is within `tolerance` of the
 *    estimate, or within a wider band while changing only gradually from the neighbour it was
 *    reached from (which follows soft shadows and lighting falloff but stops at a garment's edge).
 * 4. If that would remove almost nothing or almost everything, nothing is removed.
 * 5. What is left has to look like a subject. A fill that went wrong leaves a recognisable kind of
 *    debris, and each kind is checked for (see `subjectProblem`): backdrop that merely drifted out
 *    of tolerance (the lit centre of a vignetted wall, the shadow of a white shirt that itself
 *    vanished into a white wall), slivers and outlines with no body, many scattered fragments (the
 *    dark stripes of a striped top whose light stripes matched the backdrop), or leftovers only
 *    around the frame (the fill ran through a garment that covers the border). Any of them means
 *    nothing is removed.
 * 6. The mask is scaled back to the photo, its edge softened by about a pixel (on the subject's side
 *    of the boundary, so no backdrop-coloured fringe remains), and written into the alpha channel of
 *    a PNG with the photo's (auto-oriented) dimensions.
 *
 * The aim throughout is a good cutout or the untouched original with `applied: false`, and when in
 * doubt the original. Step 5 errs towards declining: thin, winding subjects (a necklace chain, a
 * coiled belt) and pale garments with blurred edges are declined although a cutout might have
 * worked.
 *
 * Limits. These are cases a colour rule cannot tell from a real backdrop, so they can still come
 * back as `applied: true` with part of the garment missing:
 * - A part of a garment that matches the backdrop and reaches the garment's edge (white cuffs
 *   against a white wall) is removed with the backdrop when the rest still looks like a subject.
 * - A garment that matches the backdrop and casts a broad, hard-edged shadow: the shadow is solid
 *   enough to pass for a subject.
 * - A garment that fills the whole frame is taken for the backdrop, so a print in its middle can be
 *   all that is kept.
 * Background enclosed by the garment (the gap inside a bag handle) is not connected to the border
 * and stays. The caller always has the original to fall back on.
 */
import sharp from 'sharp';

import { MAX_IMAGE_BASE64_LENGTH } from '../src/shared/api';
import { openUntrusted } from './images';

/** Long edge of the working copy the mask is computed on. Bounds CPU time and memory. */
export const WORK_MAX_EDGE_PX = 1024;
/**
 * Largest photo (in pixels, after orientation) a cutout is produced for. The output is a full-size
 * RGBA PNG, so this bounds memory and encode time; the app uploads at most 1568 px on the long edge.
 */
export const CUTOUT_MAX_PIXELS = 2048 * 2048;
/**
 * Shortest side, in pixels, a photo needs for a cutout. Softening the edge costs the subject about
 * a pixel all round, which is nothing on a photo and most of the subject on a thumbnail.
 */
export const CUTOUT_MIN_EDGE_PX = 32;

/** Tunable thresholds of the mask computation. Distances are Euclidean in OKLab (L in 0..1). */
export interface MaskOptions {
  /** A pixel this close to the background colour is background. */
  readonly tolerance: number;
  /** Wider band a pixel may be in when it differs from its already-removed neighbour by at most `gradientStep`. */
  readonly softTolerance: number;
  readonly gradientStep: number;
  /** Share of border pixels that must be within `tolerance` of their median for the background to count as uniform. */
  readonly minBorderUniformity: number;
  /** Removing less than this share of the image means there was no plain background to speak of. */
  readonly minRemovedFraction: number;
  /** Removing more than this share means the subject went with the background. */
  readonly maxRemovedFraction: number;
  /**
   * Largest share of the kept pixels that may be backdrop left behind: kept pixels reached from
   * removed ones through gradual changes only (a shadow, a lighting falloff). Above it, what is
   * kept is mostly backdrop and the real subject is probably what was removed.
   */
  readonly maxLeftoverShare: number;
  /** Most separate kept parts (specks aside). More means a subject in pieces. */
  readonly maxSubjectParts: number;
  /** Share of the kept pixels that must lie in the middle of the frame (the central 60% of each side). */
  readonly minCentralShare: number;
  /**
   * How solid the kept area must be: the radius of the largest circle that fits inside it, as a
   * fraction of the shorter side of its bounding box. Outlines and slivers score near zero.
   */
  readonly minThicknessRatio: number;
}

/** Defaults tuned for product-style photos: a garment on a wall, floor, sheet or backdrop. */
export const DEFAULT_MASK_OPTIONS: MaskOptions = {
  tolerance: 0.05,
  softTolerance: 0.09,
  gradientStep: 0.012,
  minBorderUniformity: 0.8,
  minRemovedFraction: 0.05,
  maxRemovedFraction: 0.985,
  maxLeftoverShare: 0.35,
  maxSubjectParts: 8,
  minCentralShare: 0.2,
  minThicknessRatio: 0.05,
};

/** Why no cutout was produced. For logs and tests. */
export type CutoutSkipReason =
  | 'too_large'
  | 'too_small'
  | 'border_not_uniform'
  | 'removed_too_little'
  | 'removed_too_much'
  /** Most of what the fill left is backdrop that drifted out of tolerance, not a subject. */
  | 'backdrop_left_over'
  /** What is left is an outline or a sliver with no body. */
  | 'subject_too_thin'
  /** What is left is in many separate pieces. */
  | 'subject_fragmented'
  /** What is left sits around the edge of the frame, not in it. */
  | 'subject_off_centre'
  /** The decoder produced something other than plain 8-bit RGB(A). */
  | 'unsupported_pixels'
  | 'output_too_large';

/** Outcome of the mask computation. `mask` holds 255 for pixels to keep and 0 for background. */
export type MaskResult =
  | { readonly applied: true; readonly mask: Uint8Array; readonly removedFraction: number }
  | { readonly applied: false; readonly reason: CutoutSkipReason };

/** Outcome of `removeBackground`. */
export type CutoutResult =
  | { readonly applied: true; readonly png: Buffer; readonly width: number; readonly height: number }
  | { readonly applied: false; readonly reason: CutoutSkipReason };

const SRGB_TO_LINEAR = Float32Array.from({ length: 256 }, (_, value) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

/**
 * Convert interleaved 8-bit sRGB (`channels` per pixel, the first three used) to interleaved OKLab
 * as `[L, a, b]` floats.
 */
export function rgbToOklab(pixels: Uint8Array, pixelCount: number, channels: number): Float32Array {
  const lab = new Float32Array(pixelCount * 3);
  for (let i = 0; i < pixelCount; i += 1) {
    const r = SRGB_TO_LINEAR[pixels[i * channels] ?? 0] ?? 0;
    const g = SRGB_TO_LINEAR[pixels[i * channels + 1] ?? 0] ?? 0;
    const b = SRGB_TO_LINEAR[pixels[i * channels + 2] ?? 0] ?? 0;
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    lab[i * 3] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    lab[i * 3 + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    lab[i * 3 + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  }
  return lab;
}

function median(values: Float32Array): number {
  const sorted = Float32Array.from(values).sort();
  const middle = sorted.length >> 1;
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? upper) + upper) / 2;
}

/** Indices of the pixels in a ring `thickness` wide around the image. */
function borderIndices(width: number, height: number, thickness: number): Int32Array {
  const indices: number[] = [];
  for (let y = 0; y < height; y += 1) {
    const edgeRow = y < thickness || y >= height - thickness;
    for (let x = 0; x < width; x += 1) {
      if (edgeRow || x < thickness || x >= width - thickness) indices.push(y * width + x);
    }
  }
  return Int32Array.from(indices);
}

/**
 * Decide which pixels of an sRGB image are background connected to the border.
 *
 * Pure and deterministic: no I/O, no sharp. `pixels` is interleaved 8-bit sRGB with `channels`
 * samples per pixel (3 or 4; alpha is ignored).
 */
export function computeBackgroundMask(
  pixels: Uint8Array,
  width: number,
  height: number,
  channels: number,
  options: MaskOptions = DEFAULT_MASK_OPTIONS,
): MaskResult {
  const total = width * height;
  if (width < 8 || height < 8 || pixels.length < total * channels)
    return { applied: false, reason: 'too_small' };

  const lab = rgbToOklab(pixels, total, channels);
  const border = borderIndices(width, height, Math.max(1, Math.round(Math.min(width, height) * 0.01)));

  const component = (offset: number): number =>
    median(Float32Array.from(border, (index) => lab[index * 3 + offset] ?? 0));
  const bgL = component(0);
  const bgA = component(1);
  const bgB = component(2);

  const distanceToBackground = (index: number): number => {
    const dL = (lab[index * 3] ?? 0) - bgL;
    const dA = (lab[index * 3 + 1] ?? 0) - bgA;
    const dB = (lab[index * 3 + 2] ?? 0) - bgB;
    return Math.sqrt(dL * dL + dA * dA + dB * dB);
  };

  let uniform = 0;
  for (const index of border) if (distanceToBackground(index) <= options.tolerance) uniform += 1;
  if (uniform / border.length < options.minBorderUniformity)
    return { applied: false, reason: 'border_not_uniform' };

  // 255 = keep. Flood fill clears background pixels to 0.
  const mask = new Uint8Array(total).fill(255);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  for (const index of border) {
    if (mask[index] === 255 && distanceToBackground(index) <= options.tolerance) {
      mask[index] = 0;
      queue[tail] = index;
      tail += 1;
    }
  }

  const stepSquared = options.gradientStep * options.gradientStep;
  const visit = (index: number, from: number): void => {
    if (mask[index] !== 255) return;
    const distance = distanceToBackground(index);
    if (distance > options.softTolerance) return;
    if (distance > options.tolerance) {
      const dL = (lab[index * 3] ?? 0) - (lab[from * 3] ?? 0);
      const dA = (lab[index * 3 + 1] ?? 0) - (lab[from * 3 + 1] ?? 0);
      const dB = (lab[index * 3 + 2] ?? 0) - (lab[from * 3 + 2] ?? 0);
      if (dL * dL + dA * dA + dB * dB > stepSquared) return;
    }
    mask[index] = 0;
    queue[tail] = index;
    tail += 1;
  };

  while (head < tail) {
    const index = queue[head] ?? 0;
    head += 1;
    const x = index % width;
    if (x > 0) visit(index - 1, index);
    if (x < width - 1) visit(index + 1, index);
    if (index >= width) visit(index - width, index);
    if (index < total - width) visit(index + width, index);
  }

  const removedFraction = tail / total;
  if (removedFraction < options.minRemovedFraction) return { applied: false, reason: 'removed_too_little' };
  if (removedFraction > options.maxRemovedFraction) return { applied: false, reason: 'removed_too_much' };

  const problem = subjectProblem(mask, lab, width, height, options);
  if (problem !== null) return { applied: false, reason: problem };
  return { applied: true, mask, removedFraction };
}

/** Smallest inscribed radius, in working pixels, that survives the edge softening. */
const MIN_INSCRIBED_PX = 2;
/** Kept parts smaller than this share of the image are specks, not parts of the subject. */
const SPECK_FRACTION = 0.0005;
/**
 * Largest change between neighbouring (smoothed) pixels that still reads as "the same surface" when
 * looking for left-over backdrop, in multiples of `gradientStep`: to start from a removed pixel, and
 * to carry on through kept ones. A crisp edge smoothed over three pixels changes by a third of its
 * contrast per pixel, so only edges fainter than about `tolerance` can start a trail.
 */
const LEFTOVER_SEED_STEPS = 1.5;
const LEFTOVER_GROW_STEPS = 2;
/** The same limit on the unsmoothed photo at the starting pixel: room for noise, not for an edge. */
const LEFTOVER_SEED_RAW_STEPS = 2.5;

/** 3 x 3 box blur of an interleaved three-channel image, edges clamped. */
function boxBlur3(source: Float32Array, width: number, height: number): Float32Array {
  const rows = new Float32Array(source.length);
  const result = new Float32Array(source.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const centre = (y * width + x) * 3;
      const left = x > 0 ? centre - 3 : centre;
      const right = x < width - 1 ? centre + 3 : centre;
      for (let channel = 0; channel < 3; channel += 1) {
        rows[centre + channel] =
          ((source[left + channel] ?? 0) + (source[centre + channel] ?? 0) + (source[right + channel] ?? 0)) /
          3;
      }
    }
  }
  const stride = width * 3;
  for (let y = 0; y < height; y += 1) {
    const up = y > 0 ? -stride : 0;
    const down = y < height - 1 ? stride : 0;
    for (let offset = y * stride; offset < (y + 1) * stride; offset += 1) {
      result[offset] = ((rows[offset + up] ?? 0) + (rows[offset] ?? 0) + (rows[offset + down] ?? 0)) / 3;
    }
  }
  return result;
}

/**
 * Whether the kept area of a finished fill (`mask`: 255 keep, 0 removed) fails to look like a
 * subject, and why. `null` when it passes. Four independent checks, each of which recognises the
 * debris of a particular way the fill goes wrong (see the file header).
 */
function subjectProblem(
  mask: Uint8Array,
  lab: Float32Array,
  width: number,
  height: number,
  options: MaskOptions,
): CutoutSkipReason | null {
  const total = width * height;
  /** Calls `visit` with each 4-neighbour of `index`. */
  const neighbours = (index: number, visit: (neighbour: number) => void): void => {
    const x = index % width;
    if (x > 0) visit(index - 1);
    if (x < width - 1) visit(index + 1);
    if (index >= width) visit(index - width);
    if (index < total - width) visit(index + width);
  };

  // How much is kept, and how much of that is in the middle of the frame.
  let kept = 0;
  let central = 0;
  for (let y = 0; y < height; y += 1) {
    const midRow = y >= height * 0.2 && y < height * 0.8;
    for (let x = 0; x < width; x += 1) {
      if (mask[y * width + x] !== 255) continue;
      kept += 1;
      if (midRow && x >= width * 0.2 && x < width * 0.8) central += 1;
    }
  }
  if (kept === 0) return 'removed_too_much';

  // 1. Backdrop left over. The fill stops at an edge (a jump in colour) or where the backdrop has
  //    drifted out of tolerance (a shadow, a vignette). A kept pixel that differs only slightly
  //    from a removed neighbour is the second kind: more backdrop. From every such pixel, follow
  //    gradual changes through the kept area and count what is reached. This runs on a lightly
  //    smoothed copy, so sensor noise, dithering and banding do not hide a gradual change, and it
  //    allows a larger step than the fill does, so the check errs towards declining.
  const smooth = boxBlur3(lab, width, height);
  const stepSquared = (index: number, other: number): number => {
    const dL = (smooth[index * 3] ?? 0) - (smooth[other * 3] ?? 0);
    const dA = (smooth[index * 3 + 1] ?? 0) - (smooth[other * 3 + 1] ?? 0);
    const dB = (smooth[index * 3 + 2] ?? 0) - (smooth[other * 3 + 2] ?? 0);
    return dL * dL + dA * dA + dB * dB;
  };
  const rawStepSquared = (index: number, other: number): number => {
    const dL = (lab[index * 3] ?? 0) - (lab[other * 3] ?? 0);
    const dA = (lab[index * 3 + 1] ?? 0) - (lab[other * 3 + 1] ?? 0);
    const dB = (lab[index * 3 + 2] ?? 0) - (lab[other * 3 + 2] ?? 0);
    return dL * dL + dA * dA + dB * dB;
  };
  const seedStep = (LEFTOVER_SEED_STEPS * options.gradientStep) ** 2;
  const seedRawStep = (LEFTOVER_SEED_RAW_STEPS * options.gradientStep) ** 2;
  const growStep = (LEFTOVER_GROW_STEPS * options.gradientStep) ** 2;
  const state = new Uint8Array(total); // 1 = left-over backdrop, 2 = labelled as part of a component
  const queue = new Int32Array(kept);
  let head = 0;
  let tail = 0;
  for (let index = 0; index < total; index += 1) {
    if (mask[index] !== 255) continue;
    let seeded = false;
    neighbours(index, (neighbour) => {
      if (seeded || mask[neighbour] !== 0) return;
      // Gradual in the smoothed copy, and no jump in the photo itself: smoothing alone would make
      // the corner of a faint but crisp subject look like a gradual change.
      seeded = stepSquared(index, neighbour) <= seedStep && rawStepSquared(index, neighbour) <= seedRawStep;
    });
    if (seeded) {
      state[index] = 1;
      queue[tail] = index;
      tail += 1;
    }
  }
  while (head < tail) {
    const index = queue[head] ?? 0;
    head += 1;
    neighbours(index, (neighbour) => {
      if (mask[neighbour] !== 255 || state[neighbour] !== 0) return;
      if (stepSquared(neighbour, index) > growStep) return;
      state[neighbour] = 1;
      queue[tail] = neighbour;
      tail += 1;
    });
  }
  if (tail > options.maxLeftoverShare * kept) return 'backdrop_left_over';

  // 2. Fragments: count the separate kept parts, ignoring specks, and note where the real parts are.
  const speck = Math.max(4, Math.round(total * SPECK_FRACTION));
  let parts = 0;
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  for (let start = 0; start < total; start += 1) {
    if (mask[start] !== 255 || state[start] === 2) continue;
    head = 0;
    tail = 0;
    state[start] = 2;
    queue[tail] = start;
    tail += 1;
    while (head < tail) {
      const index = queue[head] ?? 0;
      head += 1;
      neighbours(index, (neighbour) => {
        if (mask[neighbour] !== 255 || state[neighbour] === 2) return;
        state[neighbour] = 2;
        queue[tail] = neighbour;
        tail += 1;
      });
    }
    if (tail < speck) continue;
    parts += 1;
    if (parts > options.maxSubjectParts) return 'subject_fragmented';
    for (let position = 0; position < tail; position += 1) {
      const index = queue[position] ?? 0;
      const x = index % width;
      const y = (index - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (parts === 0) return 'subject_too_thin';

  // 3. Thickness: the largest circle that fits inside the kept area (two-pass chessboard distance
  //    to the nearest removed pixel; the frame does not count as an edge, so a garment cropped by
  //    the photo is not thinner for it), against the extent of the parts found above.
  const distance = new Uint16Array(total);
  const far = 0xffff;
  let inscribed = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (mask[index] !== 255) continue;
      let best = far;
      if (x > 0) best = Math.min(best, distance[index - 1] ?? far);
      if (y > 0) {
        best = Math.min(best, distance[index - width] ?? far);
        if (x > 0) best = Math.min(best, distance[index - width - 1] ?? far);
        if (x < width - 1) best = Math.min(best, distance[index - width + 1] ?? far);
      }
      distance[index] = Math.min(far, best + 1);
    }
  }
  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const index = y * width + x;
      if (mask[index] !== 255) continue;
      let best = distance[index] ?? far;
      if (x < width - 1) best = Math.min(best, (distance[index + 1] ?? far) + 1);
      if (y < height - 1) {
        best = Math.min(best, (distance[index + width] ?? far) + 1);
        if (x < width - 1) best = Math.min(best, (distance[index + width + 1] ?? far) + 1);
        if (x > 0) best = Math.min(best, (distance[index + width - 1] ?? far) + 1);
      }
      distance[index] = best;
      if (best > inscribed) inscribed = best;
    }
  }
  const boxSide = Math.min(maxX - minX + 1, maxY - minY + 1);
  if (inscribed < Math.max(MIN_INSCRIBED_PX, options.minThicknessRatio * boxSide)) return 'subject_too_thin';

  // 4. Position: a subject is in the frame, not only around its edge.
  if (central < options.minCentralShare * kept) return 'subject_off_centre';
  return null;
}

/**
 * Remove a near-uniform background from a photo. Returns a PNG with a transparent background and
 * the photo's auto-oriented dimensions, or `applied: false` with the reason when the photo is not
 * suitable. The input must already be a verified image (see `decodeUpload`).
 */
export async function removeBackground(
  input: Buffer,
  options: MaskOptions = DEFAULT_MASK_OPTIONS,
): Promise<CutoutResult> {
  const metadata = await openUntrusted(input).metadata();
  const { width, height } = metadata.autoOrient;
  if (width * height > CUTOUT_MAX_PIXELS) return { applied: false, reason: 'too_large' };
  if (Math.min(width, height) < CUTOUT_MIN_EDGE_PX) return { applied: false, reason: 'too_small' };

  // Analysis copy: oriented, transparency flattened onto white, plain 8-bit sRGB.
  const work = await openUntrusted(input)
    .autoOrient()
    .flatten({ background: '#ffffff' })
    .resize({ width: WORK_MAX_EDGE_PX, height: WORK_MAX_EDGE_PX, fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (work.info.channels < 3) return { applied: false, reason: 'unsupported_pixels' };

  const result = computeBackgroundMask(
    work.data,
    work.info.width,
    work.info.height,
    work.info.channels,
    options,
  );
  if (!result.applied) return result;

  // Back to full size, with the edge softened by about a pixel. The blur spreads the edge to both
  // sides of the boundary; the linear step then keeps only the inner half of that ramp, so the soft
  // edge lies on the garment and no fringe of backdrop colour is left around it.
  const alpha = await sharp(Buffer.from(result.mask.buffer), {
    raw: { width: work.info.width, height: work.info.height, channels: 1 },
  })
    .resize({ width, height, fit: 'fill', kernel: 'cubic' })
    .blur(0.8)
    .linear(2, -255)
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true });

  const full = await openUntrusted(input)
    .autoOrient()
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixelCount = width * height;
  if (
    full.info.channels !== 4 ||
    full.info.width !== width ||
    full.info.height !== height ||
    alpha.info.channels !== 1 ||
    alpha.data.length !== pixelCount
  ) {
    // An exotic colour model the pipeline did not turn into plain RGBA: leave the photo alone.
    return { applied: false, reason: 'unsupported_pixels' };
  }

  const rgba = full.data;
  for (let i = 0; i < pixelCount; i += 1) {
    const offset = i * 4;
    // Keep transparency the photo already had.
    const value = Math.round(((rgba[offset + 3] ?? 0) * (alpha.data[i] ?? 0)) / 255);
    rgba[offset + 3] = value;
    if (value === 0) {
      // No colour under fully transparent pixels: nothing of the background survives, and it compresses better.
      rgba[offset] = 0;
      rgba[offset + 1] = 0;
      rgba[offset + 2] = 0;
    }
  }

  const png = await sharp(rgba, { raw: { width, height, channels: 4 } })
    .png({ compressionLevel: 6 })
    .toBuffer();
  if (Math.ceil(png.length / 3) * 4 > MAX_IMAGE_BASE64_LENGTH)
    return { applied: false, reason: 'output_too_large' };
  return { applied: true, png, width, height };
}
