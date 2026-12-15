import { StyleSheet, View } from 'react-native';

import type { OutfitVerdict } from '@/shared/domain';
import { useTheme } from '@/theme';

import { Text } from '../Text';
import { verdictColor } from './ScoreRing';
import { clampScore, scoreBand } from './scoreBand';

/** Props for {@link ScoreBar}. */
export interface ScoreBarProps {
  /** What is being scored: "Colour", "Formality", "Weather", "Cohesion". */
  label: string;
  /** 0 to 100. */
  value: number;
  /** Band to colour the bar by. Defaults to the band of `value`. */
  verdict?: OutfitVerdict;
  /** Show the number at the trailing edge. Defaults to `true`. */
  showValue?: boolean;
  testID?: string;
}

const BAR_HEIGHT = 6;

/** One sub-score: a label, a bar coloured by band and the number. Stack several in a `Stack gap="md"`. */
export function ScoreBar({ label, value, verdict, showValue = true, testID }: ScoreBarProps) {
  const theme = useTheme();
  const score = clampScore(value);
  const color = verdictColor(theme, verdict ?? scoreBand(score));

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: score }}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={score}
      style={{ gap: theme.spacing.xs + 2 }}
      testID={testID}
    >
      <View style={styles.header}>
        <Text variant="label" style={styles.label}>
          {label}
        </Text>
        {showValue ? (
          <Text variant="label" tone="muted" style={styles.numerals}>
            {score}
          </Text>
        ) : null}
      </View>
      <View style={[styles.track, { backgroundColor: theme.colors.surfaceAlt }]}>
        <View style={[styles.fill, { width: `${score}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  label: { flex: 1, minWidth: 0 },
  numerals: { fontVariant: ['tabular-nums'] },
  track: { height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, overflow: 'hidden' },
  fill: { height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2 },
});
