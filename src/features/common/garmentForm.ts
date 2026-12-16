/**
 * The garment form's value, its defaults and its validation. Pure: `./GarmentForm` draws it.
 *
 * The form is used to add a piece by hand, to correct what the tagger read from a photo, to edit
 * a saved piece and to describe something the user is thinking of buying. In all of them the
 * value is one `GarmentFormValue`, changed only through {@link setGarmentFormField} so that the
 * defaults stay consistent, and turned into data with {@link validateGarmentForm}.
 *
 * Defaults: when the type changes, the fields that usually follow from it (category, formality,
 * warmth, material, seasons, waterproof, and the name) are filled in, but only those the user
 * has not set themselves. `touched` records which ones they have.
 */
import { isDayKey } from '@/engine';
import { GarmentAttributesSchema, GarmentSchema } from '@/shared/domain';
import type { DayKey, Garment, GarmentAttributes, GarmentColor, Level } from '@/shared/domain';
import { SEASONS, SUBCATEGORIES, SUBCATEGORY_INFO, subcategoriesFor } from '@/shared/taxonomy';
import type { Category, Fit, Material, Pattern, Season, Subcategory } from '@/shared/taxonomy';

// ---------------------------------------------------------------------------------------------
// Shape
// ---------------------------------------------------------------------------------------------

/** The optional details of a garment that are not attributes. */
export const GARMENT_EXTRA_FIELDS = ['brand', 'price', 'purchasedOn', 'notes'] as const;
export type GarmentExtraField = (typeof GARMENT_EXTRA_FIELDS)[number];

/** The attribute fields, in form order. */
export const GARMENT_ATTRIBUTE_FIELDS = [
  'category',
  'subcategory',
  'name',
  'colors',
  'pattern',
  'material',
  'fit',
  'formality',
  'warmth',
  'seasons',
  'waterproof',
] as const satisfies readonly (keyof GarmentAttributes)[];

/** Every field of the form. */
export type GarmentFormField = keyof GarmentAttributes | GarmentExtraField;

/** The form's state. Text inputs hold their text as typed; everything else holds domain values. */
export interface GarmentFormValue {
  name: string;
  category: Category;
  subcategory: Subcategory;
  /** Dominant colour first. Empty until the user picks one. */
  colors: GarmentColor[];
  pattern: Pattern;
  material: Material;
  formality: Level;
  warmth: Level;
  seasons: Season[];
  waterproof: boolean;
  fit: Fit;
  brand: string;
  /** As typed: "120", "89,90". Parsed on validation. */
  price: string;
  /** As typed, `YYYY-MM-DD`. Empty for none. */
  purchasedOn: string;
  notes: string;
  /** Fields set by the user, the tagger or a saved garment. Defaults never overwrite these. */
  touched: readonly GarmentFormField[];
}

/** The optional details as they are stored. */
export interface GarmentExtras {
  brand: string | null;
  price: number | null;
  purchasedOn: DayKey | null;
  notes: string | null;
}

/** One message per field that needs attention. */
export type GarmentFormErrors = Partial<Record<GarmentFormField, string>>;

/** What validation returns. */
export type GarmentFormResult =
  | { ok: true; attributes: GarmentAttributes; extras: GarmentExtras }
  | { ok: false; errors: GarmentFormErrors };

// ---------------------------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------------------------

const DEFAULT_MATERIALS: Partial<Record<Subcategory, Material>> = {
  turtleneck: 'knit',
  sweater: 'knit',
  cardigan: 'knit',
  jeans: 'denim',
  trousers: 'wool',
  leggings: 'synthetic',
  blazer: 'wool',
  vest: 'synthetic',
  coat: 'wool',
  parka: 'synthetic',
  raincoat: 'synthetic',
  sneakers: 'canvas',
  boots: 'leather',
  loafers: 'leather',
  dress_shoes: 'leather',
  sandals: 'leather',
  heels: 'leather',
  flats: 'leather',
  bag: 'leather',
  belt: 'leather',
  beanie: 'knit',
  scarf: 'wool',
  gloves: 'leather',
  watch: 'other',
  jewelry: 'other',
  sunglasses: 'other',
  tie: 'silk',
};

