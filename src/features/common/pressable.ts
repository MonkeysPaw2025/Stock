/**
 * Press feedback and state announcements for the pressables a feature draws itself (a radio
 * card, a calendar cell, a row that opens something). One copy for every feature folder, built on
 * the helpers the design system's own controls use, so a hand-made control feels and announces
 * itself like a kit control.
 */
import { Platform } from 'react-native';
import type { AccessibilityState, KeyDownEvent } from 'react-native';

import { pressFeedback, spaceKeyProps, stateProps } from '@/ui';
import type { InteractionState, StateProps } from '@/ui';

/** What a pressable's style callback receives. `hovered` and `focused` exist on the web only. */
export type PressState = InteractionState;

/** Opacity for a pressable in its current state: dimmed when pressed, slightly when hovered. */
export function pressOpacity(state: PressState, disabled = false): number {
  return pressFeedback(state, disabled);
}

/** Announces a radio or checkbox state on native (`accessibilityState`) and on the web (`aria-*`). */
export function checkedProps(checked: boolean, disabled = false): StateProps {
  return stateProps({ checked, disabled });
}

/** Announces whether a disclosure is open. */
export function expandedProps(expanded: boolean): StateProps {
  return stateProps({ expanded });
}

interface CurrentDateProps {
  accessibilityState: AccessibilityState;
  'aria-current'?: 'date';
}

/** Announces the current day of a calendar: `aria-current="date"` on the web, selected on native. */
export function currentDateProps(current: boolean): CurrentDateProps {
  if (!current) return { accessibilityState: {} };
  return Platform.OS === 'web'
    ? { accessibilityState: {}, 'aria-current': 'date' }
    : { accessibilityState: { selected: true } };
}

/**
 * Lets Space activate a control whose role is not a button. Browsers press buttons with Space
 * but leave radios and checkboxes built from other elements alone; React Native for Web only
 * wires Enter. Empty on native.
 */
export function spaceKey(
  onPress: () => void,
  disabled = false,
): { onKeyDown?: (event: KeyDownEvent) => void } {
  return spaceKeyProps(onPress, disabled);
}
