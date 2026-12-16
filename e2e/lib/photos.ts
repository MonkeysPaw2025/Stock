/**
 * Synthetic photos, and answering the browser's file chooser with them.
 *
 * On the web the app's photo picker and camera are both an `<input type="file">`, so a flow adds
 * a photo by answering the file chooser. The photos here are drawn, not shot: flat garment
 * outlines and a simple figure on a plain or a busy backdrop. They are made to be told apart by
 * code:
 *
 * - On the plain backdrop (an off-white, like a wall or a sheet) the server's real cutout route
 *   removes the background (`applied: true`). On the busy one it declines (`applied: false`). It
 *   also declines white, cream, blush and light grey pieces on the plain backdrop: too little
 *   contrast, exactly as with a real photo.
 * - The stub AI server reads them back (see `photoReader.ts`): it names the colour, recognises the
 *   outline, finds each piece of a flat lay, and answers "nothing usable in this photo" for a
 *   blank one. So the photo a flow picks decides what the stub answers.
 *
 * The outlines are made of horizontal and vertical edges only. A slanted or curved edge is
 * anti-aliased into a soft ramp of colour, which the cutout reads as a shadow and backs away from.
 */
import sharp from 'sharp';

import type { FilePayload, Page } from './pw';

/** A photo ready to hand to a file chooser. */
export type PhotoFile = FilePayload;

/** Garment outlines the stub server can tell apart. */
export type GarmentShape = 'tee' | 'trousers' | 'dress' | 'shoes';

export type Backdrop = 'plain' | 'busy';

/** Handy garment colours, all from the app's named colours. */
export const PHOTO_COLORS = {
  navy: '#1B2A49',
  black: '#111111',
  white: '#FAFAFA',
  red: '#C62828',
  olive: '#6B6B2D',
  camel: '#C19A6B',
  blue: '#2F5DA8',
  burgundy: '#6D1A2D',
  mustard: '#D4A017',
  green: '#2E7D4F',
} as const;

/**
 * Colour of the plain backdrop: an off-white. Every named garment colour except white, cream,
 * blush and light grey is far enough from it for the real cutout to work.
 */
export const PLAIN_BACKDROP = '#EDEBE6';

interface ShapeSpec {
  /** Size of the outline's own coordinate space. */
  width: number;
  height: number;
  path: string;
}

/**
 * Outlines in their own coordinate space. What the stub server reads is the outline's height over
 * its width (shoes 0.4, tee 1, dress 1.45, trousers 1.85), so those are kept far apart.
 */
export const GARMENT_SHAPES: Readonly<Record<GarmentShape, ShapeSpec>> = {
  // A boxy T.
  tee: { width: 100, height: 100, path: 'M4 6 H96 V38 H76 V96 H24 V38 H4 Z' },
  // Two legs under a waistband.
  trousers: { width: 100, height: 170, path: 'M6 4 H94 V166 H58 V44 H42 V166 H6 Z' },
  // A narrow bodice over a wide skirt.
  dress: { width: 100, height: 136, path: 'M30 4 H70 V50 H94 V132 H6 V50 H30 Z' },
  // A low boot seen from the side.
  shoes: { width: 100, height: 46, path: 'M4 4 H40 V22 H96 V42 H4 Z' },
};

/** Deterministic pseudo-random numbers in [0, 1) (mulberry32), so photos are the same on every run. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** SVG for the backdrop: one flat colour, or a patchwork of unrelated colours with stripes over it. */
function backdropSvg(width: number, height: number, backdrop: Backdrop, seed: number): string {
  if (backdrop === 'plain') return `<rect width="${width}" height="${height}" fill="${PLAIN_BACKDROP}"/>`;
  const next = random(seed);
  const cell = Math.max(24, Math.round(Math.min(width, height) / 9));
  const parts: string[] = [`<rect width="${width}" height="${height}" fill="#7A8B6F"/>`];
  for (let y = 0; y < height; y += cell) {
    for (let x = 0; x < width; x += cell) {
      const channel = (): number => 40 + Math.floor(next() * 190);
      parts.push(
        `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="rgb(${channel()},${channel()},${channel()})"/>`,
      );
    }
  }
  for (let x = -height; x < width; x += cell * 2) {
    parts.push(
      `<line x1="${x}" y1="0" x2="${x + height}" y2="${height}" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="${Math.round(cell / 5)}"/>`,
    );
  }
  return parts.join('');
}

