import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { scoreOutfit } from '@/engine';
import { availabilityNote, ConnectedOutfitCard, formatOutfitCount } from '@/features/common';
import type { Garment, Outfit, OutfitContext } from '@/shared/domain';
import { selectGarmentIndex, useProfileStore, useWardrobeStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { EmptyState, SearchField, Sheet, Text } from '@/ui';

import { sortOutfitsForDay } from './plannerLogic';

/** Props for {@link SavedOutfitSheet}. */
export interface SavedOutfitSheetProps {
  visible: boolean;
  onClose: () => void;
  /** What the choice is for, as the sheet's second line: "To plan for Thu 17 Dec". */
  purpose: string;
  /** The day and occasion the outfits are scored for. */
  context: OutfitContext;
  /** An outfit to leave out: the one already on the day. */
  excludeId?: string | null;
  /** Called with the chosen outfit. Close the sheet here. */
  onChoose: (outfit: Outfit) => void;
  /** Offered when nothing is saved yet. */
  onGenerate?: () => void;
  onBuild?: () => void;
}

/** A search field appears once there are more outfits than fit on a screen. */
const SEARCH_FROM = 7;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.md },
    list: { gap: theme.spacing.sm },
    item: { gap: theme.spacing.xs },
    note: { paddingHorizontal: theme.spacing.xs },
  }),
);

/**
 * Picks one of the saved outfits for a day. Each is scored for that day's forecast and occasion,
 * outfits saved for the occasion come first, and one with a piece in the laundry says so.
 */
export function SavedOutfitSheet({
  visible,
  onClose,
  purpose,
  context,
  excludeId = null,
  onChoose,
  onGenerate,
  onBuild,
}: SavedOutfitSheetProps) {
  const styles = useStyles();
  const outfits = useWardrobeStore((state) => state.outfits);
  const garments = useWardrobeStore((state) => state.garments);
  const profile = useProfileStore((state) => state.profile);
  const [query, setQuery] = useState('');
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setQuery('');
  }

  const offered = useMemo(
    () =>
      sortOutfitsForDay(
        outfits.filter((outfit) => outfit.id !== excludeId),
        garments,
        context.occasion,
      ),
    [outfits, garments, context.occasion, excludeId],
  );
  const words = query.trim().toLowerCase();
  const shown =
    words.length === 0 ? offered : offered.filter((outfit) => outfit.name.toLowerCase().includes(words));
  const index = selectGarmentIndex(garments);
  const piecesOf = (outfit: Outfit): Garment[] =>
    outfit.itemIds.map((id) => index.get(id)).filter((garment): garment is Garment => garment !== undefined);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Choose an outfit"
      description={offered.length > 0 ? `${purpose} · ${formatOutfitCount(offered.length)} saved` : purpose}
      testID="planner-saved-sheet"
    >
      {offered.length === 0 ? (
        <EmptyState
          compact
          icon="albums-outline"
          title={outfits.length === 0 ? 'No saved outfits yet' : 'No other saved outfit'}
          body="Outfits you save collect here, ready to be planned or logged with one tap."
          action={
            onGenerate
              ? { label: 'Get outfit ideas', onPress: onGenerate, testID: 'planner-saved-generate' }
              : undefined
          }
          secondaryAction={
            onBuild ? { label: 'Build by hand', onPress: onBuild, testID: 'planner-saved-build' } : undefined
          }
          testID="planner-saved-empty"
        />
      ) : (
        <View style={styles.root}>
          {offered.length >= SEARCH_FROM ? (
            <SearchField
              value={query}
              onChangeText={setQuery}
              placeholder="Search your outfits"
              testID="planner-saved-search"
            />
          ) : null}
          {shown.length === 0 ? (
            <EmptyState
              compact
              icon="search-outline"
              title="Nothing matches"
              body="Try another word."
              testID="planner-saved-no-match"
            />
          ) : (
            <View style={styles.list}>
              {shown.map((outfit) => {
                const pieces = piecesOf(outfit);
                const note = availabilityNote(pieces);
                return (
                  <View key={outfit.id} style={styles.item}>
                    <ConnectedOutfitCard
                      name={outfit.name}
                      itemIds={outfit.itemIds}
                      occasion={outfit.occasion}
                      favorite={outfit.favorite}
                      score={pieces.length > 0 ? scoreOutfit(pieces, context, profile) : null}
                      layout="compact"
                      onPress={() => onChoose(outfit)}
                      testID={`planner-saved-${outfit.id}`}
                    />
                    {note ? (
                      <Text variant="caption" tone="muted" style={styles.note}>
                        {note}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}
    </Sheet>
  );
}
