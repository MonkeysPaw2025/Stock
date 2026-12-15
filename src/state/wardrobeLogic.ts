/**
 * The wardrobe's rules as pure functions: given the current data and an input, return the next
 * data and a result. No React, no storage, no clock, no id source; those arrive through
 * `MutationContext`, which is what makes every rule here unit-testable.
 *
 * Invariants these functions keep (and `normalizeWardrobe` restores for imported data):
 * - ids are unique within their collection;
 * - an outfit has two to ten distinct pieces, all of them in the wardrobe;
 * - a plan points at an existing outfit, and there is at most one plan per day;
 * - a wear log has at least one piece, all of them in the wardrobe, and its `outfitId` is either
 *   `null` or an existing outfit.
 *
 * The actions also never produce two outfits with the same set of pieces: saving returns the
 * existing one, editing into an existing set is refused, and a deletion that shrinks an outfit
 * into a copy of another folds the two together. (Imported data may still contain such pairs;
 * they are left alone rather than guessed at.)
 *
 * A function that changes nothing returns the very same `data` object, so callers can skip the
 * store update. Untouched collections keep their array identity.
 */
import { outfitKey } from '@/engine';
import { DEMO_GARMENTS } from '@/shared/demo';
import { GarmentSchema, OutfitSchema, PlanEntrySchema, WearLogSchema } from '@/shared/domain';
import type { DayKey, Garment, Outfit, PlanEntry, WearLog } from '@/shared/domain';

import { StoreValidationError, validated } from './errors';
import type {
  GarmentPatch,
  LogWearInput,
  NewGarmentInput,
  OutfitPatch,
  SaveOutfitInput,
  SetPlanInput,
  WardrobeData,
  WearLogPatch,
} from './types';

/** The impure inputs of a mutation. */
export interface MutationContext {
  /** Returns a new unique id. */
  newId: () => string;
  /** Returns the current time as an ISO string. */
  now: () => string;
}

/** Fewest pieces an outfit can have. */
export const MIN_OUTFIT_ITEMS = 2;

