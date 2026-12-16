/**
 * The sample wardrobe: a ready-made capsule for trying the app. Sample pieces never count
 * towards the free plan. Every screen that offers them loads and removes them through this hook,
 * so the wording, the Undo and the photo clean-up are the same everywhere.
 */
import { deleteImage } from '@/services';
import { useWardrobeStore } from '@/state';
import { useConfirm, useToast } from '@/ui';

import { useEntitlements } from './useEntitlements';

/** What {@link useSampleWardrobe} returns. */
export interface SampleWardrobe {
  /** Sample pieces currently in the wardrobe. */
  count: number;
  /** Adds the sample pieces and says how many arrived, with Undo. Returns how many were added. */
  load: () => number;
  /** Asks first, then removes every sample piece and the photos only they used. */
  remove: () => Promise<void>;
}

/** Deletes stored photos nothing refers to any more. A failed delete only leaves a file behind. */
function deletePhotos(refs: readonly string[]): void {
  for (const ref of refs) void deleteImage(ref).catch(() => undefined);
}

/** Removes the sample pieces and their photos, silently. */
function removeSamples(): number {
  const result = useWardrobeStore.getState().removeDemoWardrobe();
  deletePhotos(result.orphanedImageRefs);
  return result.removed;
}

const pieceWord = (count: number): string => (count === 1 ? 'piece' : 'pieces');

/** The message after the sample pieces were added. */
export function sampleAddedMessage(added: number, onFreePlan: boolean): string {
  const base = `${added} sample ${pieceWord(added)} added`;
  return onFreePlan ? `${base}. They do not count towards the free plan.` : base;
}

/** The sample wardrobe: how many pieces of it are here, and the two things that can be done with it. */
export function useSampleWardrobe(): SampleWardrobe {
  const toast = useToast();
  const confirm = useConfirm();
  const entitlements = useEntitlements();
  const count = useWardrobeStore((state) =>
    state.garments.reduce((total, garment) => total + (garment.source === 'demo' ? 1 : 0), 0),
  );
  const onFreePlan = entitlements.items.limit !== null;

  return {
    count,
    load: () => {
      const added = useWardrobeStore.getState().loadDemoWardrobe();
      if (added === 0) {
        toast.show('The sample pieces are already in your wardrobe.');
        return 0;
      }
      toast.show({
        message: sampleAddedMessage(added, onFreePlan),
        tone: 'success',
        action: { label: 'Undo', onPress: () => void removeSamples() },
      });
      return added;
    },
    remove: async () => {
      const confirmed = await confirm({
        title: 'Remove the sample pieces?',
        message: `All ${count} sample ${pieceWord(count)} go, and they are taken out of saved outfits, plans and history. Your own pieces stay.`,
        confirmLabel: 'Remove',
        destructive: true,
      });
      if (!confirmed) return;
      const removed = removeSamples();
      toast.show(`${removed} sample ${pieceWord(removed)} removed`);
    },
  };
}
