/**
 * The three things that can be done to a selection of pieces: laundry, archive, delete. Each
 * updates the store, answers with a toast (with Undo where undoing is cheap) and a haptic.
 */
import { deleteConfirmation, deletedMessage } from '@/features/common';
import { deleteImage, haptic } from '@/services';
import type { Garment } from '@/shared/domain';
import { useProfileStore, useWardrobeStore } from '@/state';
import { useConfirm, useToast } from '@/ui';

import { archiveMessage, archiveTarget, laundryMessage, laundryTarget } from './bulkActions';

/** What {@link useBulkActions} returns. Each action resolves `true` when it went through. */
export interface BulkActions {
  /** Sends the pieces to the laundry, or brings them back when all of them are already there. */
  toggleLaundry: (selected: readonly Garment[]) => boolean;
  /** Archives the pieces, or restores them when all of them are archived. */
  toggleArchived: (selected: readonly Garment[]) => boolean;
  /** Asks first, then deletes the pieces and their stored photos. */
  remove: (selected: readonly Garment[]) => Promise<boolean>;
}

export function useBulkActions(): BulkActions {
  const toast = useToast();
  const confirm = useConfirm();

  const feedback = (kind: 'success' | 'warning'): void => {
    haptic(kind, useProfileStore.getState().settings.haptics);
  };

  return {
    toggleLaundry: (selected) => {
      if (selected.length === 0) return false;
      const value = laundryTarget(selected);
      const changed = selected.filter((garment) => garment.inLaundry !== value);
      const { setGarmentLaundry } = useWardrobeStore.getState();
      for (const garment of changed) setGarmentLaundry(garment.id, value);
      feedback('success');
      toast.show({
        message: laundryMessage(changed.length, value),
        action:
          changed.length > 0
            ? {
                label: 'Undo',
                onPress: () => changed.forEach((garment) => setGarmentLaundry(garment.id, !value)),
              }
            : undefined,
      });
      return true;
    },

    toggleArchived: (selected) => {
      if (selected.length === 0) return false;
      const value = archiveTarget(selected);
      const changed = selected.filter((garment) => garment.archived !== value);
      const { setGarmentArchived } = useWardrobeStore.getState();
      for (const garment of changed) setGarmentArchived(garment.id, value);
      feedback('success');
      toast.show({
        message: archiveMessage(changed.length, value),
        action:
          changed.length > 0
            ? {
                label: 'Undo',
                onPress: () => changed.forEach((garment) => setGarmentArchived(garment.id, !value)),
              }
            : undefined,
      });
      return true;
    },

    remove: async (selected) => {
      if (selected.length === 0) return false;
      const question = deleteConfirmation(selected, useWardrobeStore.getState().outfits);
      const confirmed = await confirm({ ...question, destructive: true });
      if (!confirmed) return false;
      const { removeGarment } = useWardrobeStore.getState();
      for (const garment of selected) {
        // The store says which stored photo is now unused: one shared by another piece is kept.
        const orphaned = removeGarment(garment.id);
        if (orphaned !== null) void deleteImage(orphaned);
      }
      feedback('warning');
      toast.show(deletedMessage(selected.length, selected[0]?.name));
      return true;
    },
  };
}
