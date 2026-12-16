import { describe, expect, it } from 'vitest';

import { demoWardrobe } from '@/engine/testFixtures';
import { DEMO_GARMENTS } from '@/shared/demo';
import { GarmentAttributesSchema } from '@/shared/domain';
import { SUBCATEGORIES, SUBCATEGORY_INFO } from '@/shared/taxonomy';

import {
  emptyGarmentForm,
  firstErrorField,
  formatDateInput,
  GARMENT_ATTRIBUTE_FIELDS,
  GARMENT_EXTRA_FIELDS,
  GARMENT_FORM_GROUPS,
  garmentFormFromAttributes,
  garmentFormFromGarment,
  groupHasError,
  isSameGarmentForm,
  parsePriceInput,
  priceToInput,
  seasonsForWarmth,
  setGarmentFormField,
  subcategoryDefaults,
  suggestGarmentName,
  validateGarmentForm,
} from './garmentForm';
import type { GarmentFormValue } from './garmentForm';

const NAVY = { hex: '#1B2A49', name: 'Navy' };
const WHITE = { hex: '#fafafa', name: 'White' };

const filled = (): GarmentFormValue =>
  setGarmentFormField(setGarmentFormField(emptyGarmentForm(), 'subcategory', 'blazer'), 'colors', [NAVY]);

describe('defaults', () => {
  it('has defaults for every type that the schema accepts', () => {
    for (const subcategory of SUBCATEGORIES) {
      const defaults = subcategoryDefaults(subcategory);
      const info = SUBCATEGORY_INFO[subcategory];
      expect(defaults.category).toBe(info.category);
      expect(defaults.warmth).toBe(info.defaultWarmth);
      expect(defaults.formality).toBe(info.defaultFormality);
      expect(defaults.seasons.length).toBeGreaterThan(0);
      const form = setGarmentFormField(emptyGarmentForm({ subcategory }), 'colors', [NAVY]);
      expect(validateGarmentForm(form).ok).toBe(true);
    }
  });

  it('picks the usual material and seasons', () => {
    expect(subcategoryDefaults('jeans').material).toBe('denim');
    expect(subcategoryDefaults('sweater').material).toBe('knit');
    expect(subcategoryDefaults('tshirt').material).toBe('cotton');
    expect(subcategoryDefaults('raincoat').waterproof).toBe(true);
    expect(subcategoryDefaults('coat').waterproof).toBe(false);
    expect(subcategoryDefaults('coat').seasons).toEqual(['autumn', 'winter']);
    expect(subcategoryDefaults('shorts').seasons).toEqual(['spring', 'summer']);
    expect(subcategoryDefaults('tshirt').seasons).toEqual(['spring', 'summer', 'autumn', 'winter']);
    expect(subcategoryDefaults('belt').seasons).toEqual(['spring', 'summer', 'autumn', 'winter']);
    expect(seasonsForWarmth(3)).toEqual(['spring', 'autumn', 'winter']);
  });

  it('starts blank on a T-shirt with nothing touched', () => {
    const form = emptyGarmentForm();
    expect(form).toMatchObject({
      subcategory: 'tshirt',
      category: 'top',
      name: '',
      colors: [],
      fit: 'regular',
      touched: [],
    });
    expect(emptyGarmentForm({ subcategory: 'boots', fit: 'relaxed' })).toMatchObject({
      subcategory: 'boots',
      category: 'shoes',
      warmth: 4,
      material: 'leather',
      fit: 'relaxed',
    });
  });

  it('suggests a name from the colour and the type', () => {
    expect(suggestGarmentName({ subcategory: 'blazer', colors: [NAVY] })).toBe('Navy blazer');
    expect(suggestGarmentName({ subcategory: 'tshirt', colors: [WHITE, NAVY] })).toBe('White T-shirt');
    expect(suggestGarmentName({ subcategory: 'parka', colors: [NAVY] })).toBe('Navy parka');
    expect(suggestGarmentName({ subcategory: 'dress_shoes', colors: [NAVY] })).toBe('Navy dress shoes');
    expect(suggestGarmentName({ subcategory: 'blazer', colors: [] })).toBe('');
  });
});

