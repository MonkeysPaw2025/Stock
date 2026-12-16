import { StyleSheet, View } from 'react-native';

import { formatPercent } from '@/features/common';
import { createThemedStyles } from '@/theme';
import { Chip, Text } from '@/ui';

import type { CategoryBar, ColorSegment } from './insightsLogic';

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    bars: { gap: theme.spacing.md },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    barLabel: { width: 96 },
    track: {
      flex: 1,
      height: 10,
      borderRadius: 5,
      backgroundColor: theme.colors.surfaceAlt,
      overflow: 'hidden',
    },
    fill: { height: 10, borderRadius: 5, backgroundColor: theme.colors.text },
    fillLead: { backgroundColor: theme.colors.accent },
    barCount: { minWidth: 40, textAlign: 'right', fontVariant: ['tabular-nums'] },
    band: {
      flexDirection: 'row',
      height: 22,
      borderRadius: theme.radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      overflow: 'hidden',
    },
    other: { backgroundColor: theme.colors.surfaceAlt },
    colors: { gap: theme.spacing.md },
    legend: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  }),
);

/** Props for {@link CategoryBars}. */
export interface CategoryBarsProps {
  bars: readonly CategoryBar[];
  testID?: string;
}

/**
 * The wardrobe by kind, one drawn bar per category. The biggest group takes the accent; a kind
 * with nothing in it keeps its row, because a missing kind is itself worth seeing.
 */
export function CategoryBars({ bars, testID = 'category-bars' }: CategoryBarsProps) {
  const styles = useStyles();
  const most = bars.reduce((best, bar) => Math.max(best, bar.count), 0);
  // The accent marks the one biggest group. A tie has no biggest group, so nothing is marked.
  const lead = bars.filter((bar) => bar.count === most).length === 1 ? most : null;
  return (
    <View style={styles.bars} testID={testID}>
      {bars.map((bar) => (
        <View
          key={bar.category}
          accessible
          accessibilityLabel={`${bar.label}: ${bar.count}, ${formatPercent(bar.share)} of your pieces`}
          style={styles.barRow}
          testID={`${testID}-${bar.category}`}
        >
          <Text
            variant="label"
            tone={bar.count === 0 ? 'muted' : 'default'}
            numberOfLines={1}
            style={styles.barLabel}
          >
            {bar.label}
          </Text>
          <View style={styles.track}>
            {bar.count > 0 ? (
              <View
                style={[
                  styles.fill,
                  bar.count === lead && styles.fillLead,
                  { width: `${Math.max(4, Math.round(bar.fraction * 100))}%` },
                ]}
              />
            ) : null}
          </View>
          <Text
            variant="label"
            tone={bar.count === 0 ? 'muted' : 'default'}
            numberOfLines={1}
            style={styles.barCount}
          >
            {bar.count === 0 ? 'None' : String(bar.count)}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Props for {@link ColorBand}. */
export interface ColorBandProps {
  /** Every colour, largest first: one segment each. */
  segments: readonly ColorSegment[];
  /** The colours to name underneath. May end in an "Other" entry with no colour of its own. */
  legend: readonly ColorSegment[];
  testID?: string;
}

/**
 * The wardrobe's main colours as one band, each colour as wide as its share, with the leading
 * ones named and counted underneath. The colours are the garments' own: nothing here comes from
 * the theme.
 */
export function ColorBand({ segments, legend, testID = 'color-band' }: ColorBandProps) {
  const styles = useStyles();
  return (
    <View style={styles.colors} testID={testID}>
      <View aria-hidden importantForAccessibility="no-hide-descendants" style={styles.band}>
        {segments.map((segment) => (
          <View
            key={segment.name}
            style={[
              { flex: segment.count },
              segment.hex === null ? styles.other : { backgroundColor: segment.hex },
            ]}
          />
        ))}
      </View>
      <View role="list" accessibilityLabel="Colours by number of pieces" style={styles.legend}>
        {legend.map((segment) => (
          <View key={segment.name} role="listitem">
            <Chip
              label={`${segment.name} ${segment.count}`}
              color={segment.hex ?? undefined}
              size="sm"
              accessibilityLabel={`${segment.name}: ${segment.count}`}
              testID={`${testID}-${segment.name.toLowerCase().replace(/\s+/g, '-')}`}
            />
          </View>
        ))}
      </View>
    </View>
  );
}
