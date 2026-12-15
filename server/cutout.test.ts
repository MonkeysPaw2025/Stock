import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import {
  CUTOUT_MAX_PIXELS,
  CUTOUT_MIN_EDGE_PX,
  DEFAULT_MASK_OPTIONS,
  computeBackgroundMask,
  removeBackground,
  rgbToOklab,
} from './cutout';
import { noiseBytes, noisePhoto, productPhoto } from './testSupport';

/** Decode a cutout result to RGBA and return a pixel reader. */
async function rgbaReader(
  png: Buffer,
): Promise<{ width: number; height: number; at: (x: number, y: number) => number[] }> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect(info.channels).toBe(4);
  return {
    width: info.width,
    height: info.height,
    at: (x, y) => Array.from(data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)),
  };
}

/** A solid RGB canvas with one filled rectangle, as raw pixels. */
function canvas(
  width: number,
  height: number,
  background: readonly [number, number, number],
  rectangle?: { x0: number; y0: number; x1: number; y1: number; color: readonly [number, number, number] },
): Uint8Array {
  const pixels = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inside =
        rectangle !== undefined &&
        x >= rectangle.x0 &&
        x < rectangle.x1 &&
        y >= rectangle.y0 &&
        y < rectangle.y1;
      pixels.set(inside ? rectangle.color : background, (y * width + x) * 3);
    }
  }
  return pixels;
}

type Rgb = readonly [number, number, number];

/** An RGB canvas painted pixel by pixel. */
function paint(width: number, height: number, colorAt: (x: number, y: number) => Rgb): Uint8Array {
  const pixels = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) pixels.set(colorAt(x, y), (y * width + x) * 3);
  }
  return pixels;
}

const inRect = (x: number, y: number, x0: number, y0: number, x1: number, y1: number): boolean =>
  x >= x0 && x < x1 && y >= y0 && y < y1;

/**
 * How dark a soft drop shadow is at a pixel, 0 to 1: the subject rectangle shifted down and to the
 * right, with an edge that fades over `feather` pixels.
 */
function shadowAt(
  x: number,
  y: number,
  rect: { x0: number; y0: number; x1: number; y1: number },
  offset: number,
  feather: number,
): number {
  const dx = Math.max(rect.x0 + offset - x, 0, x - (rect.x1 + offset - 1));
  const dy = Math.max(rect.y0 + offset - y, 0, y - (rect.y1 + offset - 1));
  return Math.max(0, 1 - Math.hypot(dx, dy) / feather);
}

const grey = (value: number): Rgb => [value, value, value];

describe('rgbToOklab', () => {
  it('maps black, white and a grey to the expected lightness with no chroma', () => {
    const lab = rgbToOklab(Uint8Array.from([0, 0, 0, 255, 255, 255, 119, 119, 119]), 3, 3);
    expect(lab[0]).toBeCloseTo(0, 3);
    expect(lab[3]).toBeCloseTo(1, 3);
    expect(lab[6]).toBeCloseTo(0.57, 1);
    for (const index of [1, 2, 4, 5, 7, 8]) expect(lab[index]).toBeCloseTo(0, 3);
  });

  it('skips the alpha channel of RGBA input', () => {
    const rgb = rgbToOklab(Uint8Array.from([200, 30, 30]), 1, 3);
    const rgba = rgbToOklab(Uint8Array.from([200, 30, 30, 0]), 1, 4);
    expect(Array.from(rgba)).toEqual(Array.from(rgb));
  });
});

