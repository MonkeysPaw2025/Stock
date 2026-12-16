/**
 * What the piece page says about a garment: its facts as chips, its wear figures and the saved
 * outfits it is part of. Pure.
 */
import { formatDaysAgo, MONTH_NAMES, monthIndexOf, yearOf } from '@/engine';
import type { DayKey, Garment, Outfit } from '@/shared/domain';
import { FIT_LABELS, MATERIAL_LABELS, PATTERN_LABELS } from '@/shared/taxonomy';

// Files, not the barrel: the barrel also exports components, and this module stays free of React Native.
import {
  formalityLabel,
  formatCostPerWear,
  formatPrice,
  seasonsLabel,
  subcategoryLabel,
  warmthLabel,
} from '@/features/common/format';

/** One compact fact about a piece. */
export interface FactChip {
  /** Stable key, also the suffix of the chip's testID. */
  key: string;
  label: string;
  /** A colour dot in front of the label, `#RRGGBB`. */
  color?: string;
}

/**
 * The facts that matter when deciding what to wear, most telling first: what it is, its
 * colours, what it is made of, how formal and how warm it is, when it is worn. A solid pattern
 * and a regular fit are the norm and are left out.
 */
export function factChips(garment: Garment): FactChip[] {
  const chips: FactChip[] = [{ key: 'type', label: subcategoryLabel(garment.subcategory) }];
  garment.colors.forEach((color, index) =>
    chips.push({ key: `color-${index}`, label: color.name, color: color.hex }),
  );
  if (garment.pattern !== 'solid') chips.push({ key: 'pattern', label: PATTERN_LABELS[garment.pattern] });
  chips.push({ key: 'material', label: MATERIAL_LABELS[garment.material] });
  chips.push({ key: 'formality', label: formalityLabel(garment.formality) });
  chips.push({ key: 'warmth', label: warmthLabel(garment.warmth) });
  chips.push({ key: 'seasons', label: seasonsLabel(garment.seasons) });
  if (garment.fit !== 'regular') chips.push({ key: 'fit', label: `${FIT_LABELS[garment.fit]} fit` });
  if (garment.waterproof) chips.push({ key: 'waterproof', label: 'Waterproof' });
  return chips.filter((chip) => chip.label.length > 0);
}

/** One figure about how a piece is worn. */
export interface WearStat {
  key: 'wears' | 'last-worn' | 'cost';
  value: string;
  label: string;
  caption?: string;
}

const sentenceCase = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * How often and when a piece was last worn, and what each wear has cost when it has a price.
 * A piece never worn has no "last worn"; with a price it shows the price instead of a cost per
 * wear, because there is nothing to divide by yet.
 */
export function wearStats(
  garment: Pick<Garment, 'price'>,
  wearCount: number,
  lastWorn: DayKey | null,
  today: DayKey,
): WearStat[] {
  const wears = Math.max(0, Math.floor(Number.isFinite(wearCount) ? wearCount : 0));
  const stats: WearStat[] = [{ key: 'wears', value: String(wears), label: wears === 1 ? 'Wear' : 'Wears' }];
  if (wears > 0 && lastWorn !== null) {
    stats.push({ key: 'last-worn', value: sentenceCase(formatDaysAgo(lastWorn, today)), label: 'Last worn' });
  }
  const price = formatPrice(garment.price);
  if (price !== null) {
    const perWear = formatCostPerWear(garment.price, wears);
    stats.push(
      perWear !== null
        ? { key: 'cost', value: perWear, label: 'Cost per wear', caption: `Paid ${price}` }
        : { key: 'cost', value: price, label: 'Price', caption: 'Cost per wear starts with the first wear' },
    );
  }
  return stats;
}

/** Saved outfits that contain the garment, newest first. */
export function outfitsContaining(outfits: readonly Outfit[], garmentId: string): Outfit[] {
  return outfits
    .map((outfit, index) => ({ outfit, index }))
    .filter(({ outfit }) => outfit.itemIds.includes(garmentId))
    .sort((a, b) =>
      a.outfit.createdAt < b.outfit.createdAt
        ? 1
        : a.outfit.createdAt > b.outfit.createdAt
          ? -1
          : b.index - a.index,
    )
    .map((entry) => entry.outfit);
}

/** The heading of the outfits section. */
export function outfitsHeading(count: number): string {
  if (count === 0) return 'Saved outfits';
  return count === 1 ? 'In 1 saved outfit' : `In ${count} saved outfits`;
}

/**
 * Whether a stored photo can be deleted once this garment lets go of it: only when no other
 * garment points at the same file.
 */
export function isImageUnshared(
  garments: readonly Pick<Garment, 'id' | 'imageRef'>[],
  garmentId: string,
  imageRef: string,
): boolean {
  return !garments.some((garment) => garment.id !== garmentId && garment.imageRef === imageRef);
}

/** A purchase date as it reads in a details row: `"14 March 2026"`. Short enough for half a row. */
export function formatPurchaseDay(day: DayKey): string {
  return `${Number(day.slice(8, 10))} ${MONTH_NAMES[monthIndexOf(day)] ?? ''} ${yearOf(day)}`;
}

/** The optional details of a piece that are filled in, as label and value rows. Notes are shown apart. */
export function detailRows(
  garment: Pick<Garment, 'brand' | 'price' | 'purchasedOn'>,
): { key: string; label: string; value: string }[] {
  const rows: { key: string; label: string; value: string }[] = [];
  if (garment.brand) rows.push({ key: 'brand', label: 'Brand', value: garment.brand });
  const price = formatPrice(garment.price);
  if (price !== null) rows.push({ key: 'price', label: 'Price', value: price });
  if (garment.purchasedOn)
    rows.push({ key: 'purchased-on', label: 'Bought', value: formatPurchaseDay(garment.purchasedOn) });
  return rows;
}
