/**
 * Haptic feedback. Fire-and-forget: a missing actuator or an unsupported platform is not an error.
 */
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/** The kinds of feedback the app uses. */
export type HapticKind = 'selection' | 'light' | 'success' | 'warning' | 'error';

function play(kind: HapticKind): Promise<void> {
  switch (kind) {
    case 'selection':
      return Haptics.selectionAsync();
    case 'light':
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    case 'success':
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    case 'warning':
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    case 'error':
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  }
}

/**
 * Plays a haptic. Does nothing on web and when `enabled` is false; never throws and never needs
 * to be awaited.
 *
 * Services do not read app state, so the caller passes the user's preference:
 * `haptic('selection', settings.haptics)`.
 */
export function haptic(kind: HapticKind, enabled: boolean = true): void {
  if (!enabled || Platform.OS === 'web') return;
  try {
    play(kind).catch(() => undefined);
  } catch {
    // The native module is missing (unsupported device or a stripped build). Nothing to do.
  }
}
