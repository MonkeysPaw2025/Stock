import { ScrollView, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import type { SpacingKey } from '@/theme';

import type { IconName } from '../Icon';
import { Chip } from './Chip';
import { nextSingleSelection, toggleInSelection } from './selection';

/** One choice in a {@link ChipGroup}. */
export interface ChipOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  /** Leading colour dot, `#RRGGBB`. */
  color?: string;
  disabled?: boolean;
  testID?: string;
}

interface ChipGroupBaseProps<T extends string> {
  options: readonly ChipOption<T>[];
  /** `wrap` flows onto further lines; `scroll` is a single line that scrolls sideways. Defaults to `wrap`. */
  layout?: 'wrap' | 'scroll';
  /**
   * For `scroll`: lets the chips run to the screen edge by cancelling this much parent padding
   * (pass the padding of the surrounding screen, usually `lg`).
   */
  bleed?: SpacingKey;
  size?: 'sm' | 'md';
  /** Names the group for screen readers, for example "Occasion". */
  accessibilityLabel?: string;
  testID?: string;
}

/** Props for a single-choice {@link ChipGroup}. */
export interface ChipGroupSingleProps<T extends string> extends ChipGroupBaseProps<T> {
  multiple?: false;
  // `NoInfer`: the value type comes from `options` alone, so a mismatched handler is an error
  // at the handler instead of silently widening the type to `string`.
  value: NoInfer<T> | null;
  onChange: (value: NoInfer<T> | null) => void;
  /** Pressing the selected chip clears the selection. Defaults to `false`. */
  allowDeselect?: boolean;
}

/** Props for a multiple-choice {@link ChipGroup}. */
export interface ChipGroupMultipleProps<T extends string> extends ChipGroupBaseProps<T> {
  multiple: true;
  value: readonly NoInfer<T>[];
  onChange: (value: NoInfer<T>[]) => void;
  /** Most chips that can be selected. Further chips are disabled once it is reached. */
  max?: number;
}

/** Props for {@link ChipGroup}: single choice by default, several with `multiple`. */
export type ChipGroupProps<T extends string> = ChipGroupSingleProps<T> | ChipGroupMultipleProps<T>;

/**
 * A set of chips that behaves as one control: a radio group for a single choice, a set of
 * checkboxes for several. Controlled: it reports the next value and renders the one it is given.
 */
export function ChipGroup<T extends string>(props: ChipGroupProps<T>) {
  const theme = useTheme();
  const { options, layout = 'wrap', bleed, size, accessibilityLabel, testID } = props;

  const isSelected = (value: T): boolean =>
    props.multiple ? props.value.includes(value) : props.value === value;
  const isFull = props.multiple === true && props.max !== undefined && props.value.length >= props.max;

  const press = (value: T): void => {
    if (props.multiple) {
      const next = toggleInSelection(props.value, value, props.max);
      if (next !== props.value) props.onChange([...next]);
    } else {
      const next = nextSingleSelection(props.value, value, props.allowDeselect ?? false);
      if (next !== props.value) props.onChange(next);
    }
  };

  const chips = options.map((option) => {
    const selected = isSelected(option.value);
    return (
      <Chip
        key={option.value}
        label={option.label}
        icon={option.icon}
        color={option.color}
        size={size}
        selected={selected}
        disabled={option.disabled === true || (isFull && !selected)}
        role={props.multiple ? 'checkbox' : 'radio'}
        onPress={() => press(option.value)}
        testID={option.testID}
      />
    );
  });

  const role = props.multiple ? undefined : 'radiogroup';

  if (layout === 'scroll') {
    const edge = bleed === undefined ? 0 : theme.spacing[bleed];
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole={role}
        accessibilityLabel={accessibilityLabel}
        style={[styles.scroll, { marginHorizontal: -edge }]}
        contentContainerStyle={[styles.scrollContent, { gap: theme.spacing.sm, paddingHorizontal: edge }]}
        keyboardShouldPersistTaps="handled"
        testID={testID}
      >
        {chips}
      </ScrollView>
    );
  }

  return (
    <View
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel}
      style={[styles.wrap, { gap: theme.spacing.sm }]}
      testID={testID}
    >
      {chips}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  scroll: { flexGrow: 0 },
  // Room for the chips' enlarged touch targets, so the scroll view does not clip them.
  scrollContent: { alignItems: 'center', paddingVertical: 4 },
});
