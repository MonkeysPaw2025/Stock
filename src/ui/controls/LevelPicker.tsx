import { Pressable, StyleSheet, View } from 'react-native';

import type { Level } from '@/shared/domain';
import { createThemedStyles, HIT_TARGET, useTheme } from '@/theme';

import { CHROME_FONT_SCALE, pressFeedback, spaceKeyProps, stateProps } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { Text } from '../Text';

const LEVELS: readonly Level[] = [1, 2, 3, 4, 5];

/** Props for {@link LevelPicker}. */
export interface LevelPickerProps {
  /** The selected level, or `null` when nothing is chosen yet. */
  value: Level | null;
  onChange: (value: Level) => void;
  /** What each step means: pass `FORMALITY_LABELS` or `WARMTH_LABELS` from the taxonomy. */
  labels: Record<Level, string>;
  /** Field label, shown above the steps. The selected step's name is shown beside it. */
  label?: string;
  /** Names the control for screen readers when there is no visible `label`. */
  accessibilityLabel?: string;
  disabled?: boolean;
  testID?: string;
}

const TRACK_PADDING = 3;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.sm },
    header: { flexDirection: 'row', alignItems: 'baseline', gap: theme.spacing.md },
    grow: { flex: 1, minWidth: 0 },
    track: {
      flexDirection: 'row',
      padding: TRACK_PADDING,
      minHeight: HIT_TARGET + TRACK_PADDING * 2,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceAlt,
    },
    step: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: HIT_TARGET,
      borderRadius: theme.radius.md - TRACK_PADDING,
      borderWidth: StyleSheet.hairlineWidth,
    },
    ends: { flexDirection: 'row', justifyContent: 'space-between', gap: theme.spacing.md },
    disabled: { opacity: 0.5 },
  }),
);

/**
 * Five labelled steps for the 1 to 5 scales (formality, warmth). The steps show their number,
 * the two ends are captioned, and the name of the chosen step is spelled out beside the label,
 * so the scale is readable without memorising it. Announced as a radio group.
 */
export function LevelPicker({
  value,
  onChange,
  labels,
  label,
  accessibilityLabel,
  disabled = false,
  testID,
}: LevelPickerProps) {
  const styles = useStyles();
  const theme = useTheme();

  return (
    <View style={[styles.root, disabled && styles.disabled]} testID={testID}>
      {label || value !== null ? (
        <View style={styles.header}>
          <Text variant="label" style={styles.grow}>
            {label ?? ''}
          </Text>
          {value !== null ? (
            <Text variant="label" tone="muted" testID={testID ? `${testID}-value` : undefined}>
              {labels[value]}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel ?? label} style={styles.track}>
        {LEVELS.map((level) => {
          const selected = level === value;
          const select = (): void => {
            if (!selected) onChange(level);
          };
          return (
            <Pressable
              key={level}
              accessibilityRole="radio"
              accessibilityLabel={`${level}, ${labels[level]}`}
              {...stateProps({ checked: selected, disabled })}
              {...spaceKeyProps(select, disabled)}
              disabled={disabled}
              onPress={select}
              style={(state: InteractionState) => [
                styles.step,
                {
                  backgroundColor: selected ? theme.colors.inverse : 'transparent',
                  borderColor: selected ? theme.colors.inverse : 'transparent',
                  opacity: selected ? 1 : pressFeedback(state),
                },
              ]}
              testID={testID ? `${testID}-${level}` : undefined}
            >
              <Text
                variant="bodyStrong"
                tone={selected ? 'onInverse' : 'muted'}
                maxFontSizeMultiplier={CHROME_FONT_SCALE}
              >
                {level}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.ends} aria-hidden importantForAccessibility="no-hide-descendants">
        <Text variant="caption" tone="muted">
          {labels[1]}
        </Text>
        <Text variant="caption" tone="muted" align="right">
          {labels[5]}
        </Text>
      </View>
    </View>
  );
}
