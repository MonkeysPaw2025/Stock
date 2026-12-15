/**
 * Small text utilities shared by the modules that write user-facing sentences. Internal to the
 * engine: not part of the public barrel.
 */
import type { GarmentAttributes } from '@/shared/domain';
import { SUBCATEGORY_INFO, type Occasion } from '@/shared/taxonomy';

/** Joins items as prose: `"a"`, `"a and b"`, `"a, b and c"`. */
export function joinList(items: readonly string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;
}

/**
 * Lower-cases the first letter so a name can sit mid-sentence, unless the word looks like an
 * acronym or a styled brand (second character is upper-case or a digit).
 */
export function lowerFirst(text: string): string {
  const first = text.charAt(0);
  const second = text.charAt(1);
  if (first === '' || first === first.toLowerCase()) return text;
  if (second !== '' && second === second.toUpperCase() && second !== second.toLowerCase()) return text;
  if (/\d/.test(second)) return text;
  return first.toLowerCase() + text.slice(1);
}

/** Upper-cases the first letter. */
export function upperFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Cuts text to at most `max` characters, ending with an ellipsis when something was removed. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 1) return text.slice(0, Math.max(0, max));
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/** `"1 piece"`, `"3 pieces"`. Pass `pluralForm` for irregular nouns. */
export function countNoun(count: number, singular: string, pluralForm?: string): string {
  return `${count} ${count === 1 ? singular : (pluralForm ?? `${singular}s`)}`;
}

type Nameable = Pick<GarmentAttributes, 'name' | 'colors' | 'subcategory'>;

/** The dominant colour name of a garment, lower-cased for prose (`"navy"`, `"light blue"`). */
export function colorWord(garment: Pick<GarmentAttributes, 'colors'>): string {
  return (garment.colors[0]?.name ?? 'neutral').toLowerCase();
}

/** Subcategory label in prose form (`"t-shirt"`, `"dress shoes"`, `"parka"`). */
export function kindWord(garment: Pick<GarmentAttributes, 'subcategory'>): string {
  const label = SUBCATEGORY_INFO[garment.subcategory].label;
  // "Parka / puffer" and "Hat / cap" read better as their first alternative.
  return (label.split('/')[0] ?? label).trim().toLowerCase();
}

/** Longest garment name that is quoted as-is before falling back to a generated short form. */
const MAX_NATURAL_NAME = 28;

/**
 * A compact way to refer to a garment: its own name when that is short, otherwise colour plus
 * kind (`"navy blazer"`). Keeps the user's capitalisation.
 */
export function shortName(garment: Nameable): string {
  const name = garment.name.trim();
  if (name.length > 0 && name.length <= MAX_NATURAL_NAME) return name;
  return upperFirst(`${colorWord(garment)} ${kindWord(garment)}`);
}

/** {@link shortName} prepared for the middle of a sentence. */
export function nameInSentence(garment: Nameable): string {
  return lowerFirst(shortName(garment));
}

/** `"the navy blazer"`. */
export function theName(garment: Nameable): string {
  return `the ${nameInSentence(garment)}`;
}

/**
 * Whether a garment's name is grammatically plural (`"Beige chinos"`, `"Black oxfords"`), so
 * sentences can agree with it: "the chinos are", "the blazer is".
 */
export function isPluralName(garment: Nameable): boolean {
  switch (garment.subcategory) {
    case 'jeans':
    case 'trousers':
    case 'chinos':
    case 'shorts':
    case 'leggings':
    case 'joggers':
    case 'sneakers':
    case 'boots':
    case 'loafers':
    case 'dress_shoes':
    case 'sandals':
    case 'heels':
    case 'flats':
    case 'gloves':
    case 'sunglasses':
      return true;
    default:
      return false;
  }
}

/** Picks the verb form that agrees with the garment name: `verb(g, 'is', 'are')`. */
export function verb(garment: Nameable, singular: string, pluralForm: string): string {
  return isPluralName(garment) ? pluralForm : singular;
}

/** An occasion as it reads after "for": "for work", "for a date", "for a formal occasion". */
export function occasionPhrase(occasion: Occasion): string {
  switch (occasion) {
    case 'everyday':
      return 'an everyday look';
    case 'work':
      return 'work';
    case 'smart_casual':
      return 'a smart casual plan';
    case 'date':
      return 'a date';
    case 'formal':
      return 'a formal occasion';
    case 'party':
      return 'a party';
    case 'active':
      return 'being active';
    case 'lounge':
      return 'a day at home';
    case 'travel':
      return 'travel';
  }
}

/**
 * A count of garments of one kind, in prose: `"3 sweaters"`, `"2 pairs of jeans"`, `"1 dress"`,
 * `"4 scarves"`.
 */
export function countOfKind(
  count: number,
  garment: Pick<GarmentAttributes, 'subcategory' | 'name' | 'colors'>,
): string {
  const kind = kindWord(garment);
  if (isPluralName(garment)) return `${countNoun(count, 'pair')} of ${kind}`;
  if (count === 1) return `1 ${kind}`;
  if (kind === 'scarf') return `${count} scarves`;
  if (kind === 'jewelry') return `${count} pieces of jewelry`;
  if (/(s|x|sh|ch)$/.test(kind)) return `${count} ${kind}es`;
  return `${count} ${kind}s`;
}
