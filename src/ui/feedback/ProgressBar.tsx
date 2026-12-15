import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

import { statusColors } from '../internal/tones';
import type { StatusTone } from '../internal/tones';

/** Props for {@link ProgressBar}. */
export interface ProgressBarProps {
  /** Progress from 0 to `max`. Values outside that range are clamped. */
  value: number;
  /** The value that means "complete". Defaults to 1. */
  max?: number;
  /** Fill colour. `neutral` is the primary text colour. Defaults to `accent`. */
  tone?: StatusTone;
  /** Thickness in points. Defaults to 6. */
  height?: number;
  /** What is progressing, for screen readers. */
  accessibilityLabel?: string;
  testID?: string;
}

/** A determinate progress bar: a rounded track with a fill, announced with its percentage. */
export function ProgressBar({ value, max = 1, tone = 'accent', height = 6, accessibilityLabel, testID }: ProgressBarProps) {
  const theme = useTheme();
  const limit = max > 0 ? max : 1;
  const fraction = Number.isFinite(value) ? Math.min(1, Math.max(0, value / limit)) : 0;
  const percent = Math.round(fraction * 100);
  const fill = tone === 'neutral' ? theme.colors.text : statusColors(theme, tone).strong;

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      style={[styles.track, { height, borderRadius: height / 2, backgroundColor: theme.colors.surfaceAlt }]}
      testID={testID}
    >
      <View style={{ width: `${percent}%`, height, borderRadius: height / 2, backgroundColor: fill }} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { alignSelf: 'stretch', overflow: 'hidden' },
});