describe('computeBackgroundMask', () => {
  it('clears the background around a subject and keeps the subject', () => {
    const width = 40;
    const height = 30;
    const result = computeBackgroundMask(
      canvas(width, height, [240, 240, 236], { x0: 12, y0: 8, x1: 28, y1: 22, color: [27, 42, 73] }),
      width,
      height,
      3,
    );
    expect(result.applied).toBe(true);
    if (!result.applied) return;
    const at = (x: number, y: number): number | undefined => result.mask[y * width + x];
    expect([at(0, 0), at(39, 0), at(0, 29), at(39, 29), at(11, 15), at(28, 15)]).toEqual([0, 0, 0, 0, 0, 0]);
    expect([at(12, 8), at(27, 21), at(20, 15)]).toEqual([255, 255, 255]);
    expect(result.removedFraction).toBeCloseTo(1 - (16 * 14) / (width * height), 5);
  });

  it('leaves background that the subject encloses, because it is not connected to the border', () => {
    const width = 40;
    const height = 40;
    const pixels = canvas(width, height, [250, 250, 250], {
      x0: 8,
      y0: 8,
      x1: 32,
      y1: 32,
      color: [20, 20, 20],
    });
    // Punch a background-coloured hole in the middle of the subject.
    for (let y = 16; y < 24; y += 1)
      for (let x = 16; x < 24; x += 1) pixels.set([250, 250, 250], (y * width + x) * 3);
    const result = computeBackgroundMask(pixels, width, height, 3);
    expect(result.applied).toBe(true);
    if (!result.applied) return;
    expect(result.mask[20 * width + 20]).toBe(255);
    expect(result.mask[2 * width + 2]).toBe(0);
  });

  it('follows a gentle lighting gradient across the backdrop', () => {
    const width = 80;
    const height = 60;
    const pixels = new Uint8Array(width * height * 3);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        // A backdrop that darkens smoothly towards the centre, as under a soft shadow.
        const distance = Math.hypot(x - width / 2, y - height / 2) / Math.hypot(width / 2, height / 2);
        const shade = Math.round(228 + 20 * distance);
        const inside = x >= 30 && x < 50 && y >= 20 && y < 40;
        pixels.set(inside ? [150, 30, 40] : [shade, shade, shade], (y * width + x) * 3);
      }
    }
    const result = computeBackgroundMask(pixels, width, height, 3);
    expect(result.applied).toBe(true);
    if (!result.applied) return;
    // Right next to the subject the backdrop is at its darkest, and still removed.
    expect(result.mask[30 * width + 28]).toBe(0);
    expect(result.mask[30 * width + 40]).toBe(255);
  });

  it('declines when the border is not one colour', () => {
    const width = 40;
    const height = 30;
    expect(
      computeBackgroundMask(Uint8Array.from(noiseBytes(width * height * 3, 9)), width, height, 3),
    ).toEqual({
      applied: false,
      reason: 'border_not_uniform',
    });

    // Two-tone backdrop: left half white, right half black.
    const split = canvas(width, height, [255, 255, 255], { x0: 20, y0: 0, x1: 40, y1: 30, color: [0, 0, 0] });
    expect(computeBackgroundMask(split, width, height, 3)).toEqual({
      applied: false,
      reason: 'border_not_uniform',
    });
  });

  it('declines when it would erase almost everything', () => {
    expect(computeBackgroundMask(canvas(40, 30, [200, 200, 200]), 40, 30, 3)).toEqual({
      applied: false,
      reason: 'removed_too_much',
    });
    // A subject the same colour as the backdrop cannot be told apart from it.
    const camouflaged = canvas(40, 30, [200, 200, 200], {
      x0: 10,
      y0: 10,
      x1: 30,
      y1: 20,
      color: [203, 203, 203],
    });
    expect(computeBackgroundMask(camouflaged, 40, 30, 3)).toEqual({
      applied: false,
      reason: 'removed_too_much',
    });
  });

  it('declines when it would erase almost nothing', () => {
    // A thin uniform frame around a subject that fills the photo.
    const framed = canvas(100, 100, [245, 245, 245], { x0: 1, y0: 1, x1: 99, y1: 99, color: [30, 60, 120] });
    expect(computeBackgroundMask(framed, 100, 100, 3)).toEqual({
      applied: false,
      reason: 'removed_too_little',
    });
  });

  it('declines on images too small to judge and on short buffers', () => {
    expect(computeBackgroundMask(new Uint8Array(4 * 4 * 3), 4, 4, 3)).toEqual({
      applied: false,
      reason: 'too_small',
    });
    expect(computeBackgroundMask(new Uint8Array(10), 40, 30, 3)).toEqual({
      applied: false,
      reason: 'too_small',
    });
  });

  it('is controlled by its thresholds', () => {
    const subtle = canvas(40, 30, [200, 200, 200], { x0: 10, y0: 8, x1: 30, y1: 22, color: [170, 170, 170] });
    // With a wide tolerance the grey subject counts as background and everything goes.
    expect(
      computeBackgroundMask(subtle, 40, 30, 3, {
        ...DEFAULT_MASK_OPTIONS,
        tolerance: 0.2,
        softTolerance: 0.2,
      }),
    ).toEqual({
      applied: false,
      reason: 'removed_too_much',
    });
    expect(computeBackgroundMask(subtle, 40, 30, 3).applied).toBe(true);
  });
});

