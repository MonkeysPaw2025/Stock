/**
 * The rules behind the generator, the builder and the outfit page. Pure: the screens bind these
 * to the stores and the clock.
 */
import { addDays, daysBetween, describeOutfit, formatDaysAgo, outfitKey, slotOf, sortBySlot } from '@/engine';
import type { Slot, WardrobeDiagnosis } from '@/engine';
import type { DayKey, Garment, Outfit, OutfitContext, PlanEntry, WearLog } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';

// ---------------------------------------------------------------------------------------------
// The builder's rows
// ---------------------------------------------------------------------------------------------

/** The rows of the builder, in the order they are shown: head to toe, then the extras. */
export type BuilderRowId = 'top' | 'bottom' | 'layer' | 'shoes' | 'accessory';

/** One row of the builder: which pieces it holds and how many. */
export interface BuilderRow {
  id: BuilderRowId;
  /** The row's name. */
  label: string;
  /** What the row says while it is empty. */
  prompt: string;
  /** Title of the picker the row opens. */
  pickerTitle: string;
  /** The outfit slots whose pieces live in this row. */
  slots: readonly Slot[];
  /** Most pieces the row takes. With 1, picking another piece replaces the one there. */
  max: number;
}

/**
 * The builder's rows. A top can be a shirt over a tee (two pieces); layers are a knit, a blazer
 * and a coat at most; four accessories. Together they never exceed {@link MAX_OUTFIT_ITEMS}.
 */
export const BUILDER_ROWS: readonly BuilderRow[] = [
  {
    id: 'top',
    label: 'Top or one-piece',
    prompt: 'A tee, a shirt, a dress',
    pickerTitle: 'Choose a top or one-piece',
    slots: ['top', 'onepiece'],
    max: 2,
  },
  {
    id: 'bottom',
    label: 'Bottom',
    prompt: 'Trousers, jeans, a skirt',
    pickerTitle: 'Choose a bottom',
    slots: ['bottom'],
    max: 1,
  },
  {
    id: 'layer',
    label: 'Layer',
    prompt: 'A knit, a blazer, a coat',
    pickerTitle: 'Choose layers',
    slots: ['midlayer', 'outerwear'],
    max: 3,
  },
  { id: 'shoes', label: 'Shoes', prompt: 'One pair', pickerTitle: 'Choose shoes', slots: ['shoes'], max: 1 },
  {
    id: 'accessory',
    label: 'Accessories',
    prompt: 'A belt, a bag, a scarf',
    pickerTitle: 'Choose accessories',
    slots: ['accessory'],
    max: 4,
  },
];

/** Most pieces an outfit can hold (the outfit schema's limit). */
export const MAX_OUTFIT_ITEMS = 10;
/** Fewest pieces a saved outfit can have. */
export const MIN_SAVED_ITEMS = 2;

const ROW_OF_SLOT: Record<Slot, BuilderRowId> = {
  top: 'top',
  onepiece: 'top',
  bottom: 'bottom',
  midlayer: 'layer',
  outerwear: 'layer',
  shoes: 'shoes',
  accessory: 'accessory',
};

/** The builder row a garment belongs in. */
export function rowOf(garment: Pick<Garment, 'subcategory'>): BuilderRowId {
  return ROW_OF_SLOT[slotOf(garment)];
}

/** The outfit's garments by builder row, each row in display order. Every row is present. */
export function groupByRow<T extends Pick<Garment, 'subcategory'>>(
  garments: readonly T[],
): Record<BuilderRowId, T[]> {
  const rows: Record<BuilderRowId, T[]> = { top: [], bottom: [], layer: [], shoes: [], accessory: [] };
  for (const garment of sortBySlot(garments)) rows[rowOf(garment)].push(garment);
  return rows;
}

/**
 * The outfit after a row's picker has answered: the row's pieces become `chosenIds` (unknown ids
 * and pieces of other rows are ignored, and the row's limit applies), every other row is kept,
 * and the whole list comes back in display order.
 */
export function setRowPieces(
  itemIds: readonly string[],
  row: BuilderRow,
  chosenIds: readonly string[],
  garments: readonly Garment[],
): string[] {
  const index = new Map(garments.map((garment) => [garment.id, garment]));
  const kept: Garment[] = [];
  for (const id of new Set(itemIds)) {
    const garment = index.get(id);
    if (garment && rowOf(garment) !== row.id) kept.push(garment);
  }
  const chosen: Garment[] = [];
  for (const id of new Set(chosenIds)) {
    const garment = index.get(id);
    if (garment && rowOf(garment) === row.id && chosen.length < row.max) chosen.push(garment);
  }
  return sortBySlot([...kept, ...chosen])
    .slice(0, MAX_OUTFIT_ITEMS)
    .map((garment) => garment.id);
}

/** The outfit without one piece. */
export function withoutPiece(itemIds: readonly string[], id: string): string[] {
  return itemIds.filter((entry) => entry !== id);
}

/** The ids that are still in the wardrobe, once each, in display order. */
export function knownItemIds(itemIds: readonly string[], garments: readonly Garment[]): string[] {
  const index = new Map(garments.map((garment) => [garment.id, garment]));
  const found: Garment[] = [];
  for (const id of new Set(itemIds)) {
    const garment = index.get(id);
    if (garment) found.push(garment);
  }
  return sortBySlot(found).map((garment) => garment.id);
}

/**
 * Why the outfit cannot be saved yet, as a sentence to show beside the disabled button, or
 * `null` when it can.
 */
export function saveBlocker(itemIds: readonly string[], name: string): string | null {
  const count = new Set(itemIds).size;
  if (count === 0) return 'Add at least two pieces to save an outfit.';
  if (count < MIN_SAVED_ITEMS) return 'Add one more piece. An outfit needs at least two.';
  if (name.trim().length === 0) return 'Give the outfit a name.';
  return null;
}