const WATERPROOF_BY_DEFAULT: ReadonlySet<Subcategory> = new Set<Subcategory>(['raincoat']);

/** Pieces worn in any weather whatever their warmth: bags, belts, watches and the like. */
const YEAR_ROUND: ReadonlySet<Subcategory> = new Set<Subcategory>(['bag', 'belt', 'watch', 'jewelry', 'tie']);
/** Light pieces that are only for warm days. */
const WARM_WEATHER_ONLY: ReadonlySet<Subcategory> = new Set<Subcategory>([
  'shorts',
  'tank',
  'sandals',
  'sunglasses',
]);

/** The seasons a piece of a given warmth is usually worn in. */
export function seasonsForWarmth(warmth: Level): Season[] {
  switch (warmth) {
    case 1:
      return ['spring', 'summer'];
    case 2:
      return ['spring', 'summer', 'autumn'];
    case 3:
      return ['spring', 'autumn', 'winter'];
    case 4:
    case 5:
      return ['autumn', 'winter'];
  }
}

/** What usually follows from a garment's type. */
export interface SubcategoryDefaults {
  category: Category;
  formality: Level;
  warmth: Level;
  material: Material;
  seasons: Season[];
  waterproof: boolean;
}

/**
 * The defaults for a type. Category, warmth and formality come from `SUBCATEGORY_INFO`; the
 * material is the usual one for that type; the seasons follow the warmth.
 */
export function subcategoryDefaults(subcategory: Subcategory): SubcategoryDefaults {
  const info = SUBCATEGORY_INFO[subcategory];
  const seasons = YEAR_ROUND.has(subcategory)
    ? [...SEASONS]
    : WARM_WEATHER_ONLY.has(subcategory)
      ? (['spring', 'summer'] satisfies Season[])
      : info.defaultWarmth <= 2 && info.layer !== 'outer'
        ? // Light everyday pieces (tees, shirts, chinos, sneakers) are worn all year, layered in winter.
          [...SEASONS]
        : seasonsForWarmth(info.defaultWarmth);
  return {
    category: info.category,
    formality: info.defaultFormality,
    warmth: info.defaultWarmth,
    material: DEFAULT_MATERIALS[subcategory] ?? 'cotton',
    seasons,
    waterproof: WATERPROOF_BY_DEFAULT.has(subcategory),
  };
}

/** The noun used for a type in a suggested name: "blazer", "T-shirt", "parka". */
function typeNoun(subcategory: Subcategory): string {
  const label = SUBCATEGORY_INFO[subcategory].label.split(' / ')[0] ?? '';
  const second = label.charAt(1);
  // "T-shirt" keeps its capital.
  return second === '-' ? label : label.charAt(0).toLowerCase() + label.slice(1);
}

/**
 * A name made from the main colour and the type, such as "Navy blazer", or an empty string
 * until a colour is picked.
 */
export function suggestGarmentName(value: Pick<GarmentFormValue, 'subcategory' | 'colors'>): string {
  const color = value.colors[0]?.name.trim();
  return color ? `${color} ${typeNoun(value.subcategory)}`.slice(0, 80) : '';
}

/** Options for a blank form. */
export interface EmptyGarmentFormOptions {
  /** The type to start on. Defaults to a T-shirt. */
  subcategory?: Subcategory;
  /** The user's usual fit (`profile.fitPreference`). Defaults to regular. */
  fit?: Fit;
}

/** A blank form: a type with its defaults, no colour, no name, nothing touched. */
export function emptyGarmentForm(options: EmptyGarmentFormOptions = {}): GarmentFormValue {
  const subcategory = options.subcategory ?? 'tshirt';
  const defaults = subcategoryDefaults(subcategory);
  return {
    name: '',
    category: defaults.category,
    subcategory,
    colors: [],
    pattern: 'solid',
    material: defaults.material,
    formality: defaults.formality,
    warmth: defaults.warmth,
    seasons: defaults.seasons,
    waterproof: defaults.waterproof,
    fit: options.fit ?? 'regular',
    brand: '',
    price: '',
    purchasedOn: '',
    notes: '',
    touched: [],
  };
}

const asLevel = (value: number, fallback: Level): Level =>
  value === 1 || value === 2 || value === 3 || value === 4 || value === 5 ? value : fallback;

