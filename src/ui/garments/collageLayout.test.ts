import { describe, expect, it } from 'vitest';

import { DEMO_GARMENTS } from '@/shared/demo';
import type { Subcategory } from '@/shared/taxonomy';

import { collageRole, layoutCollage, MAX_COLLAGE_ITEMS } from './collageLayout';
import type { CollagePlacement } from './collageLayout';

const EPSILON = 0.02;

const OUTFITS: Record<string, Subcategory[]> = {
  one: ['dress'],
  two: ['tshirt', 'jeans'],
  twoReversed: ['jeans', 'tshirt'],
  three: ['shirt', 'chinos', 'loafers'],
  threeWithAccessory: ['tshirt', 'shorts', 'hat'],
  four: ['jacket', 'tshirt', 'jeans', 'sneakers'],
  fourWithAccessory: ['sweater', 'trousers', 'boots', 'scarf'],
  five: ['blazer', 'shirt', 'trousers', 'dress_shoes', 'tie'],
  six: ['coat', 'sweater', 'jeans', 'boots', 'scarf', 'beanie'],
  seven: ['coat', 'cardigan', 'shirt', 'trousers', 'loafers', 'watch', 'belt'],
  eight: ['parka', 'hoodie', 'tshirt', 'joggers', 'sneakers', 'beanie', 'gloves', 'bag'],
  dressUp: ['dress', 'cardigan', 'heels', 'bag', 'jewelry'],
  accessoriesOnly: ['watch', 'belt', 'sunglasses'],
  shoesOnly: ['sneakers', 'boots'],
};

const CANVASES: [number, number][] = [
  [96, 96],
  [160, 160],
  [358, 300],
  [358, 420],
  [520, 240],
  [64, 120],
];

function overlaps(a: CollagePlacement, b: CollagePlacement): boolean {
  return (
    a.x + a.size > b.x + EPSILON &&
    b.x + b.size > a.x + EPSILON &&
    a.y + a.size > b.y + EPSILON &&
    b.y + b.size > a.y + EPSILON
  );
}

const centreY = (placement: CollagePlacement): number => placement.y + placement.size / 2;
const centreX = (placement: CollagePlacement): number => placement.x + placement.size / 2;

describe('collageRole', () => {
  it('follows the category of the subcategory', () => {
    expect(collageRole('blazer')).toBe('outer');
    expect(collageRole('hoodie')).toBe('top');
    expect(collageRole('jumpsuit')).toBe('full');
    expect(collageRole('skirt')).toBe('bottom');
    expect(collageRole('heels')).toBe('shoes');
    expect(collageRole('tie')).toBe('accessory');
  });
});

