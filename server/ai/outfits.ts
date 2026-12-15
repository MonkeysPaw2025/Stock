/**
 * Request-bound rules for anything a model returns that refers to wardrobe garments.
 *
 * A model can only be asked, not forced, to use real ids and to build wearable outfits, so every
 * id list and outfit goes through here before it leaves the server:
 * - ids that are not in the request are removed;
 * - an outfit is dropped when fewer than two valid ids remain, when it lists an id twice, when it
 *   is structurally impossible, when it lacks a required garment, or when it repeats a set the user
 *   has already seen (or an earlier outfit of the same reply).
 *
 * "Structurally impossible" follows the on-device engine's slot rules: at most one bottom, one pair
 * of shoes and one one-piece; a one-piece replaces both the top and the bottom, so it cannot be
 * combined with a bottom or a base-layer top (a mid layer or outerwear over it is fine).
 */
import type { AiOutfit, GarmentSummary } from '../../src/shared/api';
import { SUBCATEGORY_INFO } from '../../src/shared/taxonomy';
import { multiLine, singleLine } from './coerce';

/** Field limits of `AiOutfitSchema`, restated here because zod schemas do not expose them as constants. */
const NAME_MAX = 60;
const RATIONALE_MAX = 400;
const MIN_ITEMS = 2;
const MAX_ITEMS = 8;

/** An outfit as proposed, before any rule has been applied. */
export interface OutfitCandidate {
  readonly name: string;
  readonly itemIds: readonly string[];
  readonly rationale: string;
}

/** What the candidates are checked against. */
export interface OutfitRules {
  /** The wardrobe sent with the request: the only source of valid ids. */
  readonly garments: readonly Pick<GarmentSummary, 'id' | 'subcategory'>[];
  /** Ids every outfit must contain. */
  readonly mustIncludeIds?: readonly string[];
  /** Id sets (any order) that must not be returned again. */
  readonly avoidItemSets?: readonly (readonly string[])[];
  /** Most outfits to return. */
  readonly limit: number;
}

/** Why a candidate was dropped. */
export type OutfitRejection =
  | 'too_few_items'
  | 'duplicate_ids'
  | 'impossible_structure'
  | 'missing_required'
  | 'already_seen'
  | 'no_rationale';

/** Verdict on one candidate. */
export type OutfitVerdict =
  { readonly ok: true; readonly outfit: AiOutfit } | { readonly ok: false; readonly reason: OutfitRejection };

/** Order-independent identity of a set of ids. */
export function itemSetKey(ids: readonly string[]): string {
  return [...new Set(ids)].sort().join('\u0000');
}

/** Ids from `ids` that exist in `known`, first occurrence only, at most `max`. */
export function filterKnownIds(ids: readonly string[], known: ReadonlySet<string>, max: number): string[] {
  const kept: string[] = [];
  for (const id of ids) {
    if (kept.length === max) break;
    if (known.has(id) && !kept.includes(id)) kept.push(id);
  }
  return kept;
}

/** Whether a set of garments can be worn together at all (see the file header for the rules). */
export function isWearableTogether(garments: readonly Pick<GarmentSummary, 'subcategory'>[]): boolean {
  let bottoms = 0;
  let shoes = 0;
  let onePieces = 0;
  let baseTops = 0;
  for (const garment of garments) {
    const info = SUBCATEGORY_INFO[garment.subcategory];
    switch (info.category) {
      case 'bottom':
        bottoms += 1;
        break;
      case 'shoes':
        shoes += 1;
        break;
      case 'onepiece':
        onePieces += 1;
        break;
      case 'top':
        if (info.layer !== 'mid') baseTops += 1;
        break;
      case 'outerwear':
      case 'accessory':
        break;
    }
  }
  if (bottoms > 1 || shoes > 1 || onePieces > 1) return false;
  return onePieces === 0 || (bottoms === 0 && baseTops === 0);
}

/**
 * Apply every rule to one candidate. `seen` holds the id-set keys that may not be returned
 * (avoided sets and outfits already accepted); `position` is the 1-based slot the outfit would
 * take, used to name an outfit that came without a name.
 */
export function judgeOutfit(
  candidate: OutfitCandidate,
  rules: OutfitRules,
  byId: ReadonlyMap<string, Pick<GarmentSummary, 'id' | 'subcategory'>>,
  seen: ReadonlySet<string>,
  position: number,
): OutfitVerdict {
  const knownIds = candidate.itemIds.filter((id) => byId.has(id));
  if (new Set(knownIds).size !== knownIds.length) return { ok: false, reason: 'duplicate_ids' };

  const itemIds = knownIds.slice(0, MAX_ITEMS);
  if (itemIds.length < MIN_ITEMS) return { ok: false, reason: 'too_few_items' };

  const garments = itemIds.flatMap((id) => byId.get(id) ?? []);
  if (!isWearableTogether(garments)) return { ok: false, reason: 'impossible_structure' };

  if ((rules.mustIncludeIds ?? []).some((id) => !itemIds.includes(id))) {
    return { ok: false, reason: 'missing_required' };
  }
  if (seen.has(itemSetKey(itemIds))) return { ok: false, reason: 'already_seen' };

  const rationale = multiLine(candidate.rationale, RATIONALE_MAX);
  if (rationale === '') return { ok: false, reason: 'no_rationale' };

  const name = singleLine(candidate.name, NAME_MAX);
  return { ok: true, outfit: { name: name === '' ? `Outfit ${position}` : name, itemIds, rationale } };
}

/**
 * The outfits from `candidates` that pass every rule, in order, at most `rules.limit`. Running it
 * again on its own output returns the same outfits.
 */
export function sanitizeOutfits(candidates: readonly OutfitCandidate[], rules: OutfitRules): AiOutfit[] {
  const byId = new Map(rules.garments.map((garment) => [garment.id, garment]));
  const seen = new Set((rules.avoidItemSets ?? []).map(itemSetKey));
  const outfits: AiOutfit[] = [];
  for (const candidate of candidates) {
    if (outfits.length >= rules.limit) break;
    const verdict = judgeOutfit(candidate, rules, byId, seen, outfits.length + 1);
    if (!verdict.ok) continue;
    outfits.push(verdict.outfit);
    seen.add(itemSetKey(verdict.outfit.itemIds));
  }
  return outfits;
}