/** The wardrobe before anything is added. */
export const EMPTY_WARDROBE: WardrobeData = { garments: [], outfits: [], wearLogs: [], plans: [] };

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/** Trims optional text; empty and missing both become `null`. */
function cleanText(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

/** Copies the keys of a patch whose value is not `undefined`. */
function definedOnly<T extends object>(patch: T): Partial<T> {
  const result: Partial<T> = {};
  for (const key of Object.keys(patch) as (keyof T)[]) {
    if (patch[key] !== undefined) result[key] = patch[key];
  }
  return result;
}

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/** Distinct ids, in order, that name a garment in the wardrobe. */
function knownItemIds(ids: readonly string[], garments: readonly Garment[]): string[] {
  const known = new Set(garments.map((garment) => garment.id));
  return unique(ids).filter((id) => known.has(id));
}

// Order-independent identity of a set of pieces: two outfits with the same key are the same
// outfit. This is the engine's function, so "already saved" here and "already shown" in the
// generator (`GeneratedOutfit.key`, `excludeKeys`) always mean the same thing.
export { outfitKey };

const byDate = (a: PlanEntry, b: PlanEntry): number => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

function replaceById<T extends { id: string }>(items: readonly T[], next: T): T[] {
  return items.map((item) => (item.id === next.id ? next : item));
}

// ---------------------------------------------------------------------------------------------
// Garments
// ---------------------------------------------------------------------------------------------

function buildGarment(input: NewGarmentInput, context: MutationContext, now: string): Garment {
  return validated(
    GarmentSchema,
    {
      ...input,
      name: input.name.trim(),
      id: context.newId(),
      imageRef: input.imageRef ?? null,
      brand: cleanText(input.brand),
      price: input.price ?? null,
      purchasedOn: input.purchasedOn ?? null,
      notes: cleanText(input.notes),
      favorite: false,
      inLaundry: false,
      archived: false,
      source: input.source ?? 'manual',
      createdAt: now,
      updatedAt: now,
    },
    'garment',
  );
}

/** Adds garments. Either all of them are added or, if one is invalid, none. */
export function addGarments(
  data: WardrobeData,
  inputs: readonly NewGarmentInput[],
  context: MutationContext,
): { data: WardrobeData; garments: Garment[] } {
  if (inputs.length === 0) return { data, garments: [] };
  const now = context.now();
  const garments = inputs.map((input) => buildGarment(input, context, now));
  return { data: { ...data, garments: [...data.garments, ...garments] }, garments };
}

/**
 * Changes a garment and stamps `updatedAt`. A patch that changes nothing leaves the garment (and
 * its timestamp) alone.
 *
 * @returns The garment after the change, or `null` when the id is unknown.
 */
export function updateGarment(
  data: WardrobeData,
  id: string,
  patch: GarmentPatch,
  context: MutationContext,
): { data: WardrobeData; garment: Garment | null } {
  const existing = data.garments.find((garment) => garment.id === id);
  if (!existing) return { data, garment: null };
  const changes = definedOnly(patch);
  if ('brand' in changes) changes.brand = cleanText(changes.brand);
  if ('notes' in changes) changes.notes = cleanText(changes.notes);
  if (typeof changes.name === 'string') changes.name = changes.name.trim();

  const candidate = validated(
    GarmentSchema,
    {
      ...existing,
      ...changes,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: existing.updatedAt,
    },
    'garment',
  );
  if (JSON.stringify(candidate) === JSON.stringify(existing)) return { data, garment: existing };
  const garment: Garment = { ...candidate, updatedAt: context.now() };
  return { data: { ...data, garments: replaceById(data.garments, garment) }, garment };
}

/**
 * Removes garments and everything that depended on them:
 * - the ids are taken out of every outfit; an outfit left with fewer than two pieces is deleted;
 * - plans for deleted outfits are deleted;
 * - an outfit that shrinks into exactly the pieces of another outfit is folded into that one
 *   instead of leaving two identical outfits: its plans and wear logs move to the outfit that
 *   stays, and so does its favourite flag;
 * - wear logs are history and are kept, minus the removed pieces; a log left with no pieces is
 *   deleted, and a log of a deleted outfit keeps its pieces but loses its `outfitId`.
 *
 * @returns The removed garments, so the caller can delete their image files.
 */
export function removeGarments(
  data: WardrobeData,
  ids: readonly string[],
  context: MutationContext,
): { data: WardrobeData; removed: Garment[] } {
  const targets = new Set(ids);
  const removed = data.garments.filter((garment) => targets.has(garment.id));
  if (removed.length === 0) return { data, removed };
  const gone = new Set(removed.map((garment) => garment.id));
  const now = context.now();
  const losesPieces = (outfit: Outfit): boolean => outfit.itemIds.some((itemId) => gone.has(itemId));

  // Outfits the removal does not touch keep their place; a shrunken outfit that ends up with the
  // same pieces as one of them (or as an earlier shrunken one) is folded into it.
  const keptByKey = new Map<string, string>();
  for (const outfit of data.outfits) {
    if (losesPieces(outfit)) continue;
    const key = outfitKey(outfit.itemIds);
    if (!keptByKey.has(key)) keptByKey.set(key, outfit.id);
  }

  const deletedOutfitIds = new Set<string>();
  /** Folded outfit id -> id of the outfit with the same pieces that stays. */
  const foldedInto = new Map<string, string>();
  const inheritsFavorite = new Set<string>();
  let outfitsChanged = false;
  let outfits: Outfit[] = [];
  for (const outfit of data.outfits) {
    if (!losesPieces(outfit)) {
      outfits.push(outfit);
      continue;
    }
    outfitsChanged = true;
    const itemIds = outfit.itemIds.filter((itemId) => !gone.has(itemId));
    if (itemIds.length < MIN_OUTFIT_ITEMS) {
      deletedOutfitIds.add(outfit.id);
      continue;
    }
    const key = outfitKey(itemIds);
    const twin = keptByKey.get(key);
    if (twin !== undefined) {
      foldedInto.set(outfit.id, twin);
      if (outfit.favorite) inheritsFavorite.add(twin);
      continue;
    }
    keptByKey.set(key, outfit.id);
    outfits.push({ ...outfit, itemIds, updatedAt: now });
  }
  if (inheritsFavorite.size > 0) {
    outfits = outfits.map((outfit) =>
      inheritsFavorite.has(outfit.id) && !outfit.favorite
        ? { ...outfit, favorite: true, updatedAt: now }
        : outfit,
    );
  }

  /** Where a reference to an outfit points after the removal: unchanged, moved, or `null` (gone). */
  const outfitAfter = (outfitId: string): string | null =>
    deletedOutfitIds.has(outfitId) ? null : (foldedInto.get(outfitId) ?? outfitId);

  let wearLogsChanged = false;
  const wearLogs: WearLog[] = [];
  for (const log of data.wearLogs) {
    const losesItems = log.itemIds.some((itemId) => gone.has(itemId));
    const outfitId = log.outfitId === null ? null : outfitAfter(log.outfitId);
    if (!losesItems && outfitId === log.outfitId) {
      wearLogs.push(log);
      continue;
    }
    wearLogsChanged = true;
    const itemIds = losesItems ? log.itemIds.filter((itemId) => !gone.has(itemId)) : log.itemIds;
    if (itemIds.length === 0) continue;
    wearLogs.push({ ...log, itemIds, outfitId });
  }

  let plans = data.plans;
  if (deletedOutfitIds.size > 0 || foldedInto.size > 0) {
    let plansChanged = false;
    const next: PlanEntry[] = [];
    for (const plan of data.plans) {
      const outfitId = outfitAfter(plan.outfitId);
      if (outfitId !== plan.outfitId) plansChanged = true;
      if (outfitId === null) continue;
      next.push(outfitId === plan.outfitId ? plan : { ...plan, outfitId });
    }
    if (plansChanged) plans = next;
  }

  return {
    data: {
      garments: data.garments.filter((garment) => !gone.has(garment.id)),
      outfits: outfitsChanged ? outfits : data.outfits,
      wearLogs: wearLogsChanged ? wearLogs : data.wearLogs,
      plans,
    },
    removed,
  };
}

/**
 * Adds the demo capsule: every demo piece whose name is not already in the wardrobe, tagged with
 * source `demo`.
 */
export function addDemoGarments(
  data: WardrobeData,
  context: MutationContext,
): { data: WardrobeData; added: number } {
  const names = new Set(data.garments.map((garment) => garment.name));
  const missing = DEMO_GARMENTS.filter((attributes) => !names.has(attributes.name));
  const result = addGarments(
    data,
    missing.map((attributes) => ({ ...attributes, source: 'demo' as const })),
    context,
  );
  return { data: result.data, added: result.garments.length };
}

// ---------------------------------------------------------------------------------------------
// Outfits
// ---------------------------------------------------------------------------------------------

function requireOutfitItems(itemIds: readonly string[], garments: readonly Garment[]): string[] {
  const known = knownItemIds(itemIds, garments);
  if (known.length < MIN_OUTFIT_ITEMS) {
    throw new StoreValidationError('An outfit needs at least two pieces from your wardrobe.');
  }
  return known;
}

/**
 * Saves an outfit. If an outfit with exactly the same set of pieces already exists, that one is
 * returned untouched and nothing is added.
 *
 * @throws StoreValidationError when fewer than two of the pieces are in the wardrobe, or a field
 * is invalid.
 */
export function saveOutfit(
  data: WardrobeData,
  input: SaveOutfitInput,
  context: MutationContext,
): { data: WardrobeData; outfit: Outfit; created: boolean } {
  const itemIds = requireOutfitItems(input.itemIds, data.garments);
  const key = outfitKey(itemIds);
  const existing = data.outfits.find((outfit) => outfitKey(outfit.itemIds) === key);
  if (existing) return { data, outfit: existing, created: false };

  const now = context.now();
  const outfit = validated(
    OutfitSchema,
    {
      id: context.newId(),
      name: input.name.trim(),
      itemIds,
      occasion: input.occasion,
      source: input.source,
      rationale: cleanText(input.rationale),
      favorite: false,
      createdAt: now,
      updatedAt: now,
    },
    'outfit',
  );
  return { data: { ...data, outfits: [...data.outfits, outfit] }, outfit, created: true };
}

/**
 * Changes an outfit and stamps `updatedAt`. New `itemIds` go through the same rules as
 * `saveOutfit` (distinct, in the wardrobe, at least two), and may not turn the outfit into a
 * copy of another one.
 *
 * @returns The outfit after the change, or `null` when the id is unknown.
 * @throws StoreValidationError when the new pieces are too few, a field is invalid, or another
 * outfit already has exactly those pieces.
 */
export function updateOutfit(
  data: WardrobeData,
  id: string,
  patch: OutfitPatch,
  context: MutationContext,
): { data: WardrobeData; outfit: Outfit | null } {
  const existing = data.outfits.find((outfit) => outfit.id === id);
  if (!existing) return { data, outfit: null };
  const changes = definedOnly(patch);
  if (changes.itemIds) {
    changes.itemIds = requireOutfitItems(changes.itemIds, data.garments);
    const key = outfitKey(changes.itemIds);
    // Reordering the same pieces is always fine; only a change of the set can collide.
    const collides =
      key !== outfitKey(existing.itemIds) &&
      data.outfits.some((outfit) => outfit.id !== id && outfitKey(outfit.itemIds) === key);
    if (collides) throw new StoreValidationError('You already have an outfit with these pieces.');
  }
  if ('rationale' in changes) changes.rationale = cleanText(changes.rationale);
  if (typeof changes.name === 'string') changes.name = changes.name.trim();

  const candidate = validated(OutfitSchema, { ...existing, ...changes }, 'outfit');
  if (JSON.stringify(candidate) === JSON.stringify(existing)) return { data, outfit: existing };
  const outfit: Outfit = { ...candidate, updatedAt: context.now() };
  return { data: { ...data, outfits: replaceById(data.outfits, outfit) }, outfit };
}

/**
 * Removes an outfit. Its plans go with it; wear logs keep their pieces and lose the `outfitId`.
 */
export function removeOutfit(data: WardrobeData, id: string): { data: WardrobeData; removed: boolean } {
  if (!data.outfits.some((outfit) => outfit.id === id)) return { data, removed: false };
  const hasPlans = data.plans.some((plan) => plan.outfitId === id);
  const hasLogs = data.wearLogs.some((log) => log.outfitId === id);
  return {
    data: {
      garments: data.garments,
      outfits: data.outfits.filter((outfit) => outfit.id !== id),
      plans: hasPlans ? data.plans.filter((plan) => plan.outfitId !== id) : data.plans,
      wearLogs: hasLogs
        ? data.wearLogs.map((log) => (log.outfitId === id ? { ...log, outfitId: null } : log))
        : data.wearLogs,
    },
    removed: true,
  };
}

// ---------------------------------------------------------------------------------------------
// Wear history
// ---------------------------------------------------------------------------------------------

function requireWornItems(itemIds: readonly string[], garments: readonly Garment[]): string[] {
  const known = knownItemIds(itemIds, garments);
  if (known.length === 0) throw new StoreValidationError('Choose at least one piece from your wardrobe.');
  return known;
}

const existingOutfitId = (outfitId: string | null, outfits: readonly Outfit[]): string | null =>
  outfitId !== null && outfits.some((outfit) => outfit.id === outfitId) ? outfitId : null;

/**
 * Records something worn on a day. Several logs on one day are allowed.
 *
 * @throws StoreValidationError when none of the pieces are in the wardrobe, or a field is invalid.
 */
export function logWear(
  data: WardrobeData,
  input: LogWearInput,
  context: MutationContext,
): { data: WardrobeData; wearLog: WearLog } {
  const wearLog = validated(
    WearLogSchema,
    {
      id: context.newId(),
      date: input.date,
      itemIds: requireWornItems(input.itemIds, data.garments),
      outfitId: existingOutfitId(input.outfitId, data.outfits),
      occasion: input.occasion,
      rating: input.rating,
      note: cleanText(input.note),
      createdAt: context.now(),
    },
    'wear log',
  );
  return { data: { ...data, wearLogs: [...data.wearLogs, wearLog] }, wearLog };
}

/**
 * Changes a wear log.
 *
 * @returns The log after the change, or `null` when the id is unknown.
 */
export function updateWearLog(
  data: WardrobeData,
  id: string,
  patch: WearLogPatch,
): { data: WardrobeData; wearLog: WearLog | null } {
  const existing = data.wearLogs.find((log) => log.id === id);
  if (!existing) return { data, wearLog: null };
  const changes = definedOnly(patch);
  if (changes.itemIds) changes.itemIds = requireWornItems(changes.itemIds, data.garments);
  if ('outfitId' in changes) changes.outfitId = existingOutfitId(changes.outfitId ?? null, data.outfits);
  if ('note' in changes) changes.note = cleanText(changes.note);

  const wearLog = validated(WearLogSchema, { ...existing, ...changes }, 'wear log');
  if (JSON.stringify(wearLog) === JSON.stringify(existing)) return { data, wearLog: existing };
  return { data: { ...data, wearLogs: replaceById(data.wearLogs, wearLog) }, wearLog };
}

/** Removes a wear log. */
export function removeWearLog(data: WardrobeData, id: string): { data: WardrobeData; removed: boolean } {
  if (!data.wearLogs.some((log) => log.id === id)) return { data, removed: false };
  return { data: { ...data, wearLogs: data.wearLogs.filter((log) => log.id !== id) }, removed: true };
}

// ---------------------------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------------------------

/**
 * Plans an outfit for a day, replacing whatever was planned for that day.
 *
 * @throws StoreValidationError when the outfit does not exist, or a field is invalid.
 */
export function setPlan(
  data: WardrobeData,
  input: SetPlanInput,
  context: MutationContext,
): { data: WardrobeData; plan: PlanEntry } {
  if (!data.outfits.some((outfit) => outfit.id === input.outfitId)) {
    throw new StoreValidationError('That outfit no longer exists.');
  }
  const plan = validated(
    PlanEntrySchema,
    {
      id: context.newId(),
      date: input.date,
      outfitId: input.outfitId,
      occasion: input.occasion,
      note: cleanText(input.note),
      createdAt: context.now(),
    },
    'plan',
  );
  const plans = [...data.plans.filter((existing) => existing.date !== plan.date), plan].sort(byDate);
  return { data: { ...data, plans }, plan };
}

/** Clears the plan for a day. */
export function removePlan(data: WardrobeData, date: DayKey): { data: WardrobeData; removed: boolean } {
  if (!data.plans.some((plan) => plan.date === date)) return { data, removed: false };
  return { data: { ...data, plans: data.plans.filter((plan) => plan.date !== date) }, removed: true };
}

// ---------------------------------------------------------------------------------------------
// Whole-wardrobe repair
// ---------------------------------------------------------------------------------------------

function dedupeById<T extends { id: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

/**
 * Restores the invariants listed at the top of this file for data that did not come through the
 * actions: a restored backup, or a persisted blob that lost records to validation.
 *
 * Applies the same rules as deleting would: links to missing records are cut, and whatever
 * cannot stand without them (an outfit with one piece left, a plan without its outfit, a log
 * with no pieces) is dropped.
 *
 * @returns The repaired data and how many records were dropped.
 */
export function normalizeWardrobe(data: WardrobeData): { data: WardrobeData; dropped: number } {
  const garments = dedupeById(data.garments);
  const garmentIds = new Set(garments.map((garment) => garment.id));

  const outfits: Outfit[] = [];
  for (const outfit of dedupeById(data.outfits)) {
    const itemIds = unique(outfit.itemIds).filter((itemId) => garmentIds.has(itemId));
    if (itemIds.length < MIN_OUTFIT_ITEMS) continue;
    outfits.push(itemIds.length === outfit.itemIds.length ? outfit : { ...outfit, itemIds });
  }
  const outfitIds = new Set(outfits.map((outfit) => outfit.id));

  // Later entries win, matching `setPlan`, which replaces the plan for a day.
  const planByDate = new Map<DayKey, PlanEntry>();
  for (const plan of dedupeById(data.plans)) {
    if (outfitIds.has(plan.outfitId)) planByDate.set(plan.date, plan);
  }
  const plans = [...planByDate.values()].sort(byDate);

  const wearLogs: WearLog[] = [];
  for (const log of dedupeById(data.wearLogs)) {
    const itemIds = unique(log.itemIds).filter((itemId) => garmentIds.has(itemId));
    if (itemIds.length === 0) continue;
    const outfitId = log.outfitId !== null && outfitIds.has(log.outfitId) ? log.outfitId : null;
    wearLogs.push(
      itemIds.length === log.itemIds.length && outfitId === log.outfitId
        ? log
        : { ...log, itemIds, outfitId },
    );
  }

  const dropped =
    data.garments.length -
    garments.length +
    (data.outfits.length - outfits.length) +
    (data.plans.length - plans.length) +
    (data.wearLogs.length - wearLogs.length);
  return { data: { garments, outfits, wearLogs, plans }, dropped };
}

/** Image refs used by `before` that `after` no longer uses. */
export function orphanedImageRefs(before: readonly Garment[], after: readonly Garment[]): string[] {
  const kept = new Set<string>();
  for (const garment of after) if (garment.imageRef !== null) kept.add(garment.imageRef);
  const orphaned = new Set<string>();
  for (const garment of before) {
    if (garment.imageRef !== null && !kept.has(garment.imageRef)) orphaned.add(garment.imageRef);
  }
  return [...orphaned];
}
