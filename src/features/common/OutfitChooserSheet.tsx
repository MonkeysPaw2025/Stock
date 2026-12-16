import { StyleSheet, View } from 'react-native';

import type { Outfit } from '@/shared/domain';
import { useWardrobeStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { EmptyState, Sheet } from '@/ui';

import { ConnectedOutfitCard } from './ConnectedOutfitCard';

/** Props for {@link OutfitChooserSheet}. */
export interface OutfitChooserSheetProps {
  visible: boolean;
  /** Set `visible` to `false`. */
  onClose: () => void;
  /** Called with the outfit that was tapped. Close the sheet here. */
  onChoose: (outfit: Outfit) => void;
  /** Outfits to leave out, by id (the one already in the other slot). */
  excludeIds?: readonly string[];
  title?: string;
  /** Offered when there is nothing to choose from: a way to make an outfit. */
  onCreate?: () => void;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    list: { gap: theme.spacing.sm, paddingBottom: theme.spacing.sm },
  }),
);

/** Favourites first, then the most recently changed. */
export function sortForChooser(outfits: readonly Outfit[]): Outfit[] {
  return [...outfits].sort(
    (a, b) =>
      Number(b.favorite) - Number(a.favorite) ||
      b.updatedAt.localeCompare(a.updatedAt) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * A sheet for choosing one saved outfit: favourites first, then the most recent. One tap
 * chooses. With nothing saved it says so and offers a way to make an outfit.
 */
export function OutfitChooserSheet({
  visible,
  onClose,
  onChoose,
  excludeIds,
  title = 'Choose an outfit',
  onCreate,
  testID = 'outfit-chooser',
}: OutfitChooserSheetProps) {
  const styles = useStyles();
  const outfits = useWardrobeStore((state) => state.outfits);
  const excluded = new Set(excludeIds ?? []);
  const offered = sortForChooser(outfits).filter((outfit) => !excluded.has(outfit.id));

  return (
    <Sheet visible={visible} onClose={onClose} title={title} testID={testID}>
      {offered.length === 0 ? (
        <EmptyState
          compact
          icon="albums-outline"
          title={outfits.length === 0 ? 'No saved outfits yet' : 'No other saved outfits'}
          body="Save an outfit from the ideas or build one yourself, and it shows up here."
          action={
            onCreate
              ? { label: 'Get outfit ideas', onPress: onCreate, testID: `${testID}-create` }
              : undefined
          }
          testID={`${testID}-empty`}
        />
      ) : (
        <View style={styles.list}>
          {offered.map((outfit) => (
            <ConnectedOutfitCard
              key={outfit.id}
              name={outfit.name}
              itemIds={outfit.itemIds}
              occasion={outfit.occasion}
              favorite={outfit.favorite}
              layout="compact"
              onPress={() => onChoose(outfit)}
              testID={`${testID}-${outfit.id}`}
            />
          ))}
        </View>
      )}
    </Sheet>
  );
}
