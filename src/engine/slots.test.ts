import { describe, expect, it } from 'vitest';

import { SUBCATEGORIES, SUBCATEGORY_INFO } from '@/shared/taxonomy';

import {
  SLOT_ORDER,
  canDoubleLayer,
  canWearShirtOver,
  groupBySlot,
  isAvailable,
  outfitKey,
  slotOf,
  sortBySlot,
} from './slots';
import { demoWardrobe, makeAttributes, makeGarment, pick } from './testFixtures';

const wardrobe = demoWardrobe();

describe('slotOf', () => {
  it('follows the taxonomy category, splitting tops by layer', () => {
    for (const subcategory of SUBCATEGORIES) {
      const info = SUBCATEGORY_INFO[subcategory];
      const slot = slotOf({ subcategory });
      if (info.category === 'top') expect(slot).toBe(info.layer === 'mid' ? 'midlayer' : 'top');
      else expect(slot).toBe(info.category);
    }
  });

  it('puts knits and hoodies in the mid layer and shirts and tees in the base layer', () => {
    expect(slotOf({ subcategory: 'sweater' })).toBe('midlayer');
    expect(slotOf({ subcategory: 'cardigan' })).toBe('midlayer');
    expect(slotOf({ subcategory: 'hoodie' })).toBe('midlayer');
    expect(slotOf({ subcategory: 'tshirt' })).toBe('top');
    expect(slotOf({ subcategory: 'turtleneck' })).toBe('top');
    expect(slotOf({ subcategory: 'dress' })).toBe('onepiece');
    expect(slotOf({ subcategory: 'raincoat' })).toBe('outerwear');
    expect(slotOf({ subcategory: 'tie' })).toBe('accessory');
  });
});

describe('sortBySlot', () => {
  it('orders outer layers first, then head to toe, accessories last', () => {
    const shuffled = pick(
      wardrobe,
      'Steel watch',
      'White leather sneakers',
      'Dark indigo jeans',
      'White crew tee',
      'Grey merino sweater',
      'Camel wool coat',
    );
    expect(sortBySlot(shuffled).map((garment) => garment.name)).toEqual([
      'Camel wool coat',
      'Grey merino sweater',
      'White crew tee',
      'Dark indigo jeans',
      'White leather sneakers',
      'Steel watch',
    ]);
    expect(SLOT_ORDER).toEqual(['outerwear', 'midlayer', 'top', 'onepiece', 'bottom', 'shoes', 'accessory']);
  });

  it('is stable within a slot, does not mutate its input, and puts the outside layer first', () => {
    const input = pick(wardrobe, 'Steel watch', 'Brown leather belt', 'Navy cap');
    const copy = [...input];
    expect(sortBySlot(input)).toEqual(copy);
    expect(input).toEqual(copy);
    const layered = pick(
      wardrobe,
      'Navy blazer',
      'White crew tee',
      'Camel wool coat',
      'Light blue Oxford shirt',
    );
    expect(sortBySlot(layered).map((garment) => garment.name)).toEqual([
      'Camel wool coat',
      'Navy blazer',
      'Light blue Oxford shirt',
      'White crew tee',
    ]);
  });

  it('groups by slot with every slot present', () => {
    const groups = groupBySlot(wardrobe);
    expect(Object.keys(groups).sort()).toEqual([...SLOT_ORDER].sort());
    expect(groups.midlayer.map((garment) => garment.name)).toEqual([
      'Grey merino sweater',
      'Cream cable-knit sweater',
      'Charcoal hoodie',
    ]);
    expect(groups.onepiece).toEqual([]);
    expect(Object.values(groups).reduce((sum, list) => sum + list.length, 0)).toBe(wardrobe.length);
  });
});

describe('availability', () => {
  it('excludes archived and in-laundry garments', () => {
    const tee = makeGarment('t', makeAttributes('Tee', 'tshirt', '#FAFAFA', 'White'));
    expect(isAvailable(tee)).toBe(true);
    expect(isAvailable({ ...tee, inLaundry: true })).toBe(false);
    expect(isAvailable({ ...tee, archived: true })).toBe(false);
    expect(isAvailable({ ...tee, archived: true, inLaundry: true })).toBe(false);
  });
});

describe('outfitKey', () => {
  it('does not depend on order or repeats', () => {
    expect(outfitKey(['b', 'a', 'c'])).toBe(outfitKey(['c', 'b', 'a']));
    expect(outfitKey(['a', 'b', 'a'])).toBe(outfitKey(['a', 'b']));
    expect(outfitKey(['a', 'b'])).not.toBe(outfitKey(['a', 'c']));
    expect(outfitKey(['a'])).not.toBe(outfitKey(['a', 'b']));
    expect(outfitKey([])).toBe('');
  });

  it('does not mutate its input', () => {
    const ids = ['z', 'a'];
    outfitKey(ids);
    expect(ids).toEqual(['z', 'a']);
  });

  it('keeps ordinary ids readable and joined with a bar', () => {
    expect(outfitKey(['demo-tee', 'demo-jeans'])).toBe('demo-jeans|demo-tee');
  });

  it('never gives two different sets the same key, whatever the ids contain', () => {
    // Ids are opaque strings up to 64 characters; an imported backup may hold any of these.
    expect(outfitKey(['a|b', 'c'])).not.toBe(outfitKey(['a', 'b', 'c']));
    expect(outfitKey(['a|b'])).not.toBe(outfitKey(['a', 'b']));
    expect(outfitKey(['a\\', 'b'])).not.toBe(outfitKey(['a\\|b']));
    expect(outfitKey(['a\\|', 'b'])).not.toBe(outfitKey(['a\\', '|b']));
    expect(outfitKey(['ab', 'c'])).not.toBe(outfitKey(['a', 'bc']));
    const tricky = ['|', '\\', '\\|', '|\\', 'a', 'a|', '|a', 'a\\'];
    const keys = new Set<string>();
    let subsets = 0;
    for (let mask = 1; mask < 1 << tricky.length; mask += 1) {
      keys.add(outfitKey(tricky.filter((_, index) => (mask >> index) & 1)));
      subsets += 1;
    }
    expect(keys.size).toBe(subsets);
  });
});

describe('layering exceptions', () => {
  it('allows a blazer under a coat but not two coats', () => {
    const [blazer, coat, puffer, leather] = pick(
      wardrobe,
      'Navy blazer',
      'Camel wool coat',
      'Black puffer',
      'Black leather jacket',
    );
    if (!blazer || !coat || !puffer || !leather) throw new Error('fixture');
    expect(canDoubleLayer(blazer, coat)).toBe(true);
    expect(canDoubleLayer(coat, blazer)).toBe(true);
    expect(canDoubleLayer(coat, puffer)).toBe(false);
    expect(canDoubleLayer(leather, coat)).toBe(false);
  });

  it('allows a shirt over a tee but not two tees', () => {
    const [shirt, tee, blackTee] = pick(
      wardrobe,
      'Light blue Oxford shirt',
      'White crew tee',
      'Black crew tee',
    );
    if (!shirt || !tee || !blackTee) throw new Error('fixture');
    expect(canWearShirtOver(shirt, tee)).toBe(true);
    expect(canWearShirtOver(tee, shirt)).toBe(true);
    expect(canWearShirtOver(tee, blackTee)).toBe(false);
  });
});
