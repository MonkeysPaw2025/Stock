import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { UPLOAD_MAX_EDGE_PX } from '../src/shared/api';
import { HttpError } from './errors';
import { FIT_COORDINATES, FIT_DETAIL, decodeUpload, fitSize, prepareImage, sniffMediaType } from './images';
import { noiseBytes, payload, solidImage } from './testSupport';

const badRequest = (pattern: RegExp) =>
  expect.objectContaining({
    status: 400,
    code: 'bad_request',
    message: expect.stringMatching(pattern) as unknown,
  });

/** A JPEG carrying the kinds of metadata a phone camera writes: description, GPS position, orientation. */
async function jpegWithExif(
  options: { width?: number; height?: number; orientation?: number } = {},
): Promise<Buffer> {
  const { width = 80, height = 40, orientation = 1 } = options;
  return sharp({ create: { width, height, channels: 3, background: '#c62828' } })
    .jpeg()
    .withMetadata({ orientation })
    .withExifMerge({
      IFD0: {
        ImageDescription: 'Bedroom at 12 Secret Street',
        Artist: 'Private Person',
        Copyright: 'do-not-leak',
      },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '51/1 30/1 0/1',
        GPSLongitudeRef: 'W',
        GPSLongitude: '0/1 7/1 0/1',
      },
    })
    .toBuffer();
}

describe('sniffMediaType', () => {
  it('recognises the three accepted formats from their first bytes', async () => {
    expect(sniffMediaType(await solidImage({ format: 'jpeg' }))).toBe('image/jpeg');
    expect(sniffMediaType(await solidImage({ format: 'png' }))).toBe('image/png');
    expect(sniffMediaType(await solidImage({ format: 'webp' }))).toBe('image/webp');
  });

  it('returns null for anything else, including near misses', () => {
    expect(sniffMediaType(Buffer.from('GIF89a................'))).toBeNull();
    expect(sniffMediaType(Buffer.from('RIFF....WAVEfmt '))).toBeNull();
    expect(sniffMediaType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffMediaType(Buffer.from([0xff, 0xd8]))).toBeNull();
    expect(sniffMediaType(Buffer.alloc(0))).toBeNull();
  });
});

describe('decodeUpload', () => {
  it('accepts a real image of the declared type and reports its size', async () => {
    const upload = await decodeUpload(
      payload(await solidImage({ width: 64, height: 48, format: 'png' }), 'image/png'),
      'image',
    );
    expect(upload).toMatchObject({ mediaType: 'image/png', width: 64, height: 48 });
  });

  it('rejects malformed base64', async () => {
    for (const base64 of [
      '!!!!not-base64!!!!',
      'abcd efgh ijkl mnop',
      'abcdefghijklmnopq',
      'data:image/png;base64,AAAA',
      '====abcdefghijkl',
    ]) {
      await expect(decodeUpload({ base64, mediaType: 'image/png' }, 'image')).rejects.toThrow(
        badRequest(/^image\.base64 is not valid base64\.$/),
      );
    }
  });

  it('rejects bytes that are not an image at all', async () => {
    await expect(decodeUpload(payload(noiseBytes(256, 7), 'image/jpeg'), 'image')).rejects.toThrow(
      badRequest(/^image is not a JPEG, PNG or WebP image\.$/),
    );
    await expect(
      decodeUpload(
        payload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/png'),
        'image',
      ),
    ).rejects.toThrow(badRequest(/not a JPEG, PNG or WebP/));
  });

  it('rejects an image whose bytes are a different format than declared', async () => {
    const png = await solidImage({ format: 'png' });
    await expect(decodeUpload(payload(png, 'image/jpeg'), 'imageA')).rejects.toThrow(
      badRequest(/^imageA\.mediaType does not match the image data\.$/),
    );
    const jpeg = await solidImage({ format: 'jpeg' });
    await expect(decodeUpload(payload(jpeg, 'image/webp'), 'imageB')).rejects.toThrow(
      badRequest(/^imageB\.mediaType/),
    );
  });

  it('rejects a file with the right magic bytes that sharp cannot read', async () => {
    const jpeg = await solidImage({ format: 'jpeg' });
    const headerOnly = Buffer.concat([jpeg.subarray(0, 12), noiseBytes(64, 3)]);
    await expect(decodeUpload(payload(headerOnly, 'image/jpeg'), 'image')).rejects.toThrow(
      badRequest(/could not be read as an image/),
    );
  });

  it('rejects an image that declares more pixels than the server will decode', async () => {
    // A solid 8000 x 7000 PNG is a few kilobytes on the wire and 56 megapixels decoded.
    const bomb = await sharp({ create: { width: 8000, height: 7000, channels: 3, background: '#000000' } })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(bomb.length).toBeLessThan(200_000);
    await expect(decodeUpload(payload(bomb, 'image/png'), 'image')).rejects.toBeInstanceOf(HttpError);
  });

  it('never puts image data into an error message', async () => {
    const base64 = `${'QUJD'.repeat(50)}!!!!`;
    const error: unknown = await decodeUpload({ base64, mediaType: 'image/png' }, 'image').catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).message).not.toContain('QUJD');
  });
});