describe('computeBackgroundMask, when what is left is not a subject', () => {
  const width = 160;
  const height = 200;
  const shirt = { x0: 50, y0: 50, x1: 110, y1: 150 };
  const onShirt = (x: number, y: number): boolean => inRect(x, y, shirt.x0, shirt.y0, shirt.x1, shirt.y1);

  it('keeps a contrasting subject whole when it casts a soft shadow', () => {
    const pixels = paint(width, height, (x, y) =>
      onShirt(x, y) ? [27, 42, 73] : grey(Math.round(236 * (1 - 0.3 * shadowAt(x, y, shirt, 8, 12)))),
    );
    const result = computeBackgroundMask(pixels, width, height, 3);
    expect(result.applied).toBe(true);
    if (!result.applied) return;
    // Every pixel of the subject is kept, and the backdrop away from the shadow is gone.
    for (let y = shirt.y0; y < shirt.y1; y += 1) {
      for (let x = shirt.x0; x < shirt.x1; x += 1) expect(result.mask[y * width + x]).toBe(255);
    }
    expect([result.mask[0], result.mask[width * height - 1], result.mask[100 * width + 20]]).toEqual([
      0, 0, 0,
    ]);
  });

  it('declines a white garment on a white wall: only its shadow would be left', () => {
    // The garment is within tolerance of the wall, so the fill runs straight through it. Its drop
    // shadow is not, and used to come back as the "subject" with the garment erased.
    const pixels = paint(width, height, (x, y) =>
      onShirt(x, y) ? grey(250) : grey(Math.round(252 * (1 - 0.35 * shadowAt(x, y, shirt, 8, 14)))),
    );
    expect(computeBackgroundMask(pixels, width, height, 3)).toEqual({
      applied: false,
      reason: 'backdrop_left_over',
    });
  });

  it('declines when the lit middle of a vignetted wall is what would be kept', () => {
    // The wall is darker towards the frame and the garment has the tone of the wall at the frame,
    // so the border colour matches the garment better than it matches the wall behind it.
    const pixels = paint(width, height, (x, y) => {
      if (inRect(x, y, 30, 60, 130, 90) || inRect(x, y, 60, 60, 100, 160)) return grey(203);
      const distance = Math.hypot(x / width - 0.5, y / height - 0.5);
      return grey(Math.round(250 - 160 * distance * distance));
    });
    expect(computeBackgroundMask(pixels, width, height, 3)).toEqual({
      applied: false,
      reason: 'backdrop_left_over',
    });
  });

  it('declines an outline with no body', () => {
    // A hard-edged shadow line along two sides of a garment that matched the backdrop.
    const pixels = paint(width, height, (x, y) =>
      inRect(x, y, 106, 50, 110, 150) || inRect(x, y, 50, 146, 110, 150) ? grey(150) : grey(250),
    );
    expect(computeBackgroundMask(pixels, width, height, 3)).toEqual({
      applied: false,
      reason: 'subject_too_thin',
    });
  });

  it('declines a subject left in pieces', () => {
    // The dark stripes of a striped top whose light stripes matched the backdrop.
    const stripes = paint(width, height, (x, y) =>
      inRect(x, y, 40, 30, 120, 174) && Math.floor((y - 30) / 8) % 2 === 0 ? [27, 42, 73] : grey(250),
    );
    expect(computeBackgroundMask(stripes, width, height, 3).applied).toBe(false);

    // Twelve separate blocks, each solid enough on its own.
    const blocks = paint(width, height, (x, y) =>
      x >= 20 && x < 140 && y >= 30 && y < 170 && (x - 20) % 40 < 24 && (y - 30) % 36 < 24
        ? [27, 42, 73]
        : grey(250),
    );
    expect(computeBackgroundMask(blocks, width, height, 3)).toEqual({
      applied: false,
      reason: 'subject_fragmented',
    });
  });

  it('declines when the garment covers the border and the wall shows only in the corners', () => {
    // The border is mostly garment, so the garment is taken for the backdrop and the corners of
    // wall would be kept instead.
    const pixels = paint(width, height, (x, y) =>
      (x < 30 || x >= 130) && y < 40 ? grey(240) : [27, 42, 73],
    );
    expect(computeBackgroundMask(pixels, width, height, 3)).toEqual({
      applied: false,
      reason: 'subject_off_centre',
    });
  });

  it('still cuts out ordinary shapes: a pair, a garment cropped by the frame, a narrow strap', () => {
    const pair = paint(width, height, (x, y) =>
      inRect(x, y, 20, 80, 70, 120) || inRect(x, y, 90, 80, 140, 120) ? [107, 66, 38] : grey(236),
    );
    const cropped = paint(width, height, (x, y) =>
      inRect(x, y, 50, 70, 110, height) ? [46, 125, 79] : grey(236),
    );
    const strap = paint(width, height, (x, y) => (inRect(x, y, 12, 94, 148, 106) ? [60, 40, 25] : grey(236)));
    for (const pixels of [pair, cropped, strap]) {
      expect(computeBackgroundMask(pixels, width, height, 3).applied).toBe(true);
    }
  });

  it('does not let a stray speck far from a narrow subject make it look thin', () => {
    // A strap across the frame, and three off-colour pixels in a far corner (dust, a sensor fault).
    const pixels = paint(width, height, (x, y) => {
      if (inRect(x, y, 12, 94, 148, 106)) return [60, 40, 25];
      return inRect(x, y, 150, 6, 153, 7) ? [40, 40, 40] : grey(236);
    });
    const result = computeBackgroundMask(pixels, width, height, 3);
    expect(result.applied).toBe(true);
  });

  it('exposes each check as a threshold', () => {
    const pixels = paint(width, height, (x, y) =>
      onShirt(x, y) ? [27, 42, 73] : grey(Math.round(236 * (1 - 0.3 * shadowAt(x, y, shirt, 8, 12)))),
    );
    const withOptions = (overrides: Partial<typeof DEFAULT_MASK_OPTIONS>) =>
      computeBackgroundMask(pixels, width, height, 3, { ...DEFAULT_MASK_OPTIONS, ...overrides });
    expect(withOptions({ maxLeftoverShare: 0 })).toEqual({ applied: false, reason: 'backdrop_left_over' });
    expect(withOptions({ minThicknessRatio: 0.9 })).toEqual({ applied: false, reason: 'subject_too_thin' });
    expect(withOptions({ maxSubjectParts: 0 })).toEqual({ applied: false, reason: 'subject_fragmented' });
    expect(withOptions({ minCentralShare: 1.1 })).toEqual({ applied: false, reason: 'subject_off_centre' });
  });
});