/** A price as the text of the price input: `120` is `"120"`, `89.9` is `"89.90"`. */
export function priceToInput(price: number | null | undefined): string {
  if (price === null || price === undefined || !Number.isFinite(price)) return '';
  return Number.isInteger(price) ? String(price) : price.toFixed(2);
}

/**
 * A form holding known attributes: what the tagger read from a photo, or a candidate from the
 * purchase advisor. Every attribute counts as set, so changing the type afterwards does not
 * overwrite them.
 */
export function garmentFormFromAttributes(
  attributes: GarmentAttributes,
  extras: Partial<GarmentExtras> = {},
): GarmentFormValue {
  const defaults = subcategoryDefaults(attributes.subcategory);
  return {
    name: attributes.name,
    category: attributes.category,
    subcategory: attributes.subcategory,
    colors: attributes.colors.map((color) => ({ hex: color.hex, name: color.name })),
    pattern: attributes.pattern,
    material: attributes.material,
    formality: asLevel(attributes.formality, defaults.formality),
    warmth: asLevel(attributes.warmth, defaults.warmth),
    seasons: SEASONS.filter((season) => attributes.seasons.includes(season)),
    waterproof: attributes.waterproof,
    fit: attributes.fit,
    brand: extras.brand ?? '',
    price: priceToInput(extras.price),
    purchasedOn: extras.purchasedOn ?? '',
    notes: extras.notes ?? '',
    touched: [...GARMENT_ATTRIBUTE_FIELDS, ...GARMENT_EXTRA_FIELDS],
  };
}

/** A form holding a saved garment, for the edit flow. */
export function garmentFormFromGarment(garment: Garment): GarmentFormValue {
  return garmentFormFromAttributes(garment, garment);
}

// ---------------------------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------------------------

const isTouched = (value: GarmentFormValue, field: GarmentFormField): boolean =>
  value.touched.includes(field);

const touch = (value: GarmentFormValue, field: GarmentFormField): readonly GarmentFormField[] =>
  isTouched(value, field) ? value.touched : [...value.touched, field];

/** Fills in what follows from the type and the colour, leaving alone what the user has set. */
function withDefaults(value: GarmentFormValue): GarmentFormValue {
  const defaults = subcategoryDefaults(value.subcategory);
  const next: GarmentFormValue = { ...value, category: defaults.category };
  if (!isTouched(value, 'formality')) next.formality = defaults.formality;
  if (!isTouched(value, 'warmth')) next.warmth = defaults.warmth;
  if (!isTouched(value, 'material')) next.material = defaults.material;
  if (!isTouched(value, 'waterproof')) next.waterproof = defaults.waterproof;
  if (!isTouched(value, 'seasons')) next.seasons = defaults.seasons;
  if (!isTouched(value, 'name')) next.name = suggestGarmentName(next);
  return next;
}

/** The values a field can be set to: the value type of that field. */
export type GarmentFormFieldValue<K extends GarmentFormField> = GarmentFormValue[K];

/**
 * The one way to change the form. Sets `field`, records that the user set it, and keeps the
 * rest consistent:
 * - a new **type** fills in the defaults for that type in every field the user has not set, and
 *   moves the category with it;
 * - a new **category** moves the type to the first of that category (unless it already belongs
 *   there), then does the same;
 * - a new **colour** or type renames the piece, until the user has typed a name of their own;
 * - a name cleared back to nothing hands naming back to the form.
 *
 * Returns the same object when nothing changes.
 */
export function setGarmentFormField<K extends GarmentFormField>(
  value: GarmentFormValue,
  field: K,
  next: GarmentFormFieldValue<K>,
): GarmentFormValue {
  if (Object.is(value[field], next)) return value;

  if (field === 'category') {
    const category = next as Category;
    if (SUBCATEGORY_INFO[value.subcategory].category === category) return value;
    const first = subcategoriesFor(category)[0]?.id ?? value.subcategory;
    return withDefaults({ ...value, category, subcategory: first });
  }
  if (field === 'subcategory') {
    return withDefaults({ ...value, subcategory: next as Subcategory, touched: touch(value, 'subcategory') });
  }
  if (field === 'name') {
    const name = next as string;
    if (name.trim().length === 0) {
      // Cleared: the form names the piece again from here on.
      return { ...value, name, touched: value.touched.filter((entry) => entry !== 'name') };
    }
    return { ...value, name, touched: touch(value, 'name') };
  }
  if (field === 'colors') {
    return withDefaults({ ...value, colors: [...(next as GarmentColor[])], touched: touch(value, 'colors') });
  }
  return { ...value, [field]: next, touched: touch(value, field) };
}

