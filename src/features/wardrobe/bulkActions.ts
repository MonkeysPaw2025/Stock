/**
 * Acting on several pieces at once: what each bulk action will do to the current selection and
 * the words for it. Pure.
 */
import type { Garment } from '@/shared/domain';

const pieces = (count: number): string => `${count} ${count === 1 ? 'piece' : 'pieces'}`;

/** The selected garments, in wardrobe order. Ids that are no longer in the wardrobe are dropped. */
export function selectedGarments(garments: readonly Garment[], selectedIds: ReadonlySet<string>): Garment[] {
  return garments.filter((garment) => selectedIds.has(garment.id));
}

/** A selection without ids that have left the wardrobe. Returns the same set when nothing changed. */
export function pruneSelection(
  selectedIds: ReadonlySet<string>,
  garments: readonly Garment[],
): ReadonlySet<string> {
  const known = new Set(garments.map((garment) => garment.id));
  let changed = false;
  const next = new Set<string>();
  for (const id of selectedIds) {
    if (known.has(id)) next.add(id);
    else changed = true;
  }
  return changed ? next : selectedIds;
}

/**
 * What the laundry button does: it sends the selection to the laundry, unless every selected
 * piece is already there, in which case it brings them back.
 */
export function laundryTarget(selected: readonly Pick<Garment, 'inLaundry'>[]): boolean {
  return !(selected.length > 0 && selected.every((garment) => garment.inLaundry));
}

/** What the archive button does: archive, unless every selected piece is archived already. */
export function archiveTarget(selected: readonly Pick<Garment, 'archived'>[]): boolean {
  return !(selected.length > 0 && selected.every((garment) => garment.archived));
}

/** Labels of the two toggling actions for the current selection. */
export function bulkLabels(selected: readonly Garment[]): { laundry: string; archive: string } {
  return {
    laundry: laundryTarget(selected) ? 'Laundry' : 'Clean',
    archive: archiveTarget(selected) ? 'Archive' : 'Restore',
  };
}

/** What a screen reader hears for the two toggling actions. */
export function bulkAccessibilityLabels(selected: readonly Garment[]): { laundry: string; archive: string } {
  return {
    laundry: laundryTarget(selected) ? 'Move to the laundry' : 'Mark as clean',
    archive: archiveTarget(selected) ? 'Archive' : 'Restore from the archive',
  };
}

/** The toast after a laundry change. `changed` is how many pieces actually changed. */
export function laundryMessage(changed: number, value: boolean): string {
  if (changed === 0) return value ? 'Already in the laundry' : 'Already clean';
  return value ? `${pieces(changed)} moved to the laundry` : `${pieces(changed)} back in the wardrobe`;
}

/** The toast after an archive change. */
export function archiveMessage(changed: number, value: boolean): string {
  if (changed === 0) return value ? 'Already archived' : 'Nothing to restore';
  return value ? `${pieces(changed)} archived` : `${pieces(changed)} restored`;
}
