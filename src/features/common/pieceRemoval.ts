/**
 * Deleting pieces: the question asked first and the words after. Pure. The wardrobe's bulk
 * delete and the piece page ask the same question in the same words.
 */
import type { Garment, Outfit } from '@/shared/domain';

const pieces = (count: number): string => `${count} ${count === 1 ? 'piece' : 'pieces'}`;

/** Saved outfits that contain at least one of the garments. */
export function outfitsUsing(outfits: readonly Outfit[], garmentIds: ReadonlySet<string>): Outfit[] {
  return outfits.filter((outfit) => outfit.itemIds.some((itemId) => garmentIds.has(itemId)));
}

/**
 * The question asked before deleting pieces. Says what goes with them: deleting a piece takes
 * it out of saved outfits, and an outfit left with fewer than two pieces is deleted too.
 */
export function deleteConfirmation(
  selected: readonly Pick<Garment, 'id' | 'name'>[],
  outfits: readonly Outfit[],
): { title: string; message: string; confirmLabel: string } {
  const ids = new Set(selected.map((garment) => garment.id));
  const affected = outfitsUsing(outfits, ids).length;
  const only = selected.length === 1 ? selected[0] : undefined;
  const title = only ? `Delete ${only.name}?` : `Delete ${pieces(selected.length)}?`;
  const subject = selected.length === 1 ? 'It is' : 'They are';
  const outfitsPart =
    affected === 0
      ? ''
      : ` ${subject} also taken out of ${affected} saved ${affected === 1 ? 'outfit' : 'outfits'}.`;
  return {
    title,
    message: `This cannot be undone.${outfitsPart} Days you logged stay in your history.`,
    confirmLabel: selected.length === 1 ? 'Delete' : `Delete ${selected.length}`,
  };
}

/** The toast after deleting. */
export function deletedMessage(count: number, name?: string): string {
  return count === 1 && name ? `${name} deleted` : `${pieces(count)} deleted`;
}
