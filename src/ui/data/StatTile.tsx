import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

import { Card } from '../feedback/Card';
import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { Text } from '../Text';
import { fitFontSize } from './fitText';

/** Props for {@link StatTile}. */
export interface StatTileProps {
  /** The figure. Pass it formatted ("42", "68%", "£12"). */
  value: string | number;
  /** What the figure counts. */
  label: string;
  /** A second, quieter line: a comparison or a period. */
  caption?: string;
  icon?: IconName;
  /** Makes the tile a button. */
  onPress?: () => void;
  testID?: string;
}

/** The figure never shrinks below caption size; past that it wraps rather than being cut off. */
const MIN_FIGURE_SIZE = 13;

// On iOS and Android the platform can shrink a line that our estimate still got wrong. The web
// ignores `adjustsFontSizeToFit`, and a single-line limit there would cut the figure short.
const NATIVE_FIT = Platform.OS === 'web' ? null : ({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.7 } as const);

/**
 * A big number with a label, for dashboards and insights. Tiles share a row evenly: put two or
 * three in a `Row align="stretch"`. A figure too long for its tile ("128,400" in a third of a
 * phone) is set smaller so that all of it shows; it is never cut off.
 */
export function StatTile({ value, label, caption, icon, onPress, testID }: StatTileProps) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const figure = String(value);
  const spoken = [label, figure, caption].filter(Boolean).join(', ');
  const base = theme.typography.title;
  const fontSize = fitFontSize(figure, width, base.fontSize, MIN_FIGURE_SIZE);
  const fitted =
    fontSize === base.fontSize
      ? null
      : { fontSize, lineHeight: Math.round((base.lineHeight * fontSize) / base.fontSize), letterSpacing: 0 };

  return (
    <Card onPress={onPress} accessibilityLabel={spoken} style={styles.root} testID={testID}>
      <View
        accessible={onPress === undefined}
        accessibilityLabel={spoken}
        onLayout={(event) => {
          const next = Math.floor(event.nativeEvent.layout.width);
          if (next !== width) setWidth(next);
        }}
        style={{ gap: theme.spacing.xs }}
      >
        {icon ? (
          <View style={{ marginBottom: theme.spacing.xs }}>
            <Icon name={icon} size={20} tone="muted" />
          </View>
        ) : null}
        <Text variant="title" {...NATIVE_FIT} style={[styles.numerals, fitted]}>
          {value}
        </Text>
        <Text variant="label" tone="muted">
          {label}
        </Text>
        {caption ? (
          <Text variant="caption" tone="muted">
            {caption}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minWidth: 0 },
  numerals: { fontVariant: ['tabular-nums'] },
});
