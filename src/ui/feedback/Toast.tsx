import { createContext, use, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { createThemedStyles, HIT_TARGET, MAX_CONTENT_WIDTH } from '@/theme';

import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { CHROME_FONT_SCALE, pressFeedback, USE_NATIVE_DRIVER } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { useReducedMotion } from '../internal/useReducedMotion';
import { Text } from '../Text';
import { toastDuration } from './toastTiming';

/** What kind of news a toast carries. It picks the icon; the colours stay neutral. */
export type ToastTone = 'neutral' | 'success' | 'danger';

/** A toast to show. */
export interface ToastOptions {
  /** One short sentence. */
  message: string;
  /** Defaults to `neutral`. */
  tone?: ToastTone;
  /** One follow-up, typically "Undo". Pressing it also dismisses the toast. */
  action?: { label: string; onPress: () => void };
  /**
   * Milliseconds on screen. Leave it out for a time that suits the length of the message;
   * pass 0 for a toast that stays until it is dismissed or replaced.
   */
  duration?: number;
  testID?: string;
}

/** What {@link useToast} returns. Both functions are stable across renders. */
export interface ToastApi {
  /** Shows a toast, replacing the current one. A bare string is a neutral message. */
  show: (toast: ToastOptions | string) => void;
  /** Hides the current toast, if any. */
  dismiss: () => void;
}

interface ActiveToast extends ToastOptions {
  id: number;
}

const ToastContext = createContext<ToastApi | null>(null);

const ICONS: Record<ToastTone, IconName> = {
  neutral: 'information-circle',
  success: 'checkmark-circle',
  danger: 'alert-circle',
};

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    // Covers the screen without taking touches; only the toast itself is interactive.
    host: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      alignItems: 'center',
      paddingHorizontal: theme.spacing.lg,
      pointerEvents: 'box-none',
    },
    toast: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      width: '100%',
      maxWidth: MAX_CONTENT_WIDTH - theme.spacing.lg * 2,
      minHeight: HIT_TARGET + 4,
      paddingVertical: theme.spacing.sm,
      paddingLeft: theme.spacing.lg,
      paddingRight: theme.spacing.sm,
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.inverse,
    },
    body: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    message: { flex: 1, minWidth: 0, paddingVertical: theme.spacing.xs },
    button: {
      minHeight: HIT_TARGET,
      minWidth: HIT_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: theme.spacing.sm,
    },
    actionLabel: { textDecorationLine: 'underline' },
  }),
);

interface ToastHostProps {
  toast: ActiveToast | null;
  onDismiss: () => void;
}

function ToastHost({ toast, onDismiss }: ToastHostProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  // The toast being drawn. It outlives `toast` by the length of the exit animation.
  const [shown, setShown] = useState<ActiveToast | null>(toast);
  if (toast !== null && toast !== shown) setShown(toast);

  useEffect(() => {
    const visible = toast !== null;
    const animation = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: reducedMotion ? 0 : visible ? 200 : 140,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    animation.start(({ finished }) => {
      if (finished && !visible) setShown(null);
    });
    return () => animation.stop();
  }, [progress, reducedMotion, toast]);

  useEffect(() => {
    if (toast === null) return undefined;
    const duration = toastDuration(toast.message, toast.action !== undefined, toast.duration);
    if (duration === null) return undefined;
    const timer = setTimeout(onDismiss, duration);
    return () => clearTimeout(timer);
  }, [onDismiss, toast]);

  const tone = shown?.tone ?? 'neutral';
  return (
    <View
      // Always mounted, so screen readers register the region before its content changes.
      role="status"
      aria-live="polite"
      accessibilityLiveRegion="polite"
      style={[styles.host, { paddingTop: insets.top + TOP_GAP }]}
    >
      {shown ? (
        <Animated.View
          role={tone === 'danger' ? 'alert' : undefined}
          style={[
            styles.toast,
            {
              opacity: progress,
              transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }],
            },
          ]}
          testID={shown.testID ?? 'toast'}
        >
          {/* A toast sits over the top of the screen, back button included: a tap anywhere on its
              message puts it away, so it is never in the way for longer than the user wants. The
              close button is the control screen readers and keyboards get. */}
          <Pressable
            accessible={false}
            focusable={false}
            onPress={onDismiss}
            style={styles.body}
            testID="toast-body"
          >
            <Icon name={ICONS[tone]} size={20} tone="onInverse" />
            <Text variant="label" tone="onInverse" style={styles.message}>
              {shown.message}
            </Text>
          </Pressable>
          {shown.action ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                shown.action?.onPress();
                onDismiss();
              }}
              style={(state: InteractionState) => [styles.button, { opacity: pressFeedback(state) }]}
              testID="toast-action"
            >
              <Text
                variant="label"
                tone="onInverse"
                maxFontSizeMultiplier={CHROME_FONT_SCALE}
                style={styles.actionLabel}
              >
                {shown.action.label}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            onPress={onDismiss}
            style={(state: InteractionState) => [styles.button, { opacity: pressFeedback(state) }]}
            testID="toast-dismiss"
          >
            <Icon name="close" size={18} tone="onInverse" />
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

const TOP_GAP = 8;

/** Props for {@link ToastProvider}. */
export interface ToastProviderProps {
  children?: ReactNode;
}

/**
 * Hosts the app's toasts. Mount it once, inside the theme and safe-area providers and around
 * the navigator. Toasts appear at the top of the screen, clear of tab bars, sticky footers and
 * the keyboard, one at a time: a new toast replaces the current one. A toast covers the screen's
 * header while it is up; a tap on it (or its close button) puts it away at once.
 *
 * A toast is drawn in the root view, so it sits underneath an open `Sheet` or `ConfirmDialog`
 * (those are native modals). Close the modal first, then show the toast.
 */
export function ToastProvider({ children }: ToastProviderProps) {
  const [toast, setToast] = useState<ActiveToast | null>(null);

  const api = useMemo<ToastApi>(
    () => ({
      show: (input) => {
        const options = typeof input === 'string' ? { message: input } : input;
        setToast((current) => ({ ...options, id: (current?.id ?? 0) + 1 }));
        // iOS has no live regions; Android and the web announce the region themselves.
        if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(options.message);
      },
      dismiss: () => setToast(null),
    }),
    [],
  );

  return (
    <ToastContext value={api}>
      {children}
      <ToastHost toast={toast} onDismiss={api.dismiss} />
    </ToastContext>
  );
}

/**
 * Shows short confirmations ("Outfit saved") and recoverable errors from anywhere under a
 * {@link ToastProvider}. Toasts dismiss themselves and are announced to screen readers.
 *
 * @throws When there is no `ToastProvider` above the caller.
 */
export function useToast(): ToastApi {
  const api = use(ToastContext);
  if (api === null) throw new Error('useToast must be used inside a ToastProvider (or UIProvider).');
  return api;
}
