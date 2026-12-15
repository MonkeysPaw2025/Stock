import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

import { toneColor } from '../internal/tones';
import type { Tone } from '../internal/tones';
import { Text } from '../Text';

/** Props for {@link Spinner}. */
export interface SpinnerProps {
  /** `small` fits inside buttons and rows; `large` is for whole panels. Defaults to `small`. */
  size?: 'small' | 'large';
  /** Colour tone. Defaults to `muted`. */
  tone?: Tone;
  /** What is loading. Shown under a large spinner and always read by screen readers. Defaults to "Loading". */
  label?: string;
  /** Show the label under the spinner. Defaults to `true` for `large`, `false` for `small`. */
  showLabel?: boolean;
  testID?: string;
}

/** An indeterminate activity indicator in a theme tone, announced as busy. */
export function Spinner({ size = 'small', tone = 'muted', label = 'Loading', showLabel, testID }: SpinnerProps) {
  const theme = useTheme();
  const withLabel = showLabel ?? size === 'large';
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      aria-busy
      style={[styles.root, { gap: theme.spacing.sm }]}
      testID={testID}
    >
      {/* The wrapper is the labelled progress bar; the indicator inside must not be a second, nameless one. */}
      <ActivityIndicator size={size} color={toneColor(theme, tone)} aria-hidden importantForAccessibility="no" />
      {withLabel ? (
        <Text variant="caption" tone="muted" align="center">
          {label}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', justifyContent: 'center' },
});