/** What the builder started from, to tell whether anything was changed. */
export interface BuilderSnapshot {
  name: string;
  itemIds: readonly string[];
  occasion: Occasion | null;
}

/** Whether the builder holds changes that leaving would lose. An untouched empty builder does not. */
export function isBuilderDirty(initial: BuilderSnapshot, current: BuilderSnapshot): boolean {
  return (
    outfitKey(initial.itemIds) !== outfitKey(current.itemIds) ||
    initial.name.trim() !== current.name.trim() ||
    initial.occasion !== current.occasion
  );
}

/** The engine's name for a set of pieces, or an empty string while there are none. */
export function suggestedName(items: readonly Garment[], context: OutfitContext): string {
  return items.length === 0 ? '' : describeOutfit(items, context).name;
}

// ---------------------------------------------------------------------------------------------
// Pieces that cannot be worn right now
// ---------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------
// The generator
// ---------------------------------------------------------------------------------------------

/** What the generator says when it has no outfit to show. */
export interface NoOutfitsExplanation {
  title: string;
  body: string;
  /** What would help most: adding a piece, freeing one from the laundry, or loosening the request. */
  remedy: 'add_piece' | 'open_wardrobe' | 'loosen';
}

const asSentence = (text: string): string => {
  const trimmed = text.trim();
  if (trimmed.length === 0) return '';
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
};

/**
 * Explains an empty result. When the wardrobe cannot make an outfit at all, the engine's own
 * words say what is missing. When it could, the request is what stands in the way: a required
 * piece, or an occasion nothing fits.
 */
export function explainNoOutfits(
  diagnosis: Pick<WardrobeDiagnosis, 'canGenerate' | 'missing'>,
  garments: readonly Pick<Garment, 'archived' | 'inLaundry'>[],
  requiredCount: number,
): NoOutfitsExplanation {
  const active = garments.filter((garment) => !garment.archived);
  if (!diagnosis.canGenerate) {
    const missing = diagnosis.missing.map(asSentence).filter((sentence) => sentence.length > 0);
    const inLaundry = active.some((garment) => garment.inLaundry);
    return {
      title: active.length === 0 ? 'Your wardrobe is empty' : 'Not enough for an outfit yet',
      body: missing.length > 0 ? missing.join(' ') : 'Add a top and a bottom, or a one-piece.',
      remedy:
        inLaundry && missing.some((sentence) => sentence.includes('laundry')) ? 'open_wardrobe' : 'add_piece',
    };
  }
  if (requiredCount > 0) {
    return {
      title: 'Nothing works around this yet',
      body:
        requiredCount === 1
          ? 'No outfit could be built around this piece for the day and occasion. Try another occasion, or take the piece out.'
          : 'No outfit holds all of these pieces for the day and occasion. Try another occasion, or take one out.',
      remedy: 'loosen',
    };
  }
  return {
    title: 'Nothing fits this yet',
    body: 'Your wardrobe has no outfit for this day and occasion. Try another occasion, or add a piece.',
    remedy: 'loosen',
  };
}

/** The days an outfit can be logged as worn on: today first, then back in time. */
export function recentDays(today: DayKey, count: number): DayKey[] {
  return Array.from({ length: Math.max(1, Math.floor(count)) }, (_, index) => addDays(today, -index));
}

/**
 * The range a day strip needs to hold both today and the requested day: where it starts and how
 * many days it shows. A day in the past starts the strip; a far day stretches it, up to 31 days.
 */
export function dayStripRange(
  today: DayKey,
  selected: DayKey,
  minimumDays = 14,
): { from: DayKey; days: number } {
  const from = selected < today ? selected : today;
  const needed = daysBetween(from, selected) + 1;
  return { from, days: Math.min(31, Math.max(minimumDays, needed)) };
}

// ---------------------------------------------------------------------------------------------
// The outfit page
// ---------------------------------------------------------------------------------------------

/**
 * The times an outfit was worn, newest first: logs that name the outfit, and logs of exactly its
 * pieces (worn before it was saved, or after it was rebuilt).
 */
export function wearLogsOf(outfit: Pick<Outfit, 'id' | 'itemIds'>, wearLogs: readonly WearLog[]): WearLog[] {
  const key = outfitKey(outfit.itemIds);
  return wearLogs
    .filter((log) => log.outfitId === outfit.id || outfitKey(log.itemIds) === key)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.createdAt < b.createdAt ? 1 : -1));
}

/** "Not worn yet", "Worn once, yesterday", "Worn 4 times, last 2 weeks ago". */
export function wornSummary(logs: readonly Pick<WearLog, 'date'>[], today: DayKey): string {
  const latest = logs[0];
  if (!latest) return 'Not worn yet';
  const when = formatDaysAgo(latest.date, today);
  return logs.length === 1 ? `Worn once, ${when}` : `Worn ${logs.length} times, last ${when}`;
}

/** The outfit's plans from today on, soonest first. */
export function upcomingPlansOf(outfitId: string, plans: readonly PlanEntry[], today: DayKey): PlanEntry[] {
  return plans
    .filter((plan) => plan.outfitId === outfitId && plan.date >= today)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** What deleting an outfit takes with it, as the confirmation's message. */
export function deleteOutfitMessage(planCount: number, wearCount: number): string {
  const parts: string[] = [];
  if (planCount > 0)
    parts.push(planCount === 1 ? 'Its plan is removed too.' : `Its ${planCount} plans are removed too.`);
  parts.push(
    wearCount > 0
      ? 'Your wear history and the pieces themselves stay.'
      : 'The pieces themselves stay in your wardrobe.',
  );
  return parts.join(' ');
}
