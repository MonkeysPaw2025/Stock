import { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import type { ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { createThemedStyles, MAX_CONTENT_WIDTH } from '@/theme';

import { IconButton } from '../controls/IconButton';
import { FILL, USE_NATIVE_DRIVER } from '../internal/a11y';
import { useReducedMotion } from '../internal/useReducedMotion';
import { Text } from '../Text';

/** Props for {@link Sheet}. */
export interface SheetProps {
  visible: boolean;
  /**
   * Asked for by the close button, a press on the scrim, a downward drag on the handle, the
   * Android back button and the Escape key. Set `visible` to `false` in response.
   */
  onClose: () => void;
  title?: string;
  /** One line under the title. */
  description?: string;
  children?: ReactNode;
  /** Pinned under the content: the sheet's primary action. */
  footer?: ReactNode;
  /** Scroll the content when it is taller than the sheet. Defaults to `true`. Turn it off when the content brings its own list. */
  scroll?: boolean;
  /** Allow closing by scrim, drag, back button and Escape. Defaults to `true`. The close button always works. */
  dismissable?: boolean;
  /** Screen reader label of the close button. Defaults to "Close". */
  closeLabel?: string;
  testID?: string;
}

/** Dragging the handle this far down, or flicking it this fast, closes the sheet. */
const CLOSE_DISTANCE = 96;
const CLOSE_VELOCITY = 0.9;
/** The sheet never covers more than this share of the window. */
const MAX_HEIGHT_FRACTION = 0.9;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flex: 1 },
    scrim: { ...FILL, backgroundColor: theme.colors.scrim },
    fill: FILL,
    // Above the scrim, which comes later in the tree so that focus lands in the panel first.
    avoider: { flex: 1, justifyContent: 'flex-end', zIndex: 1, pointerEvents: 'box-none' },
    panel: {
      width: '100%',
      maxWidth: MAX_CONTENT_WIDTH,
      alignSelf: 'center',
      borderTopLeftRadius: theme.radius.xl,
      borderTopRightRadius: theme.radius.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: 0,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
      overflow: 'hidden',
    },
    grabber: { alignItems: 'center', paddingTop: theme.spacing.sm, paddingBottom: theme.spacing.xs },
    handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: theme.colors.border },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: theme.spacing.md,
      paddingLeft: theme.spacing.xl,
      paddingRight: theme.spacing.sm,
      paddingBottom: theme.spacing.sm,
    },
    titles: { flex: 1, minWidth: 0, gap: theme.spacing.xxs, paddingTop: theme.spacing.sm },
    body: { flexShrink: 1 },
    content: { paddingHorizontal: theme.spacing.xl, paddingTop: theme.spacing.sm },
    footer: {
      paddingHorizontal: theme.spacing.xl,
      paddingTop: theme.spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.colors.border,
    },
  }),
);

/**
 * A bottom sheet built on the platform `Modal`: scrim, drag handle, title, scrollable content,
 * optional pinned footer and safe-area padding.
 *
 * It closes on a scrim press, a downward drag of the handle, the Android back button and, on
 * the web, the Escape key; there the modal also keeps keyboard focus inside the sheet and
 * returns it to the opener afterwards. On wide screens the sheet is a centred column. Motion is
 * a short slide, or a plain cut when the system asks for reduced motion.
 */
export function Sheet({
  visible,
  onClose,
  title,
  description,
  children,
  footer,
  scroll = true,
  dismissable = true,
  closeLabel = 'Close',
  testID = 'sheet',
}: SheetProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();

  // Stays mounted for the length of the exit animation after `visible` turns false.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  // 0 is off screen, 1 is open. `drag` is how far the handle has been pulled down, in points.
  const [progress] = useState(() => new Animated.Value(0));
  const [drag] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!mounted) return undefined;
    if (visible) drag.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: reducedMotion ? 0 : visible ? 260 : 200,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    animation.start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
    return () => animation.stop();
  }, [drag, mounted, progress, reducedMotion, visible]);

  // Rebuilt only when `onClose` or `dismissable` change. With the React Compiler an inline
  // `onClose` is stable between renders, so a drag in progress keeps its handlers.
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          dismissable && gesture.dy > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        // On the web a mouse drag over the title would start a text selection, which makes the
        // responder system ask to take the gesture away. Keep it.
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_event, gesture) => drag.setValue(Math.max(0, gesture.dy)),
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > CLOSE_DISTANCE || gesture.vy > CLOSE_VELOCITY) {
            onClose();
            return;
          }
          Animated.spring(drag, { toValue: 0, bounciness: 0, useNativeDriver: USE_NATIVE_DRIVER }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(drag, { toValue: 0, bounciness: 0, useNativeDriver: USE_NATIVE_DRIVER }).start();
        },
      }),
    [dismissable, drag, onClose],
  );

  if (!mounted) return null;

  const translateY = Animated.add(
    progress.interpolate({ inputRange: [0, 1], outputRange: [windowHeight, 0] }),
    drag,
  );
  const maxHeight = Math.max(240, windowHeight * MAX_HEIGHT_FRACTION - insets.top);
  const bottomPadding = insets.bottom + BOTTOM_GAP;
  const requestClose = (): void => {
    if (dismissable) onClose();
  };

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={requestClose}
    >
      <View style={styles.root}>
        {/* A modal window is not resized for the keyboard on Android either, so pad on both. */}
        <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={styles.avoider}>
          <Animated.View
            role="dialog"
            aria-modal
            aria-label={title}
            accessibilityViewIsModal
            style={[styles.panel, { maxHeight, transform: [{ translateY }] }]}
            testID={testID}
          >
            <View {...panResponder.panHandlers}>
              <View style={styles.grabber}>
                <View style={styles.handle} />
              </View>
              <View style={styles.header}>
                <View style={styles.titles}>
                  {title ? (
                    <Text
                      variant="heading"
                      accessibilityRole="header"
                      aria-level={2}
                      selectable={false}
                      testID={`${testID}-title`}
                    >
                      {title}
                    </Text>
                  ) : null}
                  {description ? (
                    <Text variant="caption" tone="muted" selectable={false}>
                      {description}
                    </Text>
                  ) : null}
                </View>
                <IconButton icon="close" accessibilityLabel={closeLabel} onPress={onClose} testID={`${testID}-close`} />
              </View>
            </View>
            {scroll ? (
              <ScrollView
                style={styles.body}
                contentContainerStyle={[styles.content, { paddingBottom: footer ? BOTTOM_GAP : bottomPadding }]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {children}
              </ScrollView>
            ) : (
              <View style={[styles.body, styles.content, { paddingBottom: footer ? BOTTOM_GAP : bottomPadding }]}>
                {children}
              </View>
            )}
            {footer ? <View style={[styles.footer, { paddingBottom: bottomPadding }]}>{footer}</View> : null}
          </Animated.View>
        </KeyboardAvoidingView>
        <Animated.View style={[styles.scrim, { opacity: progress }]}>
          <Pressable
            // The close button is the accessible way out; this is the pointer shortcut.
            aria-hidden
            importantForAccessibility="no"
            tabIndex={-1}
            onPress={requestClose}
            style={styles.fill}
            testID={`${testID}-scrim`}
          />
        </Animated.View>
      </View>
    </Modal>
  );
}

const BOTTOM_GAP = 16;
