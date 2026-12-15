import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { GarmentColor } from '@/shared/domain';
import { NAMED_COLORS } from '@/shared/taxonomy';
import { HIT_TARGET, useTheme } from '@/theme';

import { normalizeHex } from '../internal/color';
import { Text } from '../Text';
import { ColorSwatch } from './ColorSwatch';
import { toggleInSelection } from './selection';

interface ColorPickerBaseProps {
  /** The colours on offer. Defaults to the taxonomy's `NAMED_COLORS`. */
  colors?: readonly { name: string; hex: string }[];
  /** Field label, shown above the grid. */
  label?: string;
  /** Names the grid for screen readers when there is no visible `label`. */
  accessibilityLabel?: string;
  disabled?: boolean;
  testID?: string;
}

/** Props for a single-colour {@link ColorPicker}. */
export interface ColorPickerSingleProps extends ColorPickerBaseProps {
  multiple?: false;
  value: GarmentColor | null;
  onChange: (color: GarmentColor) => void;
}

/** Props for a {@link ColorPicker} that picks an ordered list of colours. */
export interface ColorPickerMultipleProps extends ColorPickerBaseProps {
  multiple: true;
  /** Selected colours in the order they were picked (dominant first, for a garment). */
  value: readonly GarmentColor[];
  onChange: (colors: GarmentColor[]) => void;
  /** Most colours that can be picked. Defaults to 3, the most a garment can have. */
  max?: number;
}

/** Props for {@link ColorPicker}: one colour by default, an ordered list with `multiple`. */
export type ColorPickerProps = ColorPickerSingleProps | ColorPickerMultipleProps;

const sameColor = (a: GarmentColor, b: GarmentColor): boolean => normalizeHex(a.hex) === normalizeHex(b.hex);

const DISC = 32;

/**
 * Column width for a grid `width` across in which every cell is at least a touch target wide and
 * the first and last discs of a full row sit flush with the grid's edges.
 */
function cellWidth(width: number): number {
  const columns = Math.floor((width - DISC) / HIT_TARGET) + 1;
  if (!(width > 0) || columns < 2) return HIT_TARGET;
  // A hair under the exact share, so rounding can never push the last cell onto the next row.
  return Math.floor(((width - DISC) / (columns - 1)) * 100) / 100 - 0.01;
}

/**
 * A grid of named colours. Returns `GarmentColor` values (upper-case hex and a name), ready for
 * the domain model.
 *
 * In `multiple` mode the swatches show their pick order, because for a garment the first colour
 * is the dominant one. A selected colour that is not in the grid (one the AI tagger named, for
 * example) is shown first so the current value is always visible and can be removed.
 */
export function ColorPicker(props: ColorPickerProps) {
  const theme = useTheme();
  const [gridWidth, setGridWidth] = useState(0);
  const { colors = NAMED_COLORS, label, accessibilityLabel, disabled = false, testID } = props;
  const cell = cellWidth(gridWidth);
  // Cells are wider than the discs in them; pulling the grid out by the difference lines the
  // outer discs up with the label above.
  const bleed = (cell - DISC) / 2;

  const selected: readonly GarmentColor[] = props.multiple ? props.value : props.value ? [props.value] : [];
  const max = props.multiple ? (props.max ?? 3) : 1;
  const offered = colors.map((color): GarmentColor => ({ hex: normalizeHex(color.hex), name: color.name }));
  const extras = selected
    .filter((color) => !offered.some((entry) => sameColor(entry, color)))
    .map((color): GarmentColor => ({ hex: normalizeHex(color.hex), name: color.name }));
  const isFull = props.multiple === true && selected.length >= max;

  const press = (color: GarmentColor): void => {
    if (props.multiple) {
      const next = toggleInSelection(props.value, color, max, sameColor);
      if (next !== props.value) props.onChange([...next]);
    } else if (!props.value || !sameColor(props.value, color)) {
      props.onChange(color);
    }
  };

  const summary = selected.map((color) => color.name).join(', ');

  return (
    <View style={{ gap: theme.spacing.sm }} testID={testID}>
      {label || summary ? (
        <View style={[styles.header, { gap: theme.spacing.md }]}>
          <Text variant="label" style={styles.grow}>
            {label ?? ''}
          </Text>
          {summary ? (
            <Text
              variant="label"
              tone="muted"
              numberOfLines={1}
              style={styles.summary}
              testID={testID ? `${testID}-value` : undefined}
            >
              {summary}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View
        onLayout={(event) => {
          const next = Math.round(event.nativeEvent.layout.width);
          if (next !== gridWidth) setGridWidth(next);
        }}
      >
        <View
          accessibilityRole={props.multiple ? undefined : 'radiogroup'}
          accessibilityLabel={accessibilityLabel ?? label}
          style={[styles.grid, { marginHorizontal: -bleed }]}
        >
          {[...extras, ...offered].map((color) => {
            const position = selected.findIndex((entry) => sameColor(entry, color));
            const isSelected = position !== -1;
            return (
              <View key={color.hex} style={[styles.cell, { width: cell }]}>
                <ColorSwatch
                  color={color.hex}
                  name={color.name}
                  size={DISC}
                  selected={isSelected}
                  order={props.multiple && isSelected ? position + 1 : undefined}
                  role={props.multiple ? 'checkbox' : 'radio'}
                  disabled={disabled || (isFull && !isSelected)}
                  onPress={() => press(color)}
                  testID={testID ? `${testID}-${color.hex.slice(1).toLowerCase()}` : undefined}
                />
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'baseline' },
  grow: { flex: 1, minWidth: 0 },
  summary: { flexShrink: 1, maxWidth: '60%' },
  // Swatch targets are 44 pt squares in cells that touch, so the grid needs no gap of its own.
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { alignItems: 'center' },
});
