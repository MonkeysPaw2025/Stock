import { OCCASION_INFO, OCCASIONS } from '@/shared/taxonomy';
import type { Occasion } from '@/shared/taxonomy';
import type { SpacingKey } from '@/theme';
import { ChipGroup, Stack, Text } from '@/ui';
import type { ChipOption } from '@/ui';

interface OccasionPickerBaseProps {
  /** `scroll` (default) is one line that scrolls sideways; `wrap` flows onto further lines. */
  layout?: 'scroll' | 'wrap';
  /** For `scroll`: the parent's horizontal padding, so the chips can run to the screen edge. */
  bleed?: SpacingKey;
  /** Show the selected occasion's one-line hint under the chips. Defaults to `false`. */
  showHint?: boolean;
  /** Offer only these occasions, in this order. Defaults to all of them. */
  occasions?: readonly Occasion[];
  /** Names the group for screen readers. Defaults to "Occasion". */
  accessibilityLabel?: string;
  /** Each chip gets `${testID}-${occasion}`. Defaults to `occasion-picker`. */
  testID?: string;
}

/** An occasion is always selected: pressing the selected chip does nothing. */
export interface OccasionPickerRequiredProps extends OccasionPickerBaseProps {
  allowNone?: false;
  value: Occasion | null;
  onChange: (occasion: Occasion) => void;
}

/** The selection can be cleared by pressing the selected chip, for "any occasion" filters. */
export interface OccasionPickerOptionalProps extends OccasionPickerBaseProps {
  allowNone: true;
  value: Occasion | null;
  onChange: (occasion: Occasion | null) => void;
}

/** Props for {@link OccasionPicker}. */
export type OccasionPickerProps = OccasionPickerRequiredProps | OccasionPickerOptionalProps;

/**
 * Chips for the nine occasions. A radio group; with `allowNone` the selected chip can be
 * pressed again to clear it. Start it from `useDefaultOccasion(date)`.
 */
export function OccasionPicker(props: OccasionPickerProps) {
  const {
    value,
    layout = 'scroll',
    bleed,
    showHint = false,
    occasions = OCCASIONS,
    accessibilityLabel = 'Occasion',
    testID = 'occasion-picker',
  } = props;

  const options: ChipOption<Occasion>[] = occasions.map((occasion) => ({
    value: occasion,
    label: OCCASION_INFO[occasion].label,
    testID: `${testID}-${occasion}`,
  }));

  const change = (next: Occasion | null): void => {
    if (props.allowNone) props.onChange(next);
    else if (next !== null) props.onChange(next);
  };

  const chips = (
    <ChipGroup
      options={options}
      value={value}
      onChange={change}
      allowDeselect={props.allowNone === true}
      layout={layout}
      bleed={bleed}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    />
  );

  if (!showHint) return chips;
  return (
    <Stack gap="sm">
      {chips}
      <Text variant="caption" tone="muted" testID={`${testID}-hint`}>
        {value ? OCCASION_INFO[value].hint : 'Any occasion'}
      </Text>
    </Stack>
  );
}
