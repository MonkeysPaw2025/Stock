import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { SLOT_LABELS, slotOf, sortBySlot, suggestSwaps } from '@/engine';
import type { SwapSuggestion } from '@/engine';
import { garmentSubtitle, lowerFirst } from '@/features/common';
import type { Garment, OutfitContext } from '@/shared/domain';
import { useProfileStore, useWardrobeStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Badge, Button, Divider, EmptyState, ScoreRing, Sheet, Text } from '@/ui';

import { PieceRow } from './PieceRow';
import { scoreDelta } from './shownOutfit';
import type { ShownOutfit } from './shownOutfit';

/** Props for {@link SwapSheet}. */
export interface SwapSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The outfit to change. Keep passing the last one while the sheet closes. */
  outfit: ShownOutfit | null;
  context: OutfitContext;
  /** Open straight on the alternatives for this piece, skipping the first step. */
  initialPieceId?: string | null;
  /** Called with the chosen alternative and the piece it replaces. Close the sheet here. */
  onApply: (swap: SwapSuggestion, replaced: Garment, replacement: Garment) => void;
  testID?: string;
}

/** Alternatives offered for a piece. */
const SWAP_LIMIT = 5;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    list: { gap: theme.spacing.sm },
    row: { paddingVertical: theme.spacing.xs },
    current: {
      gap: theme.spacing.sm,
      padding: theme.spacing.md,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceAlt,
    },
    back: { alignSelf: 'flex-start' },
    score: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  }),
);

/**
 * Swaps one piece of an outfit for one of the engine's best alternatives. First the piece to
 * replace, then up to five pieces that fill the same place, each with the score the outfit would
 * have and how that compares with now. Only pieces that can be worn are offered.
 */
export function SwapSheet({
  visible,
  onClose,
  outfit,
  context,
  initialPieceId = null,
  onApply,
  testID = 'swap-sheet',
}: SwapSheetProps) {
  const styles = useStyles();
  const garments = useWardrobeStore((state) => state.garments);
  const wearLogs = useWardrobeStore((state) => state.wearLogs);
  const profile = useProfileStore((state) => state.profile);

  const [pieceId, setPieceId] = useState<string | null>(initialPieceId);
  // Each opening starts from the caller's piece again, not from where the last one was left.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setPieceId(initialPieceId);
  }

  const pieces = useMemo(() => {
    if (outfit === null) return [];
    const index = new Map(garments.map((garment) => [garment.id, garment]));
    return sortBySlot(
      outfit.itemIds
        .map((id) => index.get(id))
        .filter((garment): garment is Garment => garment !== undefined),
    );
  }, [garments, outfit]);

  const piece = pieces.find((garment) => garment.id === pieceId) ?? null;

  const swaps = useMemo(
    () =>
      outfit !== null && piece !== null
        ? suggestSwaps({
            itemIds: outfit.itemIds,
            replaceItemId: piece.id,
            garments,
            context,
            profile,
            wearLogs,
            limit: SWAP_LIMIT,
          })
        : [],
    [outfit, piece, garments, context, profile, wearLogs],
  );

  const garmentOf = (id: string): Garment | null => garments.find((garment) => garment.id === id) ?? null;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={piece ? `Swap the ${lowerFirst(SLOT_LABELS[slotOf(piece)])}` : 'Swap a piece'}
      description={piece ? 'The best alternatives from your wardrobe' : 'Which piece should make way?'}
      testID={testID}
    >
      {outfit === null ? null : piece === null ? (
        <View style={styles.list} testID={`${testID}-pieces`}>
          {pieces.map((garment, index) => (
            <View key={garment.id}>
              {index > 0 ? <Divider /> : null}
              <View style={styles.row}>
                <PieceRow
                  garment={garment}
                  subtitle={`${SLOT_LABELS[slotOf(garment)]} · ${garmentSubtitle(garment)}`}
                  chevron
                  accessibilityHint="Shows what could replace it"
                  onPress={() => setPieceId(garment.id)}
                  testID={`${testID}-piece-${garment.id}`}
                />
              </View>
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.list}>
          <View style={styles.current}>
            <Text variant="overline" tone="muted">
              Instead of
            </Text>
            <PieceRow
              garment={piece}
              size={44}
              trailing={<ScoreRing score={outfit.score.total} verdict={outfit.score.verdict} size={40} />}
              testID={`${testID}-current`}
            />
          </View>
          {swaps.length === 0 ? (
            <EmptyState
              compact
              icon="swap-horizontal-outline"
              title="Nothing else fits here"
              body="No other piece of this kind is ready to wear. Pieces in the laundry and archived ones are left out."
              testID={`${testID}-empty`}
            />
          ) : (
            <View style={styles.list} testID={`${testID}-options`}>
              {swaps.map((swap, index) => {
                const replacement = garmentOf(swap.itemId);
                if (replacement === null) return null;
                const delta = scoreDelta(swap.score.total, outfit.score.total);
                return (
                  <View key={swap.itemId}>
                    {index > 0 ? <Divider /> : null}
                    <View style={styles.row}>
                      <PieceRow
                        garment={replacement}
                        accessibilityLabel={`${replacement.name}, score ${Math.round(swap.score.total)}`}
                        accessibilityHint="Swaps it in"
                        onPress={() => onApply(swap, piece, replacement)}
                        trailing={
                          <View style={styles.score}>
                            <Badge
                              label={delta.label}
                              tone={
                                delta.direction === 'up'
                                  ? 'success'
                                  : delta.direction === 'down'
                                    ? 'warning'
                                    : 'neutral'
                              }
                              size="sm"
                              accessibilityLabel={
                                delta.direction === 'same' ? 'Same score' : `${delta.label} points`
                              }
                            />
                            <ScoreRing score={swap.score.total} verdict={swap.score.verdict} size={40} />
                          </View>
                        }
                        testID={`${testID}-option-${index}`}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          )}
          {pieces.length > 1 ? (
            <View style={styles.back}>
              <Button
                label="Swap another piece"
                variant="ghost"
                size="sm"
                icon="chevron-back"
                onPress={() => setPieceId(null)}
                testID={`${testID}-back`}
              />
            </View>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}