describe('layoutCollage', () => {
  it('returns nothing for an empty outfit or a canvas with no area', () => {
    expect(layoutCollage([], 100, 100)).toEqual([]);
    expect(layoutCollage(['tshirt'], 0, 100)).toEqual([]);
    expect(layoutCollage(['tshirt'], 100, -5)).toEqual([]);
    expect(layoutCollage(['tshirt'], Number.NaN, 100)).toEqual([]);
  });

  for (const [name, outfit] of Object.entries(OUTFITS)) {
    for (const [width, height] of CANVASES) {
      describe(`${name} on ${width}x${height}`, () => {
        const placements = layoutCollage(outfit, width, height);

        it('places every piece exactly once', () => {
          expect(placements).toHaveLength(Math.min(outfit.length, MAX_COLLAGE_ITEMS));
          expect(new Set(placements.map((placement) => placement.index)).size).toBe(placements.length);
          for (const placement of placements) {
            expect(placement.role).toBe(collageRole(outfit[placement.index] ?? 'tshirt'));
          }
        });

        it('keeps every piece inside the canvas and big enough to see', () => {
          for (const placement of placements) {
            expect(placement.size).toBeGreaterThan(Math.min(width, height) * 0.12);
            expect(placement.x).toBeGreaterThanOrEqual(-EPSILON);
            expect(placement.y).toBeGreaterThanOrEqual(-EPSILON);
            expect(placement.x + placement.size).toBeLessThanOrEqual(width + EPSILON);
            expect(placement.y + placement.size).toBeLessThanOrEqual(height + EPSILON);
          }
        });

        it('never overlaps two pieces', () => {
          placements.forEach((a, index) => {
            for (const b of placements.slice(index + 1)) expect(overlaps(a, b), `${a.index} and ${b.index}`).toBe(false);
          });
        });

        it('puts tops no lower than bottoms and shoes no higher than clothes', () => {
          const upper = placements.filter((placement) => placement.role === 'outer' || placement.role === 'top');
          const bottoms = placements.filter((placement) => placement.role === 'bottom');
          const clothes = placements.filter((placement) => placement.role !== 'shoes' && placement.role !== 'accessory');
          const shoes = placements.filter((placement) => placement.role === 'shoes');
          for (const top of upper) {
            for (const bottom of bottoms) expect(centreY(top)).toBeLessThanOrEqual(centreY(bottom) + EPSILON);
          }
          for (const shoe of shoes) {
            for (const garment of clothes) {
              expect(shoe.y + shoe.size).toBeGreaterThanOrEqual(garment.y + garment.size - EPSILON);
            }
          }
        });

        it('draws accessories smaller than clothes and to the right of them', () => {
          const clothes = placements.filter((placement) => placement.role !== 'shoes' && placement.role !== 'accessory');
          const accessories = placements.filter((placement) => placement.role === 'accessory');
          if (clothes.length === 0) return;
          const smallestGarment = Math.min(...clothes.map((placement) => placement.size));
          for (const accessory of accessories) {
            expect(accessory.size).toBeLessThan(smallestGarment);
            // To the right of whatever shares its band of the canvas.
            for (const garment of clothes) {
              const sameBand = accessory.y < garment.y + garment.size - EPSILON && garment.y < accessory.y + accessory.size - EPSILON;
              if (sameBand) expect(centreX(accessory)).toBeGreaterThan(centreX(garment));
            }
          }
        });
      });
    }
  }

  it('does not depend on the order the pieces are given in', () => {
    const forward = layoutCollage(OUTFITS.two ?? [], 200, 200);
    const reversed = layoutCollage(OUTFITS.twoReversed ?? [], 200, 200);
    const tee = forward.find((placement) => placement.role === 'top');
    const teeAgain = reversed.find((placement) => placement.role === 'top');
    expect(teeAgain && { x: teeAgain.x, y: teeAgain.y, size: teeAgain.size }).toEqual(
      tee && { x: tee.x, y: tee.y, size: tee.size },
    );
  });

  it('returns placements in paint order: outer layers first, accessories last', () => {
    const placements = layoutCollage(['belt', 'sneakers', 'jeans', 'tshirt', 'coat'], 300, 300);
    expect(placements.map((placement) => placement.role)).toEqual(['outer', 'top', 'bottom', 'shoes', 'accessory']);
  });

  it('caps the collage and drops accessories before clothes', () => {
    const outfit: Subcategory[] = ['watch', 'belt', 'hat', 'scarf', 'coat', 'blazer', 'shirt', 'tshirt', 'jeans', 'sneakers'];
    const placements = layoutCollage(outfit, 400, 400);
    expect(placements).toHaveLength(MAX_COLLAGE_ITEMS);
    expect(placements.filter((placement) => placement.role === 'accessory')).toHaveLength(2);
    expect(placements.filter((placement) => placement.role !== 'accessory')).toHaveLength(6);
  });

  it('uses the space: a typical outfit covers well over a third of a square canvas', () => {
    for (const name of ['two', 'three', 'four', 'five', 'six', 'seven', 'eight']) {
      const placements = layoutCollage(OUTFITS[name] ?? [], 300, 300);
      const covered = placements.reduce((total, placement) => total + placement.size ** 2, 0) / (300 * 300);
      // Two stacked squares can cover at most half a square canvas, less the padding.
      expect(covered, name).toBeGreaterThanOrEqual(name === 'two' ? 0.36 : 0.4);
    }
  });

  it('nudges a two-piece outfit apart so it reads as a diagonal, not a column', () => {
    const [top, bottom] = layoutCollage(OUTFITS.two ?? [], 300, 300);
    expect(top && bottom && top.x < bottom.x).toBe(true);
    expect(top && bottom && top.y < bottom.y).toBe(true);
  });

  it('lays a two-piece outfit side by side when the canvas is wide', () => {
    const [top, bottom] = layoutCollage(OUTFITS.two ?? [], 400, 160);
    expect(top?.y).toBe(bottom?.y);
    expect((top?.x ?? 0) + (top?.size ?? 0)).toBeLessThanOrEqual(bottom?.x ?? 0);
  });

  it('keeps the clothes in a full grid and puts shoes in the rail rather than alone on a row', () => {
    // Regression: seven and eight pieces on a square left one pair of shoes stranded on a third
    // row, with a hole beside it, although the rail down the side had room for them.
    for (const name of ['seven', 'eight']) {
      for (const edge of [96, 163, 320]) {
        const placements = layoutCollage(OUTFITS[name] ?? [], edge, edge);
        const clothes = placements.filter((placement) => placement.role !== 'shoes' && placement.role !== 'accessory');
        const small = placements.filter((placement) => placement.role === 'shoes' || placement.role === 'accessory');
        // Two rows of two.
        expect(new Set(clothes.map((placement) => placement.y)).size, `${name} ${edge}`).toBe(2);
        expect(new Set(clothes.map((placement) => placement.x)).size, `${name} ${edge}`).toBe(2);
        // Every small piece in one column, to the right of all the clothes, shoes lowest.
        expect(new Set(small.map((placement) => placement.x)).size, `${name} ${edge}`).toBe(1);
        const railLeft = small[0]?.x ?? 0;
        for (const garment of clothes) expect(garment.x + garment.size).toBeLessThanOrEqual(railLeft + EPSILON);
        const shoes = small.filter((placement) => placement.role === 'shoes');
        const accessories = small.filter((placement) => placement.role === 'accessory');
        for (const shoe of shoes) {
          for (const accessory of accessories) expect(shoe.y).toBeGreaterThan(accessory.y);
        }
      }
    }
  });

  it('still lets shoes stand alone under the clothes when there is no rail', () => {
    const placements = layoutCollage(OUTFITS.three ?? [], 342, 265);
    const shoes = placements.find((placement) => placement.role === 'shoes');
    const clothes = placements.filter((placement) => placement.role !== 'shoes');
    for (const garment of clothes) expect(shoes?.y ?? 0).toBeGreaterThanOrEqual(garment.y + garment.size - EPSILON);
  });

  it('closes the rail up to the rows and centres the two as one group', () => {
    // Regression: when the pieces were limited by height, the rows were centred in their own
    // area and the rail stayed at the far edge, leaving a wide hole between them.
    const cases: [string, number, number][] = [
      ['threeWithAccessory', 342, 265],
      ['dressUp', 163, 163],
      ['seven', 120, 180],
      ['eight', 520, 240],
    ];
    for (const [name, width, height] of cases) {
      const placements = layoutCollage(OUTFITS[name] ?? [], width, height);
      const gap = Math.min(width, height) * 0.03;
      const rail = placements.filter((placement) => placement.role === 'accessory');
      const railLeft = Math.min(...rail.map((placement) => placement.x));
      const rows = placements.filter((placement) => placement.x + placement.size <= railLeft + EPSILON);
      expect(rows.length, name).toBeGreaterThan(0);
      const rowsRight = Math.max(...rows.map((placement) => placement.x + placement.size));
      expect(railLeft - rowsRight, `${name} gap`).toBeCloseTo(gap, 1);
      const left = Math.min(...placements.map((placement) => placement.x));
      const right = width - Math.max(...placements.map((placement) => placement.x + placement.size));
      expect(left, `${name} margins`).toBeCloseTo(right, 1);
    }
  });

  it('scales with the canvas', () => {
    const small = layoutCollage(OUTFITS.five ?? [], 100, 100);
    const large = layoutCollage(OUTFITS.five ?? [], 400, 400);
    small.forEach((placement, position) => {
      const scaled = large[position];
      expect(scaled?.index).toBe(placement.index);
      expect((scaled?.size ?? 0) / 4).toBeCloseTo(placement.size, 1);
      expect((scaled?.x ?? 0) / 4).toBeCloseTo(placement.x, 1);
    });
  });

  it('handles the whole demo wardrobe without throwing', () => {
    const placements = layoutCollage(DEMO_GARMENTS.map((garment) => garment.subcategory), 320, 320);
    expect(placements).toHaveLength(MAX_COLLAGE_ITEMS);
  });
});
