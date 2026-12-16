import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { readableTextOn } from '@/engine';
import type { GarmentColor } from '@/shared/domain';
import { createThemedStyles } from '@/theme';
import { Icon, Text } from '@/ui';

/** Props for {@link PaletteBand}. */
export interface PaletteBandProps {
  colors: readonly GarmentColor[];
  /** Height of the band in points. Defaults to 12. */
  height?: number;
  /** `pill` (default) rounds the ends; `block` leaves them square, to sit flush in the top of a card. */
  shape?: 'pill' | 'block';
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    band: { flexDirection: 'row', overflow: 'hidden' },
    bandPill: { borderRadius: theme.radius.pill },
    bandCell: { flex: 1 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', margin: -theme.spacing.xs },
    cell: { padding: theme.spacing.xs, gap: theme.spacing.xs + 2 },
    chip: {
      borderRadius: theme.radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dots: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
    dot: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
    },
    more: { marginLeft: theme.spacing.xxs },
  }),
);

/**
 * A palette as one band of colour, edge to edge: the quickest way to show what a season looks
 * like before any of its colours are named. Decorative; the named swatches carry the detail.
 */
export function PaletteBand({ colors, height = 12, shape = 'pill', testID }: PaletteBandProps) {
  const styles = useStyles();
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.band, shape === 'pill' && styles.bandPill, { height }]}
      testID={testID}
    >
      {colors.map((color, index) => (
        <View key={`${color.hex}-${index}`} style={[styles.bandCell, { backgroundColor: color.hex }]} />
      ))}
    </View>
  );
}

/** Props for {@link SwatchGrid}. */
export interface SwatchGridProps {
  colors: readonly GarmentColor[];
  /** `palette` shows plain chips; `avoid` marks each chip as one to steer clear of. */
  kind?: 'palette' | 'avoid';
  /** Names the list for screen readers: "Your palette". */
  accessibilityLabel: string;
  testID?: string;
}

/** Chips per row: four on a phone, six once the column is wide enough for them to stay legible. */
function columnsFor(windowWidth: number): number {
  return windowWidth >= 520 ? 6 : 4;
}

/**
 * Colours as named chips in a grid. Each chip is its colour with the name underneath, so a
 * palette can be read as well as seen (and found again in a shop).
 */
export function SwatchGrid({ colors, kind = 'palette', accessibilityLabel, testID }: SwatchGridProps) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const columns = columnsFor(width);
  const cellWidth = `${100 / columns}%` as const;

  return (
    <View role="list" accessibilityLabel={accessibilityLabel} style={styles.grid} testID={testID}>
      {colors.map((color, index) => (
        <View
          key={`${color.hex}-${index}`}
          accessible
          accessibilityLabel={kind === 'avoid' ? `Avoid ${color.name}` : color.name}
          role="listitem"
          style={[styles.cell, { width: cellWidth }]}
          testID={testID ? `${testID}-${index}` : undefined}
        >
          <View style={[styles.chip, { backgroundColor: color.hex, height: kind === 'avoid' ? 44 : 60 }]}>
            {kind === 'avoid' ? <Icon name="close" size={18} color={readableTextOn(color.hex)} /> : null}
          </View>
          <Text variant="caption" tone="muted" align="center" numberOfLines={2}>
            {color.name}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Props for {@link SwatchDots}. */
export interface SwatchDotsProps {
  colors: readonly Pick<GarmentColor, 'hex'>[];
  /** Diameter of a dot. Defaults to 16. */
  size?: number;
  /** Most dots drawn; the rest are counted ("+3"). Defaults to 6. */
  max?: number;
  testID?: string;
}

/**
 * A few small colour dots, for a row that only has room to hint at a list of colours.
 * Decorative: the row it sits in says the names.
 */
export function SwatchDots({ colors, size = 16, max = 6, testID }: SwatchDotsProps) {
  const styles = useStyles();
  const shown = colors.slice(0, max);
  const more = colors.length - shown.length;
  return (
    <View aria-hidden importantForAccessibility="no-hide-descendants" style={styles.dots} testID={testID}>
      {shown.map((color, index) => (
        <View
          key={`${color.hex}-${index}`}
          style={[
            styles.dot,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: color.hex,
            },
          ]}
        />
      ))}
      {more > 0 ? (
        <Text variant="caption" tone="muted" style={styles.more}>
          {`+${more}`}
        </Text>
      ) : null}
    </View>
  );
}
