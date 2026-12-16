import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useAddPiece } from '@/features/common';
import type { WardrobeTab } from '@/features/common';
import { useWardrobeStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Button, IconButton, Screen, ScreenHeader, SegmentedControl } from '@/ui';
import type { SegmentOption } from '@/ui';

import { pruneSelection } from './bulkActions';
import { DEFAULT_OUTFIT_FILTERS } from './outfitFilters';
import type { OutfitFilters } from './outfitFilters';
import { OutfitsView } from './OutfitsView';
import { DEFAULT_PIECE_FILTERS } from './pieceFilters';
import type { PieceFilters } from './pieceFilters';
import { PiecesView } from './PiecesView';

/** Props for {@link WardrobeScreen}. */
export interface WardrobeScreenProps {
  /** The view to show, from the route's `tab` param. */
  tab: WardrobeTab;
}

const TABS: readonly SegmentOption<WardrobeTab>[] = [
  { value: 'pieces', label: 'Pieces', testID: 'wardrobe-tab-pieces' },
  { value: 'outfits', label: 'Outfits', testID: 'wardrobe-tab-outfits' },
];

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    switcher: { paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md },
  }),
);

/**
 * The wardrobe tab: pieces and saved outfits behind one switch. Which of the two is showing
 * lives in the route (`/wardrobe?tab=outfits`), so other screens can link straight to either.
 * Filters are held here, so they survive switching between the two views.
 */
export function WardrobeScreen({ tab }: WardrobeScreenProps) {
  const styles = useStyles();
  const router = useRouter();
  const addPiece = useAddPiece();
  const garments = useWardrobeStore((state) => state.garments);

  const [pieceFilters, setPieceFilters] = useState<PieceFilters>(DEFAULT_PIECE_FILTERS);
  const [outfitFilters, setOutfitFilters] = useState<OutfitFilters>(DEFAULT_OUTFIT_FILTERS);
  const [heldSelection, setSelection] = useState<ReadonlySet<string> | null>(null);

  // Selecting belongs to the pieces view, and a selected piece can be deleted elsewhere meanwhile.
  const selection =
    tab === 'pieces' && heldSelection !== null ? pruneSelection(heldSelection, garments) : null;
  const selecting = selection !== null;
  const hasPieces = garments.length > 0;

  const actions =
    tab !== 'pieces' ? undefined : selecting ? (
      <Button
        label="Done"
        variant="secondary"
        size="sm"
        onPress={() => setSelection(null)}
        testID="wardrobe-selection-done"
      />
    ) : (
      <>
        {hasPieces ? (
          <IconButton
            icon="checkmark-circle-outline"
            size="sm"
            accessibilityLabel="Select pieces"
            onPress={() => setSelection(new Set())}
            testID="wardrobe-select"
          />
        ) : null}
        <Button
          label="Add"
          icon="add"
          size="sm"
          accessibilityLabel="Add a piece"
          onPress={() => addPiece()}
          testID="wardrobe-add"
        />
      </>
    );

  return (
    <Screen
      edges={['top']}
      // The lists span the window so their scrollbar sits at its edge; each caps its own content.
      fill
      header={
        <View>
          <ScreenHeader title="Wardrobe" right={actions} testID="wardrobe-header" />
          <View style={styles.switcher}>
            <SegmentedControl
              options={TABS}
              value={tab}
              onChange={(next) => {
                setSelection(null);
                router.setParams({ tab: next });
              }}
              accessibilityLabel="Wardrobe view"
              testID="wardrobe-tabs"
            />
          </View>
        </View>
      }
      testID="wardrobe-screen"
    >
      {tab === 'pieces' ? (
        <PiecesView
          filters={pieceFilters}
          onFiltersChange={setPieceFilters}
          selection={selection}
          onSelectionChange={setSelection}
        />
      ) : (
        <OutfitsView filters={outfitFilters} onFiltersChange={setOutfitFilters} />
      )}
    </Screen>
  );
}