interface Placement {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The largest box of the outline's proportions that fits inside `area`, centred in it. */
function fit(spec: { width: number; height: number }, area: Placement): Placement {
  const scale = Math.min(area.width / spec.width, area.height / spec.height);
  const width = spec.width * scale;
  const height = spec.height * scale;
  return { x: area.x + (area.width - width) / 2, y: area.y + (area.height - height) / 2, width, height };
}

function outlineSvg(spec: ShapeSpec, color: string, box: Placement): string {
  const scale = box.width / spec.width;
  return `<path transform="translate(${box.x.toFixed(2)} ${box.y.toFixed(2)}) scale(${scale.toFixed(4)})" d="${spec.path}" fill="${color}"/>`;
}

const shapeSvg = (shape: GarmentShape, color: string, box: Placement): string =>
  outlineSvg(GARMENT_SHAPES[shape], color, box);

async function render(
  width: number,
  height: number,
  body: string,
  format: 'jpeg' | 'png' | 'cutout',
  name: string,
): Promise<PhotoFile> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
  const drawn = sharp(Buffer.from(svg));
  const buffer =
    format === 'cutout'
      ? await drawn.png().toBuffer()
      : format === 'png'
        ? await drawn.flatten({ background: '#FFFFFF' }).png().toBuffer()
        : await drawn.flatten({ background: '#FFFFFF' }).jpeg({ quality: 88 }).toBuffer();
  return {
    name: `${name}.${format === 'jpeg' ? 'jpg' : 'png'}`,
    mimeType: format === 'jpeg' ? 'image/jpeg' : 'image/png',
    buffer,
  };
}

export interface PhotoOptions {
  backdrop?: Backdrop;
  /** Pixel size. Defaults suit the kind of photo (portrait for one garment, landscape for a flat lay). */
  width?: number;
  height?: number;
  format?: 'jpeg' | 'png';
  /** File name without extension. */
  name?: string;
}

/** One garment, centred, the way a product photo or a photo of something laid on a bed looks. */
export function garmentPhoto(
  options: PhotoOptions & { shape?: GarmentShape; color?: string } = {},
): Promise<PhotoFile> {
  const { shape = 'tee', color = PHOTO_COLORS.navy, backdrop = 'plain', width = 720, height = 960 } = options;
  const box = fit(GARMENT_SHAPES[shape], {
    x: width * 0.16,
    y: height * 0.14,
    width: width * 0.68,
    height: height * 0.72,
  });
  return render(
    width,
    height,
    backdropSvg(width, height, backdrop, 11) + shapeSvg(shape, color, box),
    options.format ?? 'jpeg',
    options.name ?? `${shape}-${color.replace('#', '').toLowerCase()}-${backdrop}`,
  );
}

/**
 * Softer outlines for photos that never go through the cutout: these may have slanted and curved
 * edges, so they look more like the garment.
 */
const CUTOUT_SHAPES: Readonly<Record<GarmentShape, ShapeSpec>> = {
  tee: {
    width: 100,
    height: 100,
    path: 'M30 8 L42 4 Q50 13 58 4 L70 8 L97 27 L85 45 L72 37 L72 97 L28 97 L28 37 L15 45 L3 27 Z',
  },
  trousers: { width: 100, height: 190, path: 'M8 2 L92 2 L98 188 L60 188 L50 62 L40 188 L2 188 Z' },
  dress: {
    width: 100,
    height: 145,
    path: 'M36 2 L44 2 Q50 12 56 2 L64 2 L70 34 L62 50 L96 143 L4 143 L38 50 L30 34 Z',
  },
  shoes: { width: 100, height: 50, path: 'M4 14 L34 10 L52 26 L84 30 Q98 34 96 44 L96 49 L4 49 Z' },
};

/**
 * One garment on a transparent background, as a photo looks once its background has been removed.
 * This is what seeded wardrobe photos are (`buildSeed({ photos })`). Always a PNG.
 */
export function cutoutPhoto(
  options: { shape?: GarmentShape; color?: string; width?: number; height?: number; name?: string } = {},
): Promise<PhotoFile> {
  const { shape = 'tee', color = PHOTO_COLORS.navy, width = 480, height = 600 } = options;
  const spec = CUTOUT_SHAPES[shape];
  const box = fit(spec, { x: width * 0.1, y: height * 0.1, width: width * 0.8, height: height * 0.8 });
  return render(
    width,
    height,
    outlineSvg(spec, color, box),
    'cutout',
    options.name ?? `${shape}-${color.replace('#', '').toLowerCase()}-cutout`,
  );
}

