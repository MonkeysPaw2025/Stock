import { Pressable, StyleSheet, View } from 'react-native';

import { HIT_TARGET, useTheme } from '@/theme';

import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { CHROME_FONT_SCALE, pressFeedback, spaceKeyProps, stateProps } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { Text } from '../Text';

/** One segment of a {@link SegmentedControl}. */
export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  testID?: string;
}

/** Props for {@link SegmentedControl}. */
export interface SegmentedControlProps<T extends string> {
  /** Two to four segments read well on a phone. */
  options: readonly SegmentOption<T>[];
  /** The selected segment. Its type comes from `options`. */
  value: NoInfer<T>;
  onChange: (value: NoInfer<T>) => void;
  /** Names the control for screen readers, for example "Wardrobe view". */
  accessibilityLabel?: string;
  testID?: string;
}

const TRACK_PADDING = 3;

/**
 * A switch between a few views of the same thing (pieces and outfits, week and month). The
 * selected segment is a raised tile on a recessed track. Announced as a tab list.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  testID,
}: SegmentedControlProps<T>) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[styles.track, { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md }]}
      testID={testID}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const select = (): void => {
          if (!selected) onChange(option.value);
        };
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            {...stateProps({ selected })}
            {...spaceKeyProps(select)}
            onPress={select}
            style={styles.segment}
            testID={option.testID}
          >
            {(state: InteractionState) => (
              <View
                style={[
                  styles.tile,
                  {
                    gap: theme.spacing.xs + 2,
                    borderRadius: theme.radius.md - TRACK_PADDING,
                    backgroundColor: selected ? theme.colors.surface : 'transparent',
                    borderColor: selected ? theme.colors.border : 'transparent',
                    opacity: selected ? 1 : pressFeedback(state),
                  },
                ]}
              >
                {option.icon ? <Icon name={option.icon} size={16} tone={selected ? 'default' : 'muted'} /> : null}
                <Text
                  variant="label"
                  tone={selected ? 'default' : 'muted'}
                  numberOfLines={1}
                  maxFontSizeMultiplier={CHROME_FONT_SCALE}
                  style={styles.label}
                >
                  {option.label}
                </Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', paddingHorizontal: TRACK_PADDING, minHeight: HIT_TARGET },
  // The pressable is as tall as the track, so the touch target is the full 44 pt; the tile
  // drawn inside it is inset by the track's padding.
  segment: { flex: 1, paddingVertical: TRACK_PADDING },
  tile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  label: { flexShrink: 1 },
});
