import { Pressable, StyleSheet, View } from 'react-native';

import { HIT_TARGET, useTheme } from '@/theme';

import { glyphPalette } from '../garments/glyphColor';
import { Icon } from '../Icon';
import { normalizeHex, readableInk } from '../internal/color';
import { pressFeedback, spaceKeyProps, stateProps } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { Text } from '../Text';

/** Props for {@link ColorSwatch}. */
export interface ColorSwatchProps {
  /** The colour to show, `#RRGGBB`. This is data (a garment or palette colour), not a theme colour. */
  color: string;
  /** The colour's name, read by screen readers. */
  name?: string;
  /** Diameter of the disc in points. Defaults to 32. A pressable swatch always has a 44 pt target. */
  size?: number;
  selected?: boolean;
  /** Shown inside a selected swatch instead of a check mark: its position in an ordered selection. */
  order?: number;
  /** Makes the swatch a control. Without it the swatch is a plain colour dot. */
  onPress?: () => void;
  disabled?: boolean;
  /** How a pressable swatch is announced. `ColorPicker` sets it. Defaults to `checkbox`. */
  role?: 'checkbox' | 'radio';
  testID?: string;
}

const RING_GAP = 3;
const RING_WIDTH = 2;

/**
 * A disc of one colour. It always has a rim that contrasts with the background, so white, cream
 * and black stay visible on both themes; a selected swatch gains an outer ring and a check mark
 * (or its order number) in whichever ink reads on that colour.
 */
export function ColorSwatch({
  color,
  name,
  size = 32,
  selected = false,
  order,
  onPress,
  disabled = false,
  role = 'checkbox',
  testID,
}: ColorSwatchProps) {
  const theme = useTheme();
  const fill = normalizeHex(color);
  const rim = glyphPalette(fill, theme.colors.surface).outline;
  const ink = readableInk(fill);
  const ring = size + (RING_GAP + RING_WIDTH) * 2;

  const disc = (
    <View
      style={[
        styles.ring,
        {
          width: ring,
          height: ring,
          borderRadius: ring / 2,
          borderColor: selected ? theme.colors.text : 'transparent',
        },
      ]}
    >
      <View
        style={[
          styles.disc,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: fill, borderColor: rim },
        ]}
      >
        {selected ? (
          order !== undefined ? (
            <Text variant="label" allowFontScaling={false} style={{ color: ink }}>
              {order}
            </Text>
          ) : (
            <Icon name="checkmark" size={Math.round(size * 0.56)} color={ink} />
          )
        ) : null}
      </View>
    </View>
  );

  if (onPress === undefined) {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={name ?? fill} testID={testID}>
        {disc}
      </View>
    );
  }

  const target = Math.max(HIT_TARGET, ring);
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={name ?? fill}
      {...stateProps({ checked: selected, disabled })}
      {...spaceKeyProps(onPress, disabled)}
      disabled={disabled}
      onPress={onPress}
      style={(state: InteractionState) => [
        styles.target,
        { width: target, height: target, opacity: pressFeedback(state, disabled) },
      ]}
      testID={testID}
    >
      {disc}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  target: { alignItems: 'center', justifyContent: 'center' },
  ring: { alignItems: 'center', justifyContent: 'center', borderWidth: RING_WIDTH },
  disc: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
});
