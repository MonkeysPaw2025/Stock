import { Pressable, StyleSheet, View } from 'react-native';

import type { Garment } from '@/shared/domain';
import { createThemedStyles } from '@/theme';

import { Icon } from '../Icon';
import { FILL, pressFeedback, spaceKeyProps, stateProps } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { Text } from '../Text';
import { GarmentImage } from './GarmentImage';
import type { GarmentVisual } from './GarmentImage';
import { garmentTileLabel, wearCountBadge } from './garmentLabel';

/** What a tile needs from a garment. A whole `Garment` fits. */
export type GarmentTileData = GarmentVisual & Pick<Garment, 'name'> & Partial<Pick<Garment, 'favorite' | 'inLaundry' | 'archived'>>;

/** Props for {@link GarmentTile}. */
export interface GarmentTileProps {
  garment: GarmentTileData;
  /** Times worn. Shows a small "3×" badge. Leave it out (or pass `null`) to hide the badge. */
  wearCount?: number | null;
  /** Show the garment's name under the picture. Defaults to `true`. */
  showName?: boolean;
  /** A quieter line under the name: a category, "Worn 3 times". */
  caption?: string;
  /** Puts the tile in selection mode: a check circle appears and the tile is announced as a checkbox. */
  selectable?: boolean;
  selected?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  /** Tells screen reader users what a press does, for example "Opens the garment". */
  accessibilityHint?: string;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.sm },
    picture: { borderRadius: theme.radius.md },
    selectedFrame: { ...FILL, borderRadius: theme.radius.md, borderWidth: 2, borderColor: theme.colors.accent },
    corner: { position: 'absolute', flexDirection: 'row', gap: theme.spacing.xs },
    topLeft: { top: theme.spacing.sm, left: theme.spacing.sm },
    topRight: { top: theme.spacing.sm, right: theme.spacing.sm },
    bottomLeft: { bottom: theme.spacing.sm, left: theme.spacing.sm },
    bottomRight: { bottom: theme.spacing.sm, right: theme.spacing.sm },
    disc: {
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
    },
    checked: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
    unchecked: { borderWidth: 1.5, borderColor: theme.colors.textMuted },
    unavailable: { backgroundColor: theme.colors.inverse, borderColor: theme.colors.inverse },
    count: {
      minWidth: 24,
      height: 20,
      paddingHorizontal: theme.spacing.xs + 2,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
    },
    countLabel: { letterSpacing: 0.2, textTransform: 'none' },
    text: { gap: theme.spacing.xxs },
  }),
);

/**
 * A garment in a grid: its picture, name and status badges (a heart for a favourite, a
 * washed-out picture with a drop for a piece in the laundry or a box for an archived one, a
 * wear count), with press, long-press and
 * a selection mode. The badges are small marks in the picture's corners; the screen reader label
 * spells them out. The tile fills the width of its cell; give the
 * cell a width (for example a third of the row) and the picture stays square.
 */
export function GarmentTile({
  garment,
  wearCount,
  showName = true,
  caption,
  selectable = false,
  selected = false,
  onPress,
  onLongPress,
  disabled = false,
  accessibilityHint,
  testID,
}: GarmentTileProps) {
  const styles = useStyles();
  const hasCount = wearCount !== null && wearCount !== undefined;
  // Out of rotation wins: an archived piece that is also in the laundry reads as archived.
  const unavailable = garment.archived ? 'archived' : garment.inLaundry ? 'laundry' : null;
  const label = garmentTileLabel({
    name: garment.name,
    favorite: garment.favorite,
    inLaundry: garment.inLaundry,
    archived: garment.archived,
    wearCount,
  });

  const content = (
    <>
      <View style={styles.picture}>
        <GarmentImage garment={garment} dimmed={unavailable !== null} />
        {selected ? <View style={styles.selectedFrame} /> : null}
        {garment.favorite ? (
          <View style={[styles.corner, styles.topLeft]}>
            <View style={styles.disc}>
              <Icon name="heart" size={13} tone="accent" />
            </View>
          </View>
        ) : null}
        {selectable ? (
          <View style={[styles.corner, styles.topRight]}>
            <View style={[styles.disc, selected ? styles.checked : styles.unchecked]}>
              {selected ? <Icon name="checkmark" size={15} tone="onAccent" /> : null}
            </View>
          </View>
        ) : null}
        {unavailable !== null ? (
          <View style={[styles.corner, styles.bottomLeft]}>
            <View style={[styles.disc, styles.unavailable]}>
              <Icon name={unavailable === 'archived' ? 'archive' : 'water'} size={13} tone="onInverse" />
            </View>
          </View>
        ) : null}
        {hasCount ? (
          <View style={[styles.corner, styles.bottomRight]}>
            <View style={styles.count}>
              <Text variant="overline" allowFontScaling={false} style={styles.countLabel}>
                {wearCountBadge(wearCount)}
              </Text>
            </View>
          </View>
        ) : null}
      </View>
      {showName || caption ? (
        <View style={styles.text}>
          {showName ? (
            <Text variant="label" numberOfLines={2}>
              {garment.name}
            </Text>
          ) : null}
          {caption ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {caption}
            </Text>
          ) : null}
        </View>
      ) : null}
    </>
  );

  if (onPress === undefined && onLongPress === undefined) {
    return (
      <View accessible accessibilityLabel={label} style={styles.root} testID={testID}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole={selectable ? 'checkbox' : 'button'}
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      {...stateProps(selectable ? { checked: selected, disabled } : { disabled })}
      {...(selectable ? spaceKeyProps(onPress, disabled) : null)}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      style={(state: InteractionState) => [styles.root, { opacity: pressFeedback(state, disabled) }]}
      testID={testID}
    >
      {content}
    </Pressable>
  );
}