describe('fitSize', () => {
  it('leaves an image that already fits alone', () => {
    expect(fitSize(1200, 900, FIT_DETAIL)).toEqual({ width: 1200, height: 900 });
    expect(fitSize(1000, 1000, FIT_COORDINATES)).toEqual({ width: 1000, height: 1000 });
  });

  it('bounds the longest edge and keeps the aspect ratio', () => {
    expect(fitSize(4000, 3000, FIT_DETAIL)).toEqual({ width: 1568, height: 1176 });
    expect(fitSize(3000, 4000, FIT_DETAIL)).toEqual({ width: 1176, height: 1568 });
    expect(fitSize(5000, 10, FIT_DETAIL)).toEqual({ width: 1568, height: 3 });
  });

  it('matches the provider resize rule when a token cap applies', () => {
    // Worked examples from the provider's vision documentation (1568 px, 1568 visual tokens).
    expect(fitSize(1920, 1080, FIT_COORDINATES)).toEqual({ width: 1456, height: 819 });
    expect(fitSize(1075, 1520, FIT_COORDINATES)).toEqual({ width: 924, height: 1307 });
  });

  it('always returns a size inside the limits, for any aspect ratio', () => {
    const tokens = (width: number, height: number): number => Math.ceil(width / 28) * Math.ceil(height / 28);
    for (const [width, height] of [
      [1568, 1568],
      [6000, 4000],
      [4000, 6000],
      [9000, 300],
      [300, 9000],
      [1569, 1],
      [1, 1],
    ] as const) {
      const fitted = fitSize(width, height, FIT_COORDINATES);
      expect(Math.max(fitted.width, fitted.height)).toBeLessThanOrEqual(UPLOAD_MAX_EDGE_PX);
      expect(tokens(fitted.width, fitted.height)).toBeLessThanOrEqual(1568);
      expect(fitted.width).toBeGreaterThanOrEqual(1);
      expect(fitted.height).toBeGreaterThanOrEqual(1);
      expect(fitted.width).toBeLessThanOrEqual(width);
      expect(fitted.height).toBeLessThanOrEqual(height);
    }
  });
});

describe('prepareImage', () => {
  it('strips every piece of metadata: the EXIF and GPS in the upload never reach the output', async () => {
    const input = await jpegWithExif();
    const before = await sharp(input).metadata();
    expect(before.exif).toBeDefined();
    expect(input.includes('Secret Street')).toBe(true);

    const prepared = await prepareImage(payload(input, 'image/jpeg'), 'image');
    const output = Buffer.from(prepared.base64, 'base64');
    const after = await sharp(output).metadata();

    expect(prepared.mediaType).toBe('image/jpeg');
    expect(after.format).toBe('jpeg');
    expect(after.exif).toBeUndefined();
    expect(after.xmp).toBeUndefined();
    expect(after.iptc).toBeUndefined();
    expect(after.icc).toBeUndefined();
    expect(after.orientation).toBeUndefined();
    for (const marker of ['Exif', 'Secret Street', 'Private Person', 'do-not-leak', 'GPS']) {
      expect(output.includes(marker), `output contains "${marker}"`).toBe(false);
    }
  });

  it('applies the EXIF orientation to the pixels before dropping the tag', async () => {
    // Orientation 6: stored 80 x 40, displayed 40 x 80.
    const prepared = await prepareImage(
      payload(await jpegWithExif({ width: 80, height: 40, orientation: 6 }), 'image/jpeg'),
      'image',
    );
    expect({ width: prepared.width, height: prepared.height }).toEqual({ width: 40, height: 80 });
    const output = await sharp(Buffer.from(prepared.base64, 'base64')).metadata();
    expect({ width: output.width, height: output.height, orientation: output.orientation }).toEqual({
      width: 40,
      height: 80,
      orientation: undefined,
    });
  });

  it('downsizes to the upload edge and never enlarges', async () => {
    const large = await solidImage({ width: 3000, height: 2000, format: 'jpeg' });
    const prepared = await prepareImage(payload(large, 'image/jpeg'), 'image');
    expect({ width: prepared.width, height: prepared.height }).toEqual({ width: 1568, height: 1045 });

    const small = await prepareImage(
      payload(await solidImage({ width: 64, height: 48 }), 'image/jpeg'),
      'image',
    );
    expect({ width: small.width, height: small.height }).toEqual({ width: 64, height: 48 });
  });

  it('reports the size of the image as sent, which is what model coordinates refer to', async () => {
    const square = await solidImage({ width: 2000, height: 2000, format: 'png' });
    const prepared = await prepareImage(payload(square, 'image/png'), 'image', FIT_COORDINATES);
    const output = await sharp(Buffer.from(prepared.base64, 'base64')).metadata();
    expect({ width: output.width, height: output.height }).toEqual({
      width: prepared.width,
      height: prepared.height,
    });
    expect(Math.ceil(prepared.width / 28) * Math.ceil(prepared.height / 28)).toBeLessThanOrEqual(1568);
  });

  it('turns PNG and WebP into JPEG, flattening transparency onto white', async () => {
    const transparent = await sharp({
      create: { width: 40, height: 40, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();
    const prepared = await prepareImage(payload(transparent, 'image/png'), 'image');
    const { data, info } = await sharp(Buffer.from(prepared.base64, 'base64'))
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(3);
    expect(Array.from(data.subarray(0, 3)).every((value) => value >= 250)).toBe(true);

    const webp = await prepareImage(payload(await solidImage({ format: 'webp' }), 'image/webp'), 'image');
    expect((await sharp(Buffer.from(webp.base64, 'base64')).metadata()).format).toBe('jpeg');
  });

  it('answers 400 for a truncated image whose header is intact', async () => {
    const jpeg = await sharp(noiseBytes(300 * 300 * 3, 5), { raw: { width: 300, height: 300, channels: 3 } })
      .jpeg({ quality: 90 })
      .toBuffer();
    const truncated = jpeg.subarray(0, Math.floor(jpeg.length / 3));
    // Trim to a base64-friendly length so the failure is the image, not the encoding.
    const error: unknown = await prepareImage(payload(truncated, 'image/jpeg'), 'image').catch(
      (caught: unknown) => caught,
    );
    expect(error).toMatchObject({ status: 400, code: 'bad_request' });
  });
});
