import { describe, expect, it } from 'vitest';

import { cropRectForBox, fitWithin } from './imageGeometry';
import {
  extensionForMediaType,
  makeFileImageRef,
  makeIdbImageRef,
  parseImageRef,
  toImageMediaType,
} from './imageRefs';

describe('image refs', () => {
  it('round-trips refs of both schemes', () => {
    expect(parseImageRef(makeFileImageRef('0b9f7c1e-4f0a', 'jpg'))).toEqual({
      kind: 'file',
      name: '0b9f7c1e-4f0a.jpg',
    });
    expect(parseImageRef(makeIdbImageRef('0b9f7c1e-4f0a'))).toEqual({ kind: 'idb', key: '0b9f7c1e-4f0a' });
  });

  it('rejects refs that could escape the image directory', () => {
    for (const ref of [
      'stock-file:../secrets.jpg',
      'stock-file:..%2Fsecrets.jpg',
      'stock-file:a/b.jpg',
      'stock-file:a\\b.jpg',
      'stock-file:.hidden.jpg',
      'stock-file:photo.jpg.exe',
      'stock-file:photo',
      'stock-file:',
      'stock-idb:a/b',
      'stock-idb:',
    ]) {
      expect(parseImageRef(ref), ref).toBeNull();
    }
  });

  it('treats unknown schemes and raw URIs as "no image" instead of throwing', () => {
    for (const ref of ['', 'file:///var/mobile/a.jpg', 'https://example.com/a.jpg', 'blob:abc', 'idb:1']) {
      expect(parseImageRef(ref), ref).toBeNull();
    }
  });

  it('refuses to build a ref from an unsafe key', () => {
    expect(() => makeFileImageRef('../x', 'png')).toThrow();
    expect(() => makeIdbImageRef('a b')).toThrow();
  });

  it('maps media types to extensions and narrows platform MIME strings', () => {
    expect(extensionForMediaType('image/jpeg')).toBe('jpg');
    expect(extensionForMediaType('image/png')).toBe('png');
    expect(extensionForMediaType('image/webp')).toBe('webp');
    expect(toImageMediaType('IMAGE/JPG')).toBe('image/jpeg');
    expect(toImageMediaType('image/heic')).toBeNull();
    expect(toImageMediaType(undefined)).toBeNull();
  });
});

describe('cropRectForBox', () => {
  it('converts a normalised box to integer pixels', () => {
    expect(cropRectForBox({ x: 0.25, y: 0.5, width: 0.5, height: 0.25 }, 1000, 800)).toEqual({
      originX: 250,
      originY: 400,
      width: 500,
      height: 200,
    });
  });

  it('pads by a fraction of the box and clamps to the image', () => {
    const rect = cropRectForBox({ x: 0, y: 0.1, width: 0.5, height: 0.8 }, 1000, 1000, 0.25);
    expect(rect).toEqual({ originX: 0, originY: 0, width: 625, height: 1000 });
  });

  it('never leaves the image even when the box overshoots', () => {
    const rect = cropRectForBox({ x: 0.9, y: 0.9, width: 1, height: 1 }, 640, 480, 0.1);
    expect(rect).not.toBeNull();
    if (!rect) return;
    expect(rect.originX + rect.width).toBeLessThanOrEqual(640);
    expect(rect.originY + rect.height).toBeLessThanOrEqual(480);
    expect(rect.width).toBeGreaterThanOrEqual(1);
    expect(rect.height).toBeGreaterThanOrEqual(1);
  });

  it('keeps at least one pixel for a hairline box', () => {
    expect(cropRectForBox({ x: 0.5, y: 0.5, width: 0.0001, height: 0.0001 }, 100, 100)).toEqual({
      originX: 50,
      originY: 50,
      width: 1,
      height: 1,
    });
  });

  it('returns null for an empty box or an unreadable image size', () => {
    expect(cropRectForBox({ x: 0.2, y: 0.2, width: 0, height: 0.5 }, 100, 100)).toBeNull();
    expect(cropRectForBox({ x: 1, y: 0, width: 0.5, height: 0.5 }, 100, 100)).toBeNull();
    expect(cropRectForBox({ x: 0, y: 0, width: 1, height: 1 }, 0, 100)).toBeNull();
    expect(cropRectForBox({ x: 0, y: 0, width: 1, height: 1 }, Number.NaN, 100)).toBeNull();
  });
});

describe('fitWithin', () => {
  it('scales the longest edge down and keeps the aspect ratio', () => {
    expect(fitWithin(4000, 3000, 1568)).toEqual({ width: 1568, height: 1176 });
    expect(fitWithin(3000, 4000, 1568)).toEqual({ width: 1176, height: 1568 });
  });

  it('never enlarges', () => {
    expect(fitWithin(800, 600, 1568)).toEqual({ width: 800, height: 600 });
  });

  it('never returns a zero dimension for extreme aspect ratios', () => {
    expect(fitWithin(10000, 2, 100)).toEqual({ width: 100, height: 1 });
  });
});
