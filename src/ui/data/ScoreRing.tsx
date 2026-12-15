import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import type { OutfitVerdict } from '@/shared/domain';
import { useTheme } from '@/theme';
import type { Theme } from '@/theme';

import { FILL } from '../internal/a11y';
import { Text } from '../Text';
import { clampScore, ringGeometry, ringLabelFontSize, scoreBand, VERDICT_LABELS } from './scoreBand';

/** Props for {@link ScoreRing}. */
export interface ScoreRingProps {
  /** 0 to 100. Rounded for display; out-of-range values are clamped. */
  score: number;
  /** The engine's verdict for this score. Pass it when you have an `OutfitScore`; otherwise the band is derived from the number. */
  verdict?: OutfitVerdict;
  /** Diameter in points. Defaults to 64. The number scales with it. */
  size?: number;
  /** Ring thickness. Defaults to a tenth of the size. */
  strokeWidth?: number;
  /**
   * Write the verdict ("Great", "Needs work") under the number. The word is set smaller in a
   * small ring and left out when the ring has no room for it: "Great" needs about 72 pt,
   * "Needs work" about 112 pt. Screen readers always get the verdict.
   */
  showLabel?: boolean;
  /** Read by screen readers instead of "Score 82 out of 100, good". */
  accessibilityLabel?: string;
  testID?: string;
}

/** The colour of each band. Colour is never the only signal: the arc length and the number say the same thing. */
export function verdictColor(theme: Theme, verdict: OutfitVerdict): string {
  switch (verdict) {
    case 'great':
      return theme.colors.success;
    case 'good':
      return theme.colors.text;
    case 'fair':
      return theme.colors.warning;
    case 'off':
      return theme.colors.danger;
  }
}

/**
 * A circular 0 to 100 score: an arc coloured by band around the number. Works from a 36 pt
 * list accessory to a 140 pt hero.
 */
export function ScoreRing({
  score,
  verdict,
  size = 64,
  strokeWidth,
  showLabel = false,
  accessibilityLabel,
  testID,
}: ScoreRingProps) {
  const theme = useTheme();
  const value = clampScore(score);
  const band = verdict ?? scoreBand(value);
  const stroke = strokeWidth ?? Math.max(3, Math.round(size / 10));
  const ring = ringGeometry(size, stroke, value);
  const color = verdictColor(theme, band);
  // The word only shows when it fits inside the ring; otherwise the number takes the room.
  const labelledNumberSize = Math.round(size * 0.3);
  const labelSize = showLabel
    ? ringLabelFontSize(VERDICT_LABELS[band], ring.radius - stroke / 2, Math.round(labelledNumberSize * 1.1))
    : null;
  const numberSize = labelSize === null ? Math.round(size * 0.34) : labelledNumberSize;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel ?? `Score ${value} out of 100, ${VERDICT_LABELS[band].toLowerCase()}`}
      style={{ width: size, height: size }}
      testID={testID}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle
          cx={ring.centre}
          cy={ring.centre}
          r={ring.radius}
          stroke={theme.colors.border}
          strokeWidth={stroke}
          fill="none"
        />
        {value > 0 ? (
          <Circle
            cx={ring.centre}
            cy={ring.centre}
            r={ring.radius}
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={[ring.filled, ring.circumference]}
            fill="none"
            // Start at twelve o'clock and run clockwise.
            transform={`rotate(-90 ${ring.centre} ${ring.centre})`}
          />
        ) : null}
      </Svg>
      <View style={styles.centre}>
        <Text
          variant="title"
          allowFontScaling={false}
          style={{ fontSize: numberSize, lineHeight: Math.round(numberSize * 1.1), letterSpacing: -0.5 }}
        >
          {value}
        </Text>
        {labelSize !== null ? (
          <Text
            variant="overline"
            tone="muted"
            allowFontScaling={false}
            numberOfLines={1}
            style={{ fontSize: labelSize, letterSpacing: labelSize / 10 }}
          >
            {VERDICT_LABELS[band]}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { ...FILL, alignItems: 'center', justifyContent: 'center' },
});
