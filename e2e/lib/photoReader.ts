/**
 * Reads the synthetic photos of `photos.ts` back: where the subjects are, what colour and which
 * outline. This is the stub AI server's "vision", so its answers follow from the photo a flow
 * picked instead of being canned.
 *
 * It only understands those photos: flat shapes on one flat backdrop colour. Anything else (a busy
 * backdrop, a real photograph) reads as `busy`, with no subjects found.
 */
import sharp from 'sharp';

import type { BoundingBox } from '@/shared/api';
import { NAMED_COLORS } from '@/shared/taxonomy';

import type { GarmentShape } from './photos';

type Rgb = readonly [number, number, number];

export interface NamedColor {
  hex: string;
  name: string;
}

/** One thing found in a photo. */
export interface PhotoSubject {
  /** Where it is, normalised to the photo, origin top left. */
  box: BoundingBox;
  /** A garment outline, or `figure` for a standing person. */
  kind: GarmentShape | 'figure';
  /** Its colour as the nearest of the app's named colours. For a figure, the colour of the top. */
  color: NamedColor;
  /** Only for a figure: the colours of its parts. */
  figure: { head: Rgb; top: NamedColor; bottom: NamedColor } | null;
}

export interface PhotoReading {
  /**
   * `plain`: one flat backdrop colour, subjects (if any) were found. `busy`: no flat backdrop, so
   * nothing could be told apart and `subjects` is empty.
   */
  backdrop: 'plain' | 'busy';
  /** Left to right. Empty for a blank photo and for a busy one. */
  subjects: PhotoSubject[];
  /** Colour in the middle of the photo: the best guess at "what this is a photo of" when busy. */
  center: NamedColor;
}

const WORK_EDGE_PX = 160;
/**
 * Euclidean RGB distance beyond which a pixel is not backdrop. Above JPEG noise, and below the
 * distance from the plain backdrop to a white garment (28). Cream is closer than that and is not seen.
 */
const SUBJECT_DISTANCE = 16;
/** Share of the frame's edge that must be backdrop-coloured for the backdrop to count as plain. */
const MIN_EDGE_UNIFORMITY = 0.8;

const distance = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const median = (values: number[]): number => {
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

function medianColor(pixels: readonly Rgb[]): Rgb {
  return [median(pixels.map((p) => p[0])), median(pixels.map((p) => p[1])), median(pixels.map((p) => p[2]))];
}

const parseHex = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

/** The app's named colour nearest to an RGB value. */
export function nearestNamedColor(rgb: Rgb): NamedColor {
  let best: NamedColor = { hex: '#8A8D91', name: 'Grey' };
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of NAMED_COLORS) {
    const d = distance(rgb, parseHex(candidate.hex));
    if (d < bestDistance) {
      bestDistance = d;
      best = { hex: candidate.hex, name: candidate.name };
    }
  }
  return best;
}

/** The outline a subject's proportions (height over width) point to. */
export function kindForAspect(aspect: number): PhotoSubject['kind'] {
  if (aspect >= 2.4) return 'figure';
  if (aspect >= 1.65) return 'trousers';
  if (aspect >= 1.22) return 'dress';
  if (aspect >= 0.7) return 'tee';
  return 'shoes';
}

/**
 * Finds the subjects of a photo. Accepts any format sharp can decode.
 *
 * @throws when the bytes are not an image.
 */
export async function readPhoto(bytes: Buffer): Promise<PhotoReading> {
  const { data, info } = await sharp(bytes)
    .rotate()
    .resize(WORK_EDGE_PX, WORK_EDGE_PX, { fit: 'inside' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const at = (x: number, y: number): Rgb => {
    const offset = (y * width + x) * channels;
    return [data[offset] ?? 0, data[offset + 1] ?? 0, data[offset + 2] ?? 0];
  };

  const centerPixels: Rgb[] = [];
  for (let y = Math.floor(height * 0.42); y < height * 0.58; y += 1) {
    for (let x = Math.floor(width * 0.42); x < width * 0.58; x += 1) centerPixels.push(at(x, y));
  }
  const center = nearestNamedColor(medianColor(centerPixels));

  const edge: Rgb[] = [];
  for (let x = 0; x < width; x += 1) edge.push(at(x, 0), at(x, 1), at(x, height - 1), at(x, height - 2));
  for (let y = 2; y < height - 2; y += 1) edge.push(at(0, y), at(1, y), at(width - 1, y), at(width - 2, y));
  const backdropColor = medianColor(edge);
  const uniformity =
    edge.filter((pixel) => distance(pixel, backdropColor) <= SUBJECT_DISTANCE).length / edge.length;
  if (uniformity < MIN_EDGE_UNIFORMITY) return { backdrop: 'busy', subjects: [], center };

  const isSubject = (x: number, y: number): boolean => distance(at(x, y), backdropColor) > SUBJECT_DISTANCE;

  // Subjects stand side by side, so columns with nothing in them separate one from the next.
  const minPerColumn = Math.max(2, Math.round(height * 0.015));
  const occupied: boolean[] = [];
  for (let x = 0; x < width; x += 1) {
    let count = 0;
    for (let y = 0; y < height; y += 1) if (isSubject(x, y)) count += 1;
    occupied.push(count >= minPerColumn);
  }
  const runs: { from: number; to: number }[] = [];
  const maxGap = Math.max(1, Math.round(width * 0.02));
  for (let x = 0; x < width; x += 1) {
    if (!occupied[x]) continue;
    const last = runs[runs.length - 1];
    if (last && x - last.to <= maxGap) last.to = x;
    else runs.push({ from: x, to: x });
  }

  const subjects: PhotoSubject[] = [];
  for (const run of runs) {
    if (run.to - run.from + 1 < width * 0.04) continue;
    let top = height;
    let bottom = -1;
    const pixels: Rgb[] = [];
    for (let y = 0; y < height; y += 1) {
      for (let x = run.from; x <= run.to; x += 1) {
        if (!isSubject(x, y)) continue;
        pixels.push(at(x, y));
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
    if (bottom < top) continue;
    const boxWidth = run.to - run.from + 1;
    const boxHeight = bottom - top + 1;
    const kind = kindForAspect(boxHeight / boxWidth);

    // Median colour of a horizontal band of the subject, between two fractions of its height.
    const band = (from: number, to: number): Rgb => {
      const inBand: Rgb[] = [];
      for (let y = Math.floor(top + boxHeight * from); y <= top + boxHeight * to; y += 1) {
        for (let x = run.from; x <= run.to; x += 1) if (isSubject(x, y)) inBand.push(at(x, y));
      }
      return inBand.length > 0 ? medianColor(inBand) : medianColor(pixels);
    };
    const figure =
      kind === 'figure'
        ? {
            head: band(0.02, 0.12),
            top: nearestNamedColor(band(0.24, 0.46)),
            bottom: nearestNamedColor(band(0.6, 0.88)),
          }
        : null;

    subjects.push({
      box: {
        x: run.from / width,
        y: top / height,
        width: boxWidth / width,
        height: boxHeight / height,
      },
      kind,
      color: figure ? figure.top : nearestNamedColor(medianColor(pixels)),
      figure,
    });
  }

  return { backdrop: 'plain', subjects, center };
}