describe('setGarmentFormField', () => {
  it('fills in the defaults of a new type', () => {
    const form = setGarmentFormField(emptyGarmentForm(), 'subcategory', 'coat');
    expect(form).toMatchObject({
      subcategory: 'coat',
      category: 'outerwear',
      warmth: 5,
      formality: 4,
      material: 'wool',
      seasons: ['autumn', 'winter'],
      waterproof: false,
    });
  });

  it('does not overwrite what the user set when the type changes', () => {
    let form = emptyGarmentForm();
    form = setGarmentFormField(form, 'warmth', 2);
    form = setGarmentFormField(form, 'material', 'linen');
    form = setGarmentFormField(form, 'seasons', ['summer']);
    form = setGarmentFormField(form, 'waterproof', true);
    form = setGarmentFormField(form, 'subcategory', 'coat');
    expect(form).toMatchObject({ warmth: 2, material: 'linen', seasons: ['summer'], waterproof: true });
    // Formality was never set by hand, so it follows the type.
    expect(form.formality).toBe(4);

    form = setGarmentFormField(form, 'formality', 1);
    form = setGarmentFormField(form, 'subcategory', 'blazer');
    expect(form.formality).toBe(1);
  });

  it('counts a value set back to the default as set', () => {
    let form = setGarmentFormField(emptyGarmentForm(), 'subcategory', 'coat');
    // Tapping the level that is already selected is not a change; tapping another and coming back is.
    form = setGarmentFormField(form, 'warmth', 4);
    form = setGarmentFormField(form, 'warmth', 5);
    form = setGarmentFormField(form, 'subcategory', 'tshirt');
    expect(form.warmth).toBe(5);
  });

  it('moves the type with the category, and leaves it when it already belongs there', () => {
    const form = setGarmentFormField(emptyGarmentForm(), 'category', 'shoes');
    expect(form).toMatchObject({ category: 'shoes', subcategory: 'sneakers', warmth: 2, material: 'canvas' });
    const boots = setGarmentFormField(form, 'subcategory', 'boots');
    expect(setGarmentFormField(boots, 'category', 'shoes')).toBe(boots);
  });

  it('keeps the category in step with the type', () => {
    const form = setGarmentFormField(emptyGarmentForm(), 'subcategory', 'scarf');
    expect(form.category).toBe('accessory');
  });

  it('names the piece until the user does', () => {
    let form = setGarmentFormField(emptyGarmentForm(), 'colors', [NAVY]);
    expect(form.name).toBe('Navy T-shirt');
    form = setGarmentFormField(form, 'subcategory', 'blazer');
    expect(form.name).toBe('Navy blazer');
    form = setGarmentFormField(form, 'colors', [WHITE, NAVY]);
    expect(form.name).toBe('White blazer');

    form = setGarmentFormField(form, 'name', 'Interview blazer');
    form = setGarmentFormField(form, 'colors', [NAVY]);
    form = setGarmentFormField(form, 'subcategory', 'jacket');
    expect(form.name).toBe('Interview blazer');
  });

  it('hands naming back when the name is cleared', () => {
    let form = setGarmentFormField(filled(), 'name', 'Mine');
    form = setGarmentFormField(form, 'name', '');
    expect(form.touched).not.toContain('name');
    form = setGarmentFormField(form, 'subcategory', 'coat');
    expect(form.name).toBe('Navy coat');
  });

  it('returns the same object when nothing changes', () => {
    const form = filled();
    expect(setGarmentFormField(form, 'pattern', form.pattern)).toBe(form);
    expect(setGarmentFormField(form, 'name', form.name)).toBe(form);
    expect(setGarmentFormField(form, 'subcategory', form.subcategory)).toBe(form);
  });

  it('never mutates its input', () => {
    const form = Object.freeze({
      ...filled(),
      colors: Object.freeze([NAVY]) as never,
      touched: Object.freeze(['colors']) as never,
    });
    expect(() => setGarmentFormField(form, 'colors', [WHITE])).not.toThrow();
    expect(() => setGarmentFormField(form, 'subcategory', 'coat')).not.toThrow();
    expect(() => setGarmentFormField(form, 'brand', 'Acme')).not.toThrow();
    expect(form.colors).toEqual([NAVY]);
  });
});