/** Whether two form values hold the same data. `touched` is bookkeeping and is ignored. */
export function isSameGarmentForm(a: GarmentFormValue, b: GarmentFormValue): boolean {
  const strip = ({ touched: _touched, ...data }: GarmentFormValue): unknown => data;
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

// ---------------------------------------------------------------------------------------------
// Text inputs
// ---------------------------------------------------------------------------------------------

/** The outcome of reading the price input. */
export type ParsedPrice = { ok: true; value: number | null } | { ok: false };

const MAX_PRICE = 1_000_000;

/**
 * Reads a typed price. Accepts a comma or a point as the decimal mark, spaces and grouping
 * marks ("1 240,50", "1,240.50"), and at most two decimals. Blank is "no price".
 */
export function parsePriceInput(text: string): ParsedPrice {
  const compact = text.replace(/\s+/g, '');
  if (compact.length === 0) return { ok: true, value: null };
  if (!/^\d[\d.,]*$/.test(compact)) return { ok: false };

  // The last mark followed by one or two digits is the decimal mark; every other mark groups thousands.
  const decimal = /^(.*)([.,])(\d{1,2})$/.exec(compact);
  const wholePart = decimal ? (decimal[1] ?? '') : compact;
  const fraction = decimal ? (decimal[3] ?? '') : '';
  if (wholePart.length === 0) return { ok: false };
  if (/[.,]/.test(wholePart) && !/^\d{1,3}([.,]\d{3})+$/.test(wholePart)) return { ok: false };
  // "12.345.6": one mark cannot both group thousands and start the decimals.
  if (decimal && wholePart.includes(decimal[2] ?? '')) return { ok: false };

  const value = Number(`${wholePart.replace(/[.,]/g, '')}.${fraction || '0'}`);
  if (!Number.isFinite(value) || value < 0 || value > MAX_PRICE) return { ok: false };
  return { ok: true, value };
}

/**
 * Formats what is typed into the date input as `YYYY-MM-DD`: keeps the digits and puts the
 * dashes in, so the user only types numbers. `"20260314"` becomes `"2026-03-14"`.
 */
export function formatDateInput(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

// ---------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------

const FIELD_MESSAGES: Record<GarmentFormField, string> = {
  name: 'Give it a name, up to 80 characters.',
  category: 'Choose what kind of piece it is.',
  subcategory: 'Choose a type.',
  colors: 'Pick at least one colour.',
  pattern: 'Choose a pattern.',
  material: 'Choose a material.',
  formality: 'Choose how formal it is.',
  warmth: 'Choose how warm it is.',
  seasons: 'Pick at least one season.',
  waterproof: 'Say whether it is waterproof.',
  fit: 'Choose a fit.',
  brand: 'Keep the brand under 60 characters.',
  price: 'Enter a number, for example 120 or 89.90.',
  purchasedOn: 'Enter a real date as year-month-day, for example 2026-03-14.',
  notes: 'Keep notes under 500 characters.',
};

const ExtrasSchema = GarmentSchema.pick({ brand: true, price: true, purchasedOn: true, notes: true });

const isFormField = (key: unknown): key is GarmentFormField =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(FIELD_MESSAGES, key);

const blankToNull = (text: string): string | null => {
  const clean = text.trim();
  return clean.length > 0 ? clean : null;
};

/** Options for {@link validateGarmentForm}. */
export interface ValidateGarmentFormOptions {
  /** The current day. When given, a purchase date after it is an error. */
  today?: DayKey;
  /** Skip brand, price, purchase date and notes (the purchase advisor has none). Defaults to `false`. */
  attributesOnly?: boolean;
}

/**
 * Checks the form against the shared schemas (`GarmentAttributesSchema`, and the extras of
 * `GarmentSchema`) and returns either the data to store or one message per field.
 *
 * On success `attributes` is exactly what the schema parsed (name trimmed, colours upper-cased),
 * and `extras` has `null` for everything left blank. The category always follows the type.
 */
export function validateGarmentForm(
  value: GarmentFormValue,
  options: ValidateGarmentFormOptions = {},
): GarmentFormResult {
  const errors: GarmentFormErrors = {};

  const knownType = (SUBCATEGORIES as readonly string[]).includes(value.subcategory);
  const parsedAttributes = GarmentAttributesSchema.safeParse({
    name: value.name.trim(),
    category: knownType ? SUBCATEGORY_INFO[value.subcategory].category : value.category,
    subcategory: value.subcategory,
    colors: value.colors,
    pattern: value.pattern,
    material: value.material,
    formality: value.formality,
    warmth: value.warmth,
    seasons: SEASONS.filter((season) => value.seasons.includes(season)),
    waterproof: value.waterproof,
    fit: value.fit,
  });
  if (!parsedAttributes.success) {
    for (const issue of parsedAttributes.error.issues) {
      const field = issue.path[0];
      if (isFormField(field) && errors[field] === undefined) errors[field] = FIELD_MESSAGES[field];
    }
  }

  let extras: GarmentExtras = { brand: null, price: null, purchasedOn: null, notes: null };
  if (!options.attributesOnly) {
    const price = parsePriceInput(value.price);
    if (!price.ok) errors.price = FIELD_MESSAGES.price;

    const purchasedOn = blankToNull(value.purchasedOn);
    if (purchasedOn !== null && !isDayKey(purchasedOn)) errors.purchasedOn = FIELD_MESSAGES.purchasedOn;
    else if (purchasedOn !== null && options.today !== undefined && purchasedOn > options.today) {
      errors.purchasedOn = 'The purchase date cannot be in the future.';
    }

    const parsedExtras = ExtrasSchema.safeParse({
      brand: blankToNull(value.brand),
      price: price.ok ? price.value : null,
      purchasedOn: errors.purchasedOn === undefined ? purchasedOn : null,
      notes: blankToNull(value.notes),
    });
    if (parsedExtras.success) extras = parsedExtras.data;
    else {
      for (const issue of parsedExtras.error.issues) {
        const field = issue.path[0];
        if (isFormField(field) && errors[field] === undefined) errors[field] = FIELD_MESSAGES[field];
      }
    }
  }

  // While the form is still naming the piece, a missing name only means a missing colour. One
  // message, on the field that fixes both.
  if (errors.colors !== undefined && errors.name !== undefined && !value.touched.includes('name')) {
    delete errors.name;
  }

  if (!parsedAttributes.success || Object.keys(errors).length > 0) {
    // A schema failure with no field to pin it on still has to stop the save.
    if (Object.keys(errors).length === 0) errors.name = 'This piece could not be read. Check the details.';
    return { ok: false, errors };
  }
  return { ok: true, attributes: parsedAttributes.data, extras };
}

/** The fields of each group of the form, used to open the group that holds an error. */
export const GARMENT_FORM_GROUPS = {
  basics: ['category', 'subcategory', 'name', 'colors', 'pattern'],
  details: ['material', 'fit', 'formality', 'warmth', 'seasons', 'waterproof'],
  extras: ['brand', 'price', 'purchasedOn', 'notes'],
} as const satisfies Record<string, readonly GarmentFormField[]>;

/** A group of the form. */
export type GarmentFormGroup = keyof typeof GARMENT_FORM_GROUPS;

/** Whether any field of a group has an error. */
export function groupHasError(
  group: GarmentFormGroup,
  errors: GarmentFormErrors | null | undefined,
): boolean {
  if (!errors) return false;
  return (GARMENT_FORM_GROUPS[group] as readonly GarmentFormField[]).some(
    (field) => errors[field] !== undefined,
  );
}

/** The first field with an error, in form order, for focusing or scrolling to it. */
export function firstErrorField(errors: GarmentFormErrors | null | undefined): GarmentFormField | null {
  if (!errors) return null;
  const order: readonly GarmentFormField[] = [...GARMENT_ATTRIBUTE_FIELDS, ...GARMENT_EXTRA_FIELDS];
  return order.find((field) => errors[field] !== undefined) ?? null;
}
