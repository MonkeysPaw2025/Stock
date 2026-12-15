/**
 * Accessibility plumbing shared by the kit's controls. Internal to `src/ui`.
 */
import { Platform } from 'react-native';
import type { AccessibilityState, KeyDownEvent, PressableStateCallbackType } from 'react-native';

/**
 * The states a control can announce. Leave a key out when it does not apply to the control.
 *
 * Each state belongs to particular roles, and assistive technology ignores it elsewhere:
 * `selected` is for tabs (and options), `checked` for checkboxes, radios and switches, and
 * `pressed` for a button that toggles (a favourite heart).
 */
export interface ControlState {
  disabled?: boolean;
  selected?: boolean;
  checked?: boolean;
  busy?: boolean;
  expanded?: boolean;
  /** On or off, for a toggle button. Announced as "selected" on native and as a pressed button on the web. */
  pressed?: boolean;
}

/** Props that announce a control's state on every platform. Spread them onto the pressable. */
export interface StateProps {
  accessibilityState: AccessibilityState;
  'aria-disabled'?: boolean;
  'aria-selected'?: boolean;
  'aria-checked'?: boolean;
  'aria-busy'?: boolean;
  'aria-expanded'?: boolean;
  /** Web only: React Native's own props have no pressed state. */
  'aria-pressed'?: boolean;
}

/**
 * Builds the state props for a control. React Native reads `accessibilityState`; React Native
 * for Web only understands the `aria-*` spelling, so both are set.
 */
export function stateProps(state: ControlState): StateProps {
  const { pressed, ...native } = state;
  const props: StateProps = {
    // Native has no "pressed" state: a toggle button that is on carries the selected trait.
    accessibilityState: pressed === undefined ? native : { ...native, selected: pressed },
  };
  if (state.disabled !== undefined) props['aria-disabled'] = state.disabled;
  if (state.selected !== undefined) props['aria-selected'] = state.selected;
  if (state.checked !== undefined) props['aria-checked'] = state.checked;
  if (state.busy !== undefined) props['aria-busy'] = state.busy;
  if (state.expanded !== undefined) props['aria-expanded'] = state.expanded;
  // `aria-selected` is not allowed on a button, so on the web a toggle says `aria-pressed`.
  if (pressed !== undefined && Platform.OS === 'web') props['aria-pressed'] = pressed;
  return props;
}

/**
 * Marks a text input as failing validation for web screen readers. React Native has no
 * equivalent prop (the error text's live region does that job there), so this is empty on native.
 */
export function invalidProps(invalid: boolean): { 'aria-invalid'?: boolean } {
  return Platform.OS === 'web' && invalid ? { 'aria-invalid': true } : {};
}

/**
 * What a pressable's style and children callbacks receive. `hovered` and `focused` are only
 * reported by React Native for Web; on native they are simply absent.
 */
export interface InteractionState extends PressableStateCallbackType {
  hovered?: boolean;
  focused?: boolean;
}

/** Opacity for a pressable in its current state: dimmed when pressed, slightly when hovered. */
export function pressFeedback(state: InteractionState, disabled = false): number {
  if (disabled) return 0.45;
  if (state.pressed) return 0.72;
  if (state.hovered) return 0.9;
  return 1;
}

/** Caps how far the system font size setting can enlarge compact chrome (buttons, chips, badges). */
export const CHROME_FONT_SCALE = 1.5;

/** Native drivers do not exist on web; asking for one there only logs a warning. */
export const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/** Covers the parent. A plain object so it can be spread into other styles on every platform. */
export const FILL = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;

/**
 * Lets the Space key press a focused checkbox, radio, switch or tab on the web.
 *
 * React Native for Web presses a focused element on Enter, but on Space only when its role is
 * `button`. Keyboard users expect Space to toggle the other roles too. Spread the result onto
 * the pressable. On native it is empty: the platform's own keyboard handling applies there.
 */
export function spaceKeyProps(
  onPress: (() => void) | undefined,
  disabled = false,
): { onKeyDown?: (event: KeyDownEvent) => void } {
  if (Platform.OS !== 'web' || onPress === undefined || disabled) return {};
  return {
    onKeyDown: (event) => {
      if (event.nativeEvent.key !== ' ') return;
      // Otherwise the page scrolls as well.
      event.preventDefault();
      onPress();
    },
  };
}
