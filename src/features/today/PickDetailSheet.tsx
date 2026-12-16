import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  canSaveOutfit,
  garmentSubtitle,
  occasionLabel,
  outfitSourceLabel,
  ScoreBreakdown,
  useOutfitActions,
  useSavedOutfit,
  useWornOn,
} from '@/features/common';
import type { OutfitSuggestion } from '@/features/common';
import { routes } from '@/routes';
import type { OutfitContext } from '@/shared/domain';
import { useOutfitGarments } from '@/state';
import { createThemedStyles } from '@/theme';
import { Button, GarmentTile, Sheet, Text } from '@/ui';

/** Props for {@link PickDetailSheet}. */
export interface PickDetailSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The pick to show. Keep passing the last one while the sheet closes. */
  suggestion: OutfitSuggestion | null;
  context: Pick<OutfitContext, 'date' | 'occasion'>;
}

const COLUMNS = 3;
const GAP = 12;
const NO_IDS: readonly string[] = Object.freeze([]);

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.xl },
    section: { gap: theme.spacing.md },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
    footer: { gap: theme.spacing.sm },
    actions: { flexDirection: 'row', gap: theme.spacing.sm },
    grow: { flex: 1, minWidth: 0 },
  }),
);

/**
 * A pick in detail: why it was picked, how the score is made up, and the pieces, each of which
 * opens its own page. Wear and save are here too. Each action closes the sheet first, because
 * the confirmation is a toast and a toast is drawn under an open sheet.
 */
export function PickDetailSheet({ visible, onClose, suggestion, context }: PickDetailSheetProps) {
  const styles = useStyles();
  const router = useRouter();
  const actions = useOutfitActions();
  const itemIds = suggestion?.itemIds ?? NO_IDS;
  const garments = useOutfitGarments(suggestion);
  const saved = useSavedOutfit(itemIds);
  const worn = useWornOn(itemIds, context.date);
  const [width, setWidth] = useState(0);

  const savable = suggestion !== null && canSaveOutfit(suggestion.itemIds);
  const cell = width > 0 ? Math.floor((width - GAP * (COLUMNS - 1)) / COLUMNS) : 0;

  const wear = (): void => {
    if (suggestion === null) return;
    onClose();
    if (worn) actions.unwear(worn);
    else actions.wear(suggestion, { occasion: context.occasion, date: context.date });
  };

  const save = (): void => {
    if (suggestion === null) return;
    onClose();
    if (saved) router.push(routes.outfit(saved.id));
    else actions.save(suggestion, { occasion: context.occasion });
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={suggestion?.name ?? 'Outfit'}
      description={
        suggestion
          ? `${occasionLabel(context.occasion)} · ${outfitSourceLabel(suggestion.source)}`
          : undefined
      }
      footer={
        <View style={styles.footer}>
          <View style={styles.actions}>
            <Button
              label={worn ? 'Worn today' : 'Wear today'}
              variant={worn ? 'secondary' : 'primary'}
              icon="checkmark"
              accessibilityHint={worn ? 'Removes it from the log' : undefined}
              onPress={wear}
              style={styles.grow}
              testID="today-detail-wear"
            />
            <Button
              label={saved ? 'Open outfit' : 'Save outfit'}
              variant="secondary"
              icon={saved ? 'bookmark' : 'bookmark-outline'}
              disabled={!saved && !savable}
              onPress={save}
              style={styles.grow}
              testID="today-detail-save"
            />
          </View>
          {suggestion !== null && !savable && !saved ? (
            <Text variant="caption" tone="muted">
              A single piece can be logged as worn. Saving needs at least two.
            </Text>
          ) : null}
        </View>
      }
      testID="today-detail-sheet"
    >
      {suggestion === null ? null : (
        <View style={styles.root}>
          {suggestion.rationale ? (
            <Text variant="body" testID="today-detail-rationale">
              {suggestion.rationale}
            </Text>
          ) : null}
          <ScoreBreakdown score={suggestion.score} testID="today-detail-score" />
          <View style={styles.section}>
            <Text variant="subheading" accessibilityRole="header" aria-level={2}>
              Pieces
            </Text>
            <View
              style={styles.grid}
              onLayout={(event) => {
                const next = Math.floor(event.nativeEvent.layout.width);
                if (next !== width) setWidth(next);
              }}
            >
              {cell > 0
                ? garments.map((garment) => (
                    <View key={garment.id} style={{ width: cell }}>
                      <GarmentTile
                        garment={garment}
                        caption={garmentSubtitle(garment)}
                        accessibilityHint="Opens the piece"
                        onPress={() => {
                          onClose();
                          router.push(routes.garment(garment.id));
                        }}
                        testID={`today-detail-piece-${garment.id}`}
                      />
                    </View>
                  ))
                : null}
            </View>
          </View>
        </View>
      )}
    </Sheet>
  );
}
