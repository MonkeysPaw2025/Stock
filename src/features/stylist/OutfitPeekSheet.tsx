import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  canSaveOutfit,
  garmentStateLabel,
  garmentSubtitle,
  outfitSourceLabel,
  pressOpacity,
  useOutfitActions,
  useSavedOutfit,
  useWornOn,
} from '@/features/common';
import type { OutfitSuggestion, PressState } from '@/features/common';
import { routes } from '@/routes';
import { useOutfitGarments } from '@/state';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import { Button, Divider, GarmentImage, Icon, OutfitCollage, Row, Sheet, Text } from '@/ui';

/** Props for {@link OutfitPeekSheet}. */
export interface OutfitPeekSheetProps {
  visible: boolean;
  /** Set `visible` to `false`. */
  onClose: () => void;
  /** The outfit to show. Kept by the caller while the sheet closes, so the content does not vanish on the way out. */
  outfit: OutfitSuggestion | null;
  testID?: string;
}

const PIECE_THUMBNAIL = 48;
const COLLAGE_HEIGHT = 220;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    body: { gap: theme.spacing.lg },
    collage: { borderRadius: theme.radius.md, overflow: 'hidden' },
    words: { gap: theme.spacing.xs },
    pieces: { gap: theme.spacing.xxs },
    piece: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: HIT_TARGET + 8,
      paddingVertical: theme.spacing.xs,
    },
    pieceText: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    grow: { flex: 1, minWidth: 0 },
  }),
);

/**
 * An outfit from a stylist reply, opened: the flat lay, why it works, and every piece with a
 * way to its page. Wearing and saving close the sheet first, so the confirmation is in view.
 */
export function OutfitPeekSheet({
  visible,
  onClose,
  outfit,
  testID = 'stylist-outfit-sheet',
}: OutfitPeekSheetProps) {
  const styles = useStyles();
  const router = useRouter();
  const actions = useOutfitActions();
  const [width, setWidth] = useState(0);
  const itemIds = outfit?.itemIds ?? NO_IDS;
  const garments = useOutfitGarments({ itemIds });
  const saved = useSavedOutfit(itemIds);
  const worn = useWornOn(itemIds);
  const savable = canSaveOutfit(itemIds);

  const leaveTo = (go: () => void): void => {
    onClose();
    go();
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={outfit?.name ?? 'Outfit'}
      description={outfit ? outfitSourceLabel(outfit.source) : undefined}
      footer={
        outfit ? (
          <Row gap="sm">
            <Button
              label={worn ? 'Worn today' : 'Wear today'}
              icon="checkmark"
              variant={worn ? 'secondary' : 'primary'}
              accessibilityHint={worn ? 'Removes it from the log' : undefined}
              onPress={() => leaveTo(() => (worn ? actions.unwear(worn) : actions.wear(outfit)))}
              style={styles.grow}
              testID={`${testID}-wear`}
            />
            {saved ? (
              <Button
                label="Open outfit"
                icon="bookmark"
                variant="secondary"
                onPress={() => leaveTo(() => router.push(routes.outfit(saved.id)))}
                style={styles.grow}
                testID={`${testID}-open-saved`}
              />
            ) : (
              <Button
                label="Save outfit"
                icon="bookmark-outline"
                variant="secondary"
                disabled={!savable}
                onPress={() => leaveTo(() => actions.save(outfit))}
                style={styles.grow}
                testID={`${testID}-save`}
              />
            )}
          </Row>
        ) : undefined
      }
      testID={testID}
    >
      {outfit ? (
        <View
          style={styles.body}
          onLayout={(event) => {
            const next = Math.round(event.nativeEvent.layout.width);
            if (next !== width) setWidth(next);
          }}
        >
          {width > 0 ? (
            <View style={styles.collage}>
              <OutfitCollage garments={garments} width={width} height={COLLAGE_HEIGHT} radius="md" />
            </View>
          ) : null}
          <View style={styles.words}>
            <Text variant="overline" tone="muted">
              Why it works
            </Text>
            <Text variant="body" testID={`${testID}-rationale`}>
              {outfit.rationale}
            </Text>
          </View>
          <View style={styles.pieces}>
            <Text variant="overline" tone="muted">
              {garments.length === 1 ? '1 piece' : `${garments.length} pieces`}
            </Text>
            {garments.map((garment, index) => {
              const state = garmentStateLabel(garment);
              return (
                <View key={garment.id}>
                  {index > 0 ? <Divider inset={PIECE_THUMBNAIL + 12} /> : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${garment.name}, ${garmentSubtitle(garment)}. Opens the piece.`}
                    onPress={() => leaveTo(() => router.push(routes.garment(garment.id)))}
                    style={(press: PressState) => [styles.piece, { opacity: pressOpacity(press) }]}
                    testID={`${testID}-piece-${garment.id}`}
                  >
                    <GarmentImage garment={garment} size={PIECE_THUMBNAIL} radius="sm" />
                    <View style={styles.pieceText}>
                      <Text variant="bodyStrong" numberOfLines={1}>
                        {garment.name}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {state ? `${garmentSubtitle(garment)} · ${state}` : garmentSubtitle(garment)}
                      </Text>
                    </View>
                    <Icon name="chevron-forward" size={18} tone="faint" />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}

const NO_IDS: readonly string[] = [];