/** Several garments side by side on one backdrop. The stub server finds each of them. Two to four pieces. */
export function flatLayPhoto(
  pieces: readonly { shape: GarmentShape; color: string }[],
  options: PhotoOptions = {},
): Promise<PhotoFile> {
  if (pieces.length < 2 || pieces.length > 4) throw new Error('A flat lay has two to four pieces.');
  const { backdrop = 'plain', width = 1200, height = 800 } = options;
  const column = width / pieces.length;
  const shapes = pieces.map((piece, index) =>
    shapeSvg(
      piece.shape,
      piece.color,
      fit(GARMENT_SHAPES[piece.shape], {
        x: column * index + column * 0.16,
        y: height * 0.14,
        width: column * 0.68,
        height: height * 0.72,
      }),
    ),
  );
  return render(
    width,
    height,
    backdropSvg(width, height, backdrop, 23) + shapes.join(''),
    options.format ?? 'jpeg',
    options.name ?? `flat-lay-${pieces.length}-${backdrop}`,
  );
}

/**
 * A standing figure: head, top, trousers, shoes. Stands in for a selfie or a mirror photo in the
 * outfit check, the outfit battle and the colour analysis.
 */
export function personPhoto(
  options: PhotoOptions & { top?: string; bottom?: string; skin?: string } = {},
): Promise<PhotoFile> {
  const {
    top = PHOTO_COLORS.navy,
    bottom = PHOTO_COLORS.camel,
    skin = '#C8956D',
    backdrop = 'plain',
    width = 720,
    height = 960,
  } = options;
  // Drawn in a 100 x 300 space: tall and narrow, which is how the stub tells a figure from a garment.
  const box = fit(
    { width: 100, height: 300 },
    { x: width * 0.2, y: height * 0.05, width: width * 0.6, height: height * 0.9 },
  );
  const scale = box.width / 100;
  const figure =
    `<g transform="translate(${box.x.toFixed(2)} ${box.y.toFixed(2)}) scale(${scale.toFixed(4)})">` +
    `<circle cx="50" cy="24" r="22" fill="${skin}"/>` +
    `<rect x="42" y="42" width="16" height="14" fill="${skin}"/>` +
    `<path d="M4 54 H96 V124 H78 V160 H22 V124 H4 Z" fill="${top}"/>` +
    `<path d="M22 158 H78 V284 H56 V192 H44 V284 H22 Z" fill="${bottom}"/>` +
    `<path d="M12 282 H44 V298 H12 Z M56 282 H88 V298 H56 Z" fill="#26262B"/>` +
    `</g>`;
  return render(
    width,
    height,
    backdropSvg(width, height, backdrop, 37) + figure,
    options.format ?? 'jpeg',
    options.name ?? `person-${top.replace('#', '').toLowerCase()}-${backdrop}`,
  );
}

/** A backdrop with nothing on it. The stub server answers that the photo shows nothing usable. */
export function blankPhoto(options: PhotoOptions = {}): Promise<PhotoFile> {
  const { backdrop = 'plain', width = 720, height = 960 } = options;
  return render(
    width,
    height,
    backdropSvg(width, height, backdrop, 53),
    options.format ?? 'jpeg',
    options.name ?? `blank-${backdrop}`,
  );
}

/** A file that claims to be a photo and is not one, for the "could not read that image" state. */
export function brokenPhoto(name = 'broken'): PhotoFile {
  return { name: `${name}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from('this is not an image at all') };
}

// ---------------------------------------------------------------------------------------------
// The file chooser
// ---------------------------------------------------------------------------------------------

/**
 * Does whatever opens the photo picker and answers it with `files`.
 *
 * @param open Triggers the picker, typically a click: `() => page.getByTestId('add-photo').click()`.
 */
export async function chooseFiles(
  page: Page,
  open: () => Promise<unknown>,
  files: PhotoFile | readonly PhotoFile[],
): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), open()]);
  const list = Array.isArray(files) ? (files as readonly PhotoFile[]) : [files as PhotoFile];
  if (list.length > 1 && !chooser.isMultiple()) {
    throw new Error(`The picker takes one file, but ${list.length} were given.`);
  }
  await chooser.setFiles(list);
}

/** Does whatever opens the photo picker, then closes it without choosing, as the user would with Cancel. */
export async function cancelFileChooser(page: Page, open: () => Promise<unknown>): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), open()]);
  // A real cancel fires `cancel` on the input; that is the only thing the picker listens for.
  await chooser.element().dispatchEvent('cancel');
}
