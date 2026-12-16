import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import type { ReactElement, ReactNode, Ref } from 'react';
import type { RefreshControlProps, ScrollViewInstance, StyleProp, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { createThemedStyles, MAX_CONTENT_WIDTH, useTheme } from '@/theme';

/** Props for {@link Screen}. */
export interface ScreenProps {
  children?: ReactNode;
  /** Scroll the content when it is taller than the screen. Defaults to `false`. */
  scroll?: boolean;
  /** Fixed above the content, inside the safe area: normally a `ScreenHeader`. */
  header?: ReactNode;
  /** Pinned under the content, above the keyboard and the home indicator: primary actions. */
  footer?: ReactNode;
  /**
   * Safe-area edges the screen pads itself. Defaults to both. Tab screens pass `['top']`,
   * because the tab bar already covers the bottom inset.
   */
  edges?: readonly ('top' | 'bottom')[];
  /** Horizontal padding around the content. Defaults to `true`. Turn it off for edge-to-edge lists. */
  padded?: boolean;
  /** Move the content and footer out of the keyboard's way. Defaults to `true`. */
  keyboardAvoiding?: boolean;
  /**
   * Hand the whole area under the header to the content: no width cap and no padding. For a
   * screen whose content scrolls itself across the window (a virtualised grid, a chat) and caps
   * its own column, so the scrollbar sits at the window's edge. Not for use with `scroll`.
   * Defaults to `false`.
   */
  fill?: boolean;
  /** Extra style for the content container (the capped, centred column). */
  contentStyle?: StyleProp<ViewStyle>;
  /** Pull-to-refresh control. Only used when `scroll` is on. */
  refreshControl?: ReactElement<RefreshControlProps>;
  /** Ref to the scroll view. Only attached when `scroll` is on. */
  scrollRef?: Ref<ScrollViewInstance>;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.bg },
    flex: { flex: 1 },
    // Centred column: full width on a phone, capped on tablets and wide web.
    frame: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' },
    // Always present so the layout does not shift; only its colour changes.
    headerRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'transparent' },
    headerRuleVisible: { borderBottomColor: theme.colors.border },
    padded: { paddingHorizontal: theme.spacing.lg },
    scrollContent: { flexGrow: 1, paddingTop: theme.spacing.sm },
    fixedContent: { flex: 1, paddingTop: theme.spacing.sm },
    footer: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.colors.border,
      backgroundColor: theme.colors.bg,
    },
    footerInner: { paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.md },
  }),
);

/**
 * The frame every screen sits in: theme background, safe-area padding, optional scrolling,
 * keyboard avoidance, a content column capped at `MAX_CONTENT_WIDTH` and centred on wide
 * screens, and optional fixed header and sticky footer slots.
 *
 * On wide web the scroll view still spans the window (so the scrollbar sits at the window edge)
 * while the content column stays centred. A hairline appears under the fixed header once
 * content has scrolled beneath it.
 */
export function Screen({
  children,
  scroll = false,
  header,
  footer,
  edges = DEFAULT_EDGES,
  padded = true,
  keyboardAvoiding = true,
  fill = false,
  contentStyle,
  refreshControl,
  scrollRef,
  testID,
}: ScreenProps) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [scrolled, setScrolled] = useState(false);
  const top = edges.includes('top') ? insets.top : 0;
  const bottom = edges.includes('bottom') ? insets.bottom : 0;
  // With a footer the bottom inset belongs to the footer; the content just needs breathing room.
  const contentBottom = (footer ? 0 : bottom) + theme.spacing.xxxl;

  return (
    <View
      style={[styles.root, { paddingTop: top, paddingLeft: insets.left, paddingRight: insets.right }]}
      testID={testID}
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        enabled={keyboardAvoiding}
      >
        {header ? (
          <View style={[styles.headerRule, scroll && scrolled && styles.headerRuleVisible]}>
            <View style={styles.frame}>{header}</View>
          </View>
        ) : null}
        {scroll ? (
          <ScrollView
            ref={scrollRef}
            style={styles.flex}
            contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottom }]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={KEYBOARD_DISMISS_MODE}
            refreshControl={refreshControl}
            onScroll={
              header
                ? (event) => {
                    const next = event.nativeEvent.contentOffset.y > 2;
                    if (next !== scrolled) setScrolled(next);
                  }
                : undefined
            }
            scrollEventThrottle={32}
          >
            <View style={[styles.frame, styles.flex, padded && styles.padded, contentStyle]}>{children}</View>
          </ScrollView>
        ) : fill ? (
          <View style={[styles.flex, contentStyle]}>{children}</View>
        ) : (
          <View
            style={[
              styles.frame,
              styles.fixedContent,
              padded && styles.padded,
              { paddingBottom: contentBottom },
              contentStyle,
            ]}
          >
            {children}
          </View>
        )}
        {footer ? (
          <View style={styles.footer}>
            <View style={[styles.frame, styles.footerInner, { paddingBottom: bottom + theme.spacing.md }]}>
              {footer}
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

const DEFAULT_EDGES = ['top', 'bottom'] as const;

/**
 * Dragging the content puts the on-screen keyboard away on phones. Not on the web: there is no
 * keyboard to put away, and React Native for Web implements `on-drag` by blurring the focused
 * input on every scroll event, including the scroll the browser itself does to bring a field
 * into view when the user tabs to it. With it, a keyboard user could never type in a field
 * below the fold.
 */
const KEYBOARD_DISMISS_MODE = Platform.select({ ios: 'interactive', android: 'on-drag', default: 'none' } as const);