describe('forms from existing data', () => {
  it('treats a saved garment as fully set, so a new type changes only the type', () => {
    const garment = {
      ...demoWardrobe()[0]!,
      brand: 'Acme',
      price: 89.9,
      purchasedOn: '2025-03-14',
      notes: 'Runs small',
    };
    const form = garmentFormFromGarment(garment);
    expect(form).toMatchObject({
      name: garment.name,
      brand: 'Acme',
      price: '89.90',
      purchasedOn: '2025-03-14',
      notes: 'Runs small',
    });
    expect([...form.touched].sort()).toEqual([...GARMENT_ATTRIBUTE_FIELDS, ...GARMENT_EXTRA_FIELDS].sort());

    const changed = setGarmentFormField(form, 'subcategory', 'coat');
    expect(changed).toMatchObject({
      subcategory: 'coat',
      category: 'outerwear',
      name: garment.name,
      warmth: garment.warmth,
      formality: garment.formality,
      material: garment.material,
      seasons: garment.seasons,
    });
  });

  it('round-trips every demo garment through the form unchanged', () => {
    for (const attributes of DEMO_GARMENTS) {
      const result = validateGarmentForm(garmentFormFromAttributes(attributes));
      expect(result).toEqual({
        ok: true,
        attributes: GarmentAttributesSchema.parse(attributes),
        extras: { brand: null, price: null, purchasedOn: null, notes: null },
      });
    }
  });

  it('writes prices the way they are typed', () => {
    expect(priceToInput(120)).toBe('120');
    expect(priceToInput(89.9)).toBe('89.90');
    expect(priceToInput(null)).toBe('');
    expect(priceToInput(Number.NaN)).toBe('');
  });

  it('compares forms by their data', () => {
    const a = filled();
    const b = { ...filled(), touched: [] };
    expect(isSameGarmentForm(a, b)).toBe(true);
    expect(isSameGarmentForm(a, setGarmentFormField(a, 'brand', 'Acme'))).toBe(false);
  });
});

describe('parsePriceInput', () => {
  it('reads plain and decimal amounts with either mark', () => {
    expect(parsePriceInput('')).toEqual({ ok: true, value: null });
    expect(parsePriceInput('   ')).toEqual({ ok: true, value: null });
    expect(parsePriceInput('120')).toEqual({ ok: true, value: 120 });
    expect(parsePriceInput('0')).toEqual({ ok: true, value: 0 });
    expect(parsePriceInput('89.90')).toEqual({ ok: true, value: 89.9 });
    expect(parsePriceInput('89,9')).toEqual({ ok: true, value: 89.9 });
    expect(parsePriceInput(' 1 240,50 ')).toEqual({ ok: true, value: 1240.5 });
    expect(parsePriceInput('1,240.50')).toEqual({ ok: true, value: 1240.5 });
    expect(parsePriceInput('1.240,50')).toEqual({ ok: true, value: 1240.5 });
    expect(parsePriceInput('1,240')).toEqual({ ok: true, value: 1240 });
    expect(parsePriceInput('1000000')).toEqual({ ok: true, value: 1_000_000 });
  });

  it('rejects what is not a price', () => {
    for (const text of ['12O', 'abc', '-5', '1.2.3', '12.345.6', '.5', '1,24,0', '1000001', '€120', '1e3']) {
      expect(parsePriceInput(text), text).toEqual({ ok: false });
    }
  });
});

describe('formatDateInput', () => {
  it('puts the dashes in as digits are typed', () => {
    expect(formatDateInput('2')).toBe('2');
    expect(formatDateInput('2026')).toBe('2026');
    expect(formatDateInput('20260')).toBe('2026-0');
    expect(formatDateInput('202603')).toBe('2026-03');
    expect(formatDateInput('2026031')).toBe('2026-03-1');
    expect(formatDateInput('20260314')).toBe('2026-03-14');
    expect(formatDateInput('2026-03-14')).toBe('2026-03-14');
    expect(formatDateInput('2026/03/14 extra 99')).toBe('2026-03-14');
    expect(formatDateInput('')).toBe('');
  });

  it('lets the user delete back through a dash', () => {
    expect(formatDateInput('2026-03-')).toBe('2026-03');
    expect(formatDateInput('2026-')).toBe('2026');
  });
});