describe('removeBackground', () => {
  it('makes the backdrop transparent and keeps the subject opaque, at the same dimensions', async () => {
    const result = await removeBackground(await productPhoto({ width: 200, height: 160 }));
    expect(result.applied).toBe(true);
    if (!result.applied) return;

    const metadata = await sharp(result.png).metadata();
    expect(metadata).toMatchObject({ format: 'png', width: 200, height: 160, hasAlpha: true });

    const image = await rgbaReader(result.png);
    for (const [x, y] of [
      [0, 0],
      [199, 0],
      [0, 159],
      [199, 159],
      [100, 5],
    ] as const) {
      expect(image.at(x, y), `corner ${x},${y}`).toEqual([0, 0, 0, 0]);
    }
    // The subject spans x 60..139, y 40..119.
    expect(image.at(100, 80)).toEqual([27, 42, 73, 255]);
    expect(image.at(70, 50)[3]).toBe(255);
    expect(image.at(130, 110)[3]).toBe(255);
  });

  it('softens the edge by about a pixel: partial alpha right at the boundary, hard values just beyond', async () => {
    const result = await removeBackground(await productPhoto({ width: 200, height: 160 }));
    expect(result.applied).toBe(true);
    if (!result.applied) return;
    const image = await rgbaReader(result.png);
    const alphaAcrossLeftEdge = [54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65].map(
      (x) => image.at(x, 80)[3] ?? -1,
    );
    expect(alphaAcrossLeftEdge.slice(0, 2)).toEqual([0, 0]);
    expect(alphaAcrossLeftEdge.slice(-2)).toEqual([255, 255]);
    const partial = alphaAcrossLeftEdge.filter((alpha) => alpha > 0 && alpha < 255);
    expect(partial.length).toBeGreaterThanOrEqual(1);
    expect(partial.length).toBeLessThanOrEqual(6);
    // Monotonic: alpha only rises moving into the subject.
    expect([...alphaAcrossLeftEdge].sort((a, b) => a - b)).toEqual(alphaAcrossLeftEdge);
  });

  it('works on a JPEG, whose backdrop is never perfectly flat', async () => {
    const jpeg = await sharp(await productPhoto({ width: 400, height: 300 }))
      .jpeg({ quality: 70 })
      .toBuffer();
    const result = await removeBackground(jpeg);
    expect(result.applied).toBe(true);
    if (!result.applied) return;
    const image = await rgbaReader(result.png);
    expect(image.at(3, 3)[3]).toBe(0);
    expect(image.at(396, 296)[3]).toBe(0);
    expect(image.at(200, 150)[3]).toBe(255);
  });

  it('returns applied false for a busy background', async () => {
    expect(await removeBackground(await noisePhoto())).toEqual({
      applied: false,
      reason: 'border_not_uniform',
    });
  });

  it('returns applied false when there is nothing but backdrop', async () => {
    const blank = await sharp({ create: { width: 120, height: 90, channels: 3, background: '#eeeeee' } })
      .png()
      .toBuffer();
    expect(await removeBackground(blank)).toEqual({ applied: false, reason: 'removed_too_much' });
  });

  it('uses the oriented dimensions of a rotated photo', async () => {
    const rotated = await sharp(await productPhoto({ width: 200, height: 120 }))
      .jpeg({ quality: 90 })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const result = await removeBackground(rotated);
    expect(result).toMatchObject({ applied: true, width: 120, height: 200 });
  });

  it('computes the mask on a bounded working copy and scales it back up', async () => {
    const result = await removeBackground(await productPhoto({ width: 1600, height: 1200 }));
    expect(result).toMatchObject({ applied: true, width: 1600, height: 1200 });
    if (!result.applied) return;
    const image = await rgbaReader(result.png);
    expect(image.at(2, 2)[3]).toBe(0);
    expect(image.at(800, 600)).toEqual([27, 42, 73, 255]);
    // Within a few pixels of the true edge (x = 480) despite the 1024 px working copy.
    expect(image.at(470, 600)[3]).toBe(0);
    expect(image.at(490, 600)[3]).toBe(255);
  });

  it('declines photos too large to cut out within the time and memory budget', async () => {
    const side = Math.ceil(Math.sqrt(CUTOUT_MAX_PIXELS)) + 40;
    const huge = await sharp({ create: { width: side, height: side, channels: 3, background: '#ffffff' } })
      .png()
      .toBuffer();
    expect(await removeBackground(huge)).toEqual({ applied: false, reason: 'too_large' });
  });

  it('keeps transparency a PNG already had', async () => {
    // Left half fully transparent, right half an opaque backdrop with a subject.
    const base = await sharp(await productPhoto({ width: 200, height: 160 }))
      .ensureAlpha()
      .raw()
      .toBuffer();
    for (let y = 0; y < 160; y += 1) for (let x = 0; x < 40; x += 1) base[(y * 200 + x) * 4 + 3] = 0;
    const input = await sharp(base, { raw: { width: 200, height: 160, channels: 4 } })
      .png()
      .toBuffer();
    const result = await removeBackground(input);
    expect(result.applied).toBe(true);
    if (!result.applied) return;
    const image = await rgbaReader(result.png);
    expect(image.at(10, 80)[3]).toBe(0);
    expect(image.at(100, 80)[3]).toBe(255);
  });

  it('handles a greyscale photo', async () => {
    const greyscale = await sharp(await productPhoto({ width: 200, height: 160 }))
      .greyscale()
      .png()
      .toBuffer();
    const result = await removeBackground(greyscale);
    expect(result).toMatchObject({ applied: true, width: 200, height: 160 });
  });

  it('declines thumbnails, where softening the edge would eat the subject', async () => {
    // 8 x 8 with a 2 x 2 subject used to come back "applied" with the subject fully transparent.
    for (const [width, height] of [
      [8, 8],
      [12, 12],
      [CUTOUT_MIN_EDGE_PX - 1, 200],
    ] as const) {
      const tiny = await sharp(
        Buffer.from(
          paint(width, height, (x, y) =>
            Math.abs(x - width / 2) < width / 6 && Math.abs(y - height / 2) < height / 6
              ? [200, 30, 30]
              : grey(230),
          ),
        ),
        { raw: { width, height, channels: 3 } },
      )
        .png()
        .toBuffer();
      expect(await removeBackground(tiny), `${width} x ${height}`).toEqual({
        applied: false,
        reason: 'too_small',
      });
    }
  });

  it('never returns a white garment on a white wall as a cutout of its shadow', async () => {
    const width = 300;
    const height = 400;
    const shirt = { x0: 90, y0: 100, x1: 210, y1: 320 };
    const raw = paint(width, height, (x, y) =>
      inRect(x, y, shirt.x0, shirt.y0, shirt.x1, shirt.y1)
        ? grey(250)
        : grey(Math.round(252 * (1 - 0.35 * shadowAt(x, y, shirt, 12, 20)))),
    );
    for (const format of ['png', 'jpeg'] as const) {
      const photo = await sharp(Buffer.from(raw), { raw: { width, height, channels: 3 } })
        .toFormat(format, { quality: 85 })
        .toBuffer();
      expect((await removeBackground(photo)).applied, format).toBe(false);
    }
  });

  it('keeps every pixel of a contrasting garment that casts a soft shadow', async () => {
    const width = 300;
    const height = 400;
    const shirt = { x0: 90, y0: 100, x1: 210, y1: 320 };
    const raw = paint(width, height, (x, y) =>
      inRect(x, y, shirt.x0, shirt.y0, shirt.x1, shirt.y1)
        ? [198, 40, 40]
        : grey(Math.round(236 * (1 - 0.3 * shadowAt(x, y, shirt, 12, 20)))),
    );
    const photo = await sharp(Buffer.from(raw), { raw: { width, height, channels: 3 } })
      .jpeg({ quality: 85 })
      .toBuffer();
    const result = await removeBackground(photo);
    expect(result.applied).toBe(true);
    if (!result.applied) return;
    const image = await rgbaReader(result.png);
    // Opaque everywhere two pixels inside the garment's edge; transparent in the far corners.
    for (let y = shirt.y0 + 2; y < shirt.y1 - 2; y += 7) {
      for (let x = shirt.x0 + 2; x < shirt.x1 - 2; x += 7) expect(image.at(x, y)[3], `${x},${y}`).toBe(255);
    }
    expect([image.at(2, 2)[3], image.at(297, 2)[3], image.at(2, 397)[3]]).toEqual([0, 0, 0]);
  });
});
