import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { removeBackground } from '../../server/cutout';
import { readPhoto } from './photoReader';
import { PHOTO_COLORS, blankPhoto, cutoutPhoto, flatLayPhoto, garmentPhoto, personPhoto } from './photos';
import type { GarmentShape } from './photos';

describe('synthetic photos', () => {
  it('are real images of the size asked for', async () => {
    const photo = await garmentPhoto();
    const metadata = await sharp(photo.buffer).metadata();
    expect(metadata).toMatchObject({ format: 'jpeg', width: 720, height: 960 });
    expect(photo).toMatchObject({ name: 'tee-1b2a49-plain.jpg', mimeType: 'image/jpeg' });

    const png = await garmentPhoto({ format: 'png', width: 300, height: 400, name: 'mine' });
    expect(await sharp(png.buffer).metadata()).toMatchObject({ format: 'png', width: 300, height: 400 });
    expect(png.name).toBe('mine.png');
  });

  it.each([
    ['tee', PHOTO_COLORS.navy, 'Navy'],
    ['trousers', PHOTO_COLORS.camel, 'Camel'],
    ['dress', PHOTO_COLORS.red, 'Red'],
    ['shoes', PHOTO_COLORS.white, 'White'],
    ['tee', PHOTO_COLORS.black, 'Black'],
  ] as const)(
    'a %s in %s is read back as that shape and colour',
    async (shape: GarmentShape, color, name) => {
      const reading = await readPhoto((await garmentPhoto({ shape, color })).buffer);
      expect(reading.backdrop).toBe('plain');
      expect(reading.subjects).toHaveLength(1);
      expect(reading.subjects[0]).toMatchObject({ kind: shape, color: { name } });
      const box = reading.subjects[0]?.box;
      expect(box?.x).toBeGreaterThan(0.1);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThan(0.9);
    },
  );

  it('a flat lay is read back piece by piece, left to right', async () => {
    const photo = await flatLayPhoto([
      { shape: 'tee', color: PHOTO_COLORS.olive },
      { shape: 'trousers', color: PHOTO_COLORS.navy },
      { shape: 'shoes', color: PHOTO_COLORS.burgundy },
    ]);
    const reading = await readPhoto(photo.buffer);
    expect(reading.subjects.map((subject) => [subject.kind, subject.color.name])).toEqual([
      ['tee', 'Olive'],
      ['trousers', 'Navy'],
      ['shoes', 'Burgundy'],
    ]);
  });

  it('a figure is read back with its top, trousers and skin', async () => {
    const reading = await readPhoto(
      (await personPhoto({ top: PHOTO_COLORS.green, bottom: PHOTO_COLORS.black })).buffer,
    );
    expect(reading.subjects).toHaveLength(1);
    expect(reading.subjects[0]?.kind).toBe('figure');
    expect(reading.subjects[0]?.figure?.top.name).toBe('Green');
    expect(reading.subjects[0]?.figure?.bottom.name).toBe('Black');
    const [red, , blue] = reading.subjects[0]?.figure?.head ?? [0, 0, 0];
    expect(red - blue).toBeGreaterThan(60);
  });

  it('a blank photo has nothing in it, and a busy one cannot be read', async () => {
    expect(await readPhoto((await blankPhoto()).buffer)).toMatchObject({ backdrop: 'plain', subjects: [] });
    expect(await readPhoto((await garmentPhoto({ backdrop: 'busy' })).buffer)).toMatchObject({
      backdrop: 'busy',
      subjects: [],
    });
  });

  it('reads a photo the same after the app has re-encoded it for upload', async () => {
    // Harsher than the app's own re-encode: lower quality, colour at half resolution.
    const asUploaded = (photo: Buffer): Promise<Buffer> =>
      sharp(photo).jpeg({ quality: 60, chromaSubsampling: '4:2:0' }).toBuffer();
    const shapes: GarmentShape[] = ['tee', 'trousers', 'dress', 'shoes'];
    for (const shape of shapes) {
      for (const color of [PHOTO_COLORS.navy, PHOTO_COLORS.white, PHOTO_COLORS.mustard]) {
        const photo = (await garmentPhoto({ shape, color })).buffer;
        const original = await readPhoto(photo);
        const uploaded = await readPhoto(await asUploaded(photo));
        expect(uploaded.subjects.map((subject) => [subject.kind, subject.color.name])).toEqual(
          original.subjects.map((subject) => [subject.kind, subject.color.name]),
        );
        expect(uploaded.subjects).toHaveLength(1);
        expect(uploaded.subjects[0]?.kind).toBe(shape);
      }
    }
    const figure = await readPhoto(await asUploaded((await personPhoto()).buffer));
    expect(figure.subjects[0]?.figure).toMatchObject({ top: { name: 'Navy' }, bottom: { name: 'Camel' } });
    expect(await readPhoto(await asUploaded((await blankPhoto()).buffer))).toMatchObject({ subjects: [] });
  });

  it('the real cutout takes the plain backdrop off, as the app would send the photo', async () => {
    // The app re-encodes a photo before upload: a smaller JPEG with subsampled colour.
    const asUploaded = (photo: Buffer): Promise<Buffer> =>
      sharp(photo).jpeg({ quality: 82, chromaSubsampling: '4:2:0' }).toBuffer();
    // Every colour on one outline, then every outline in a dark and a light colour.
    const cases: [GarmentShape, string][] = [
      ...Object.entries(PHOTO_COLORS)
        .filter(([name]) => name !== 'white')
        .map(([, color]): [GarmentShape, string] => ['tee', color]),
      ...(['trousers', 'dress', 'shoes'] as const).flatMap((shape): [GarmentShape, string][] => [
        [shape, PHOTO_COLORS.navy],
        [shape, PHOTO_COLORS.camel],
      ]),
    ];
    for (const [shape, color] of cases) {
      const result = await removeBackground(await asUploaded((await garmentPhoto({ shape, color })).buffer));
      expect(result.applied, `${color} ${shape}`).toBe(true);
    }
  }, 30_000);

  it('the real cutout declines a busy backdrop, and a white piece on the plain one', async () => {
    const busy = await removeBackground((await garmentPhoto({ backdrop: 'busy' })).buffer);
    expect(busy.applied).toBe(false);
    const white = await removeBackground((await garmentPhoto({ color: PHOTO_COLORS.white })).buffer);
    expect(white.applied).toBe(false);
  });

  it('a cutout photo is a transparent PNG', async () => {
    const photo = await cutoutPhoto({ shape: 'dress', color: PHOTO_COLORS.red });
    const { data, info } = await sharp(photo.buffer).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ channels: 4, width: 480, height: 600 });
    expect(data[3]).toBe(0);
    expect(data[(300 * 480 + 240) * 4 + 3]).toBe(255);
    expect(photo.mimeType).toBe('image/png');
  });
});
