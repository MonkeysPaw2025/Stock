import { StyleSheet, View } from 'react-native';

import { createThemedStyles } from '@/theme';

import { Text } from '../Text';
import { IconButton } from './IconButton';
import { canStep, clampToRange, stepValue } from './stepper';

/** Props for {@link Stepper}. */
export interface StepperProps {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  /** Distance of one press. Defaults to 1. */
  step?: number;
  /** Continue from the other end when stepping past a limit, as hours and minutes do. */
  wrap?: boolean;
  /** Shown at the leading edge and used to name the buttons ("Increase warmth"). */
  label?: string;
  /** How the value is written, for example zero-padded minutes or a level name. Defaults to the number. */
  formatValue?: (value: number) => string;
  /** Names the control for screen readers when there is no visible `label`. */
  accessibilityLabel?: string;
  disabled?: boolean;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    label: { flex: 1, minWidth: 0 },
    controls: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
    value: { minWidth: 48, paddingHorizontal: theme.spacing.xs },
    numerals: { fontVariant: ['tabular-nums'] },
  }),
);

/**
 * A minus button, a value and a plus button, for small whole-number choices: a level from 1 to
 * 5, an hour, a count. The buttons disable at the limits unless the range wraps, and the value
 * is a live region so a screen reader hears each change.
 */
export function Stepper({
  value,
  onChange,
  min,
  max,
  step,
  wrap,
  label,
  formatValue,
  accessibilityLabel,
  disabled = false,
  testID,
}: StepperProps) {
  const styles = useStyles();
  const range = { min, max, step, wrap };
  const current = clampToRange(value, range);
  const name = (accessibilityLabel ?? label ?? 'value').toLowerCase();
  const text = formatValue ? formatValue(current) : String(current);

  return (
    <View style={styles.root} testID={testID}>
      {label ? (
        <Text variant="bodyStrong" style={styles.label}>
          {label}
        </Text>
      ) : null}
      <View style={styles.controls}>
        <IconButton
          icon="remove"
          variant="outline"
          accessibilityLabel={`Decrease ${name}`}
          disabled={disabled || !canStep(current, -1, range)}
          onPress={() => onChange(stepValue(current, -1, range))}
          testID={testID ? `${testID}-decrease` : undefined}
        />
        <View style={styles.value}>
          <Text
            variant="subheading"
            align="center"
            tone={disabled ? 'faint' : 'default'}
            accessibilityLabel={`${accessibilityLabel ?? label ?? 'Value'}: ${text}`}
            accessibilityLiveRegion="polite"
            aria-live="polite"
            style={styles.numerals}
            testID={testID ? `${testID}-value` : undefined}
          >
            {text}
          </Text>
        </View>
        <IconButton
          icon="add"
          variant="outline"
          accessibilityLabel={`Increase ${name}`}
          disabled={disabled || !canStep(current, 1, range)}
          onPress={() => onChange(stepValue(current, 1, range))}
          testID={testID ? `${testID}-increase` : undefined}
        />
      </View>
    </View>
  );
}