describe('validateGarmentForm', () => {
  it('returns schema-parsed attributes and null extras for a minimal piece', () => {
    const result = validateGarmentForm(
      setGarmentFormField(filled(), 'colors', [{ hex: '#1b2a49', name: 'Navy' }]),
    );
    expect(result).toEqual({
      ok: true,
      attributes: {
        name: 'Navy blazer',
        category: 'outerwear',
        subcategory: 'blazer',
        colors: [{ hex: '#1B2A49', name: 'Navy' }],
        pattern: 'solid',
        material: 'wool',
        formality: 4,
        warmth: 3,
        seasons: ['spring', 'autumn', 'winter'],
        waterproof: false,
        fit: 'regular',
      },
      extras: { brand: null, price: null, purchasedOn: null, notes: null },
    });
  });

  it('reads the extras', () => {
    let form = filled();
    form = setGarmentFormField(form, 'brand', '  Acme  ');
    form = setGarmentFormField(form, 'price', '249,50');
    form = setGarmentFormField(form, 'purchasedOn', '2026-03-14');
    form = setGarmentFormField(form, 'notes', 'Dry clean only.');
    const result = validateGarmentForm(form, { today: '2026-12-15' });
    expect(result.ok && result.extras).toEqual({
      brand: 'Acme',
      price: 249.5,
      purchasedOn: '2026-03-14',
      notes: 'Dry clean only.',
    });
  });

  it('puts each problem next to its field', () => {
    let form = emptyGarmentForm();
    form = setGarmentFormField(form, 'seasons', []);
    form = setGarmentFormField(form, 'price', '12O');
    form = setGarmentFormField(form, 'purchasedOn', '2026-02-30');
    form = setGarmentFormField(form, 'brand', 'B'.repeat(61));
    form = setGarmentFormField(form, 'notes', 'n'.repeat(501));
    const result = validateGarmentForm(form);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // No name error: the form names the piece once it has a colour, so only the colour is asked for.
    expect(Object.keys(result.errors).sort()).toEqual(
      ['brand', 'colors', 'notes', 'price', 'purchasedOn', 'seasons'].sort(),
    );
    expect(result.errors.colors).toBe('Pick at least one colour.');
    expect(result.errors.price).toContain('120');
    expect(result.errors.purchasedOn).toContain('2026-03-14');
    for (const message of Object.values(result.errors)) expect(message).not.toContain('!');
  });

  it('asks for a name when the user cleared their own, or when a colour is there but the name is not', () => {
    const typedThenBlank = { ...emptyGarmentForm(), name: '   ', touched: ['name' as const] };
    const result = validateGarmentForm(typedThenBlank);
    expect(!result.ok && Object.keys(result.errors).sort()).toEqual(['colors', 'name']);

    const colourNoName = { ...filled(), name: '' };
    const second = validateGarmentForm(colourNoName);
    expect(!second.ok && second.errors).toEqual({ name: 'Give it a name, up to 80 characters.' });
  });

  it('rejects a name that is too long and more than three colours', () => {
    const long = validateGarmentForm(setGarmentFormField(filled(), 'name', 'x'.repeat(81)));
    expect(!long.ok && long.errors.name).toBeTruthy();
    const many = validateGarmentForm(setGarmentFormField(filled(), 'colors', [NAVY, WHITE, NAVY, WHITE]));
    expect(!many.ok && many.errors.colors).toBeTruthy();
  });

  it('rejects a purchase date in the future only when it knows today', () => {
    const form = setGarmentFormField(filled(), 'purchasedOn', '2026-12-16');
    expect(validateGarmentForm(form).ok).toBe(true);
    const result = validateGarmentForm(form, { today: '2026-12-15' });
    expect(!result.ok && result.errors.purchasedOn).toBe('The purchase date cannot be in the future.');
    expect(
      validateGarmentForm(setGarmentFormField(filled(), 'purchasedOn', '2026-12-15'), { today: '2026-12-15' })
        .ok,
    ).toBe(true);
  });

  it('ignores the extras for the purchase advisor', () => {
    const form = setGarmentFormField(filled(), 'price', 'not a price');
    expect(validateGarmentForm(form).ok).toBe(false);
    const result = validateGarmentForm(form, { attributesOnly: true });
    expect(result.ok && result.extras).toEqual({ brand: null, price: null, purchasedOn: null, notes: null });
  });

  it('takes the category from the type even if the two disagree', () => {
    const result = validateGarmentForm({ ...filled(), category: 'shoes' });
    expect(result.ok && result.attributes.category).toBe('outerwear');
  });

  it('writes the seasons in calendar order', () => {
    const result = validateGarmentForm(setGarmentFormField(filled(), 'seasons', ['winter', 'spring']));
    expect(result.ok && result.attributes.seasons).toEqual(['spring', 'winter']);
  });
});

describe('groups', () => {
  it('cover every field exactly once', () => {
    const grouped = Object.values(GARMENT_FORM_GROUPS).flat().sort();
    expect(grouped).toEqual([...GARMENT_ATTRIBUTE_FIELDS, ...GARMENT_EXTRA_FIELDS].sort());
  });

  it('find the group and the first field with an error', () => {
    const errors = { seasons: 'x', price: 'y' };
    expect(groupHasError('basics', errors)).toBe(false);
    expect(groupHasError('details', errors)).toBe(true);
    expect(groupHasError('extras', errors)).toBe(true);
    expect(groupHasError('details', null)).toBe(false);
    expect(firstErrorField(errors)).toBe('seasons');
    expect(firstErrorField({ notes: 'x', colors: 'y' })).toBe('colors');
    expect(firstErrorField({})).toBeNull();
    expect(firstErrorField(null)).toBeNull();
  });
});
