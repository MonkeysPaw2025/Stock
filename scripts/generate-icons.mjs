// Renders the app icon set from one inline SVG mark.
// Usage: node scripts/generate-icons.mjs
//
// The mark is two half-discs, one above the other and offset sideways: a top and a bottom laid
// out as a flat-lay, which together read as a loose "S". Paper and clay on ink, the same three
// colours as `src/theme/tokens.ts` (dark text, light text and the accent).
//
// Outputs, all in assets/images (paths are what app.json points at):
//   icon.png                     1024x1024  opaque     iOS icon, and the default icon
//   android-icon-foreground.png  1024x1024  alpha      adaptive icon foreground (mark in the safe zone)
//   android-icon-background.png  1024x1024  opaque     adaptive icon background (flat ink)
//   android-icon-monochrome.png  1024x1024  alpha      themed icon: one colour, Android tints it
//   splash-icon.png               720x516   alpha      splash mark, cropped tight so `imageWidth` is the mark's width
//   favicon.png                    96x96    alpha      rounded ink tile for browser tabs
import { Buffer } from 'node:buffer';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

const INK = '#16161A';
const PAPER = '#F3F3F0';
const CLAY = '#C2502F';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'images');

// Proportions of the mark, as fractions of the size of the box it is drawn for.
const RADIUS = 0.205;
const OFFSET = RADIUS / 2; // each half-disc is pushed this far from the centre line
const GAP = 0.03; // between the two flat edges
/** Width and height of the mark itself, as fractions of its box. */
const MARK_WIDTH = 2 * RADIUS + 2 * OFFSET;
const MARK_HEIGHT = 2 * RADIUS + GAP;

const n = (value) => Number(value.toFixed(2));

/**
 * The mark, centred on (cx, cy) and drawn for a box `size` across.
 * @param {{ cx: number, cy: number, size: number, top: string, bottom: string }} options
 */
function mark({ cx, cy, size, top, bottom }) {
  const r = RADIUS * size;
  const dx = OFFSET * size;
  const dy = (GAP * size) / 2;
  // Upper half-disc: dome up, pushed left. Lower half-disc: dome down, pushed right.
  const upper = `M${n(cx - dx - r)} ${n(cy - dy)} A${n(r)} ${n(r)} 0 0 1 ${n(cx - dx + r)} ${n(cy - dy)} Z`;
  const lower = `M${n(cx + dx - r)} ${n(cy + dy)} A${n(r)} ${n(r)} 0 0 0 ${n(cx + dx + r)} ${n(cy + dy)} Z`;
  return `<path d="${upper}" fill="${top}"/><path d="${lower}" fill="${bottom}"/>`;
}

const svg = (width, height, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;

const FULL = 1024;

/** @type {{ file: string, svg: string, opaque: boolean }[]} */
const targets = [
  {
    file: 'icon.png',
    opaque: true,
    svg: svg(
      FULL,
      FULL,
      `<rect width="${FULL}" height="${FULL}" fill="${INK}"/>` +
        mark({ cx: FULL / 2, cy: FULL / 2, size: FULL, top: PAPER, bottom: CLAY }),
    ),
  },
  {
    // Launchers crop the foreground to a circle or squircle about 61% of the canvas across, so
    // the mark is drawn smaller here to stay inside it.
    file: 'android-icon-foreground.png',
    opaque: false,
    svg: svg(FULL, FULL, mark({ cx: FULL / 2, cy: FULL / 2, size: FULL * 0.7, top: PAPER, bottom: CLAY })),
  },
  {
    file: 'android-icon-background.png',
    opaque: true,
    svg: svg(FULL, FULL, `<rect width="${FULL}" height="${FULL}" fill="${INK}"/>`),
  },
  {
    // Only the alpha channel matters: Android recolours the shape to match the wallpaper.
    file: 'android-icon-monochrome.png',
    opaque: false,
    svg: svg(FULL, FULL, mark({ cx: FULL / 2, cy: FULL / 2, size: FULL * 0.7, top: '#FFFFFF', bottom: '#FFFFFF' })),
  },
  (() => {
    const width = 720;
    const size = (width * 0.94) / MARK_WIDTH;
    const height = Math.ceil((MARK_HEIGHT * size) / 0.94 / 2) * 2;
    return {
      file: 'splash-icon.png',
      opaque: false,
      svg: svg(width, height, mark({ cx: width / 2, cy: height / 2, size, top: PAPER, bottom: CLAY })),
    };
  })(),
  {
    file: 'favicon.png',
    opaque: false,
    // Drawn at 4x and scaled down by sharp for clean edges.
    svg: svg(
      384,
      384,
      `<rect width="384" height="384" rx="84" fill="${INK}"/>` +
        mark({ cx: 192, cy: 192, size: 384 * 1.12, top: PAPER, bottom: CLAY }),
    ),
    resize: 96,
  },
];

await mkdir(OUT_DIR, { recursive: true });

for (const target of targets) {
  let image = sharp(Buffer.from(target.svg));
  if ('resize' in target && typeof target.resize === 'number') image = image.resize(target.resize, target.resize);
  // App stores reject icons with an alpha channel, so opaque targets drop it entirely.
  if (target.opaque) image = image.flatten({ background: INK }).removeAlpha();
  const out = join(OUT_DIR, target.file);
  const info = await image.png({ compressionLevel: 9 }).toFile(out);
  console.log(`${target.file}  ${info.width}x${info.height}  ${info.channels === 4 ? 'alpha' : 'opaque'}  ${info.size} bytes`);
}
