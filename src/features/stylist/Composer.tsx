import { useLayoutEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { TextInputInstance, TextInputKeyPressEvent } from 'react-native';

import { pressOpacity } from '@/features/common';
import type { PressState } from '@/features/common';
import { MAX_CHAT_TURN_LENGTH } from '@/shared/api';
import { createThemedStyles, HIT_TARGET, useTheme } from '@/theme';
import { Icon } from '@/ui';

/** Props for {@link Composer}. */
export interface ComposerProps {
  value: string;
  onChangeText: (text: string) => void;
  /** Send what is typed. Called by the send button and, on the web, by Enter. */
  onSend: () => void;
  /** Stop the reply that is arriving. */
  onStop: () => void;
  /** A reply is arriving: the send button becomes a stop button. Typing stays possible. */
  busy: boolean;
  placeholder?: string;
  testID?: string;
}

const LINE_HEIGHT = 23;
const PADDING_VERTICAL = 10;
const MIN_HEIGHT = HIT_TARGET;
/** Five lines, then the field scrolls. */
const MAX_HEIGHT = LINE_HEIGHT * 5 + PADDING_VERTICAL * 2;

const clampHeight = (height: number): number => Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(height)));

/** The part of a web textarea the auto-grow needs. */
interface MeasurableTextArea {
  style: { height: string };
  scrollHeight: number;
}

const isMeasurable = (node: unknown): node is MeasurableTextArea =>
  typeof node === 'object' && node !== null && 'scrollHeight' in node && 'style' in node;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flexDirection: 'row', alignItems: 'flex-end', gap: theme.spacing.sm },
    field: {
      flex: 1,
      minWidth: 0,
      borderWidth: 1,
      borderRadius: 22,
      backgroundColor: theme.colors.surface,
      paddingHorizontal: theme.spacing.lg,
    },
    input: {
      ...theme.typography.body,
      color: theme.colors.text,
      paddingVertical: PADDING_VERTICAL,
      minHeight: MIN_HEIGHT,
      maxHeight: MAX_HEIGHT,
      textAlignVertical: 'center',
      // The field draws the focus state; the browser's own ring would double it.
      outlineStyle: 'solid',
      outlineWidth: 0,
    },
    action: {
      width: HIT_TARGET,
      height: HIT_TARGET,
      borderRadius: HIT_TARGET / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);

/**
 * The message field of the stylist chat. It grows with what is typed, up to five lines. The
 * button beside it sends, and turns into a stop button while a reply is arriving.
 *
 * On a phone the return key adds a line and the button sends. On the web Enter sends and
 * Shift+Enter adds a line, and text being composed by an input method is never sent early.
 */
export function Composer({
  value,
  onChangeText,
  onSend,
  onStop,
  busy,
  placeholder = 'Ask the stylist',
  testID = 'stylist',
}: ComposerProps) {
  const styles = useStyles();
  const theme = useTheme();
  const inputRef = useRef<TextInputInstance>(null);
  const [focused, setFocused] = useState(false);
  const [webHeight, setWebHeight] = useState(MIN_HEIGHT);
  const canSend = value.trim().length > 0 && !busy;

  // A textarea does not size itself. Collapse it, read what the text needs, and set that.
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const node: unknown = inputRef.current;
    if (!isMeasurable(node)) return;
    const previous = node.style.height;
    node.style.height = '0px';
    const next = clampHeight(node.scrollHeight);
    node.style.height = previous;
    setWebHeight(next);
  }, [value]);

  const handleKeyPress = (event: TextInputKeyPressEvent): void => {
    if (Platform.OS !== 'web') return;
    const key: { key: string; shiftKey?: boolean; isComposing?: boolean; keyCode?: number } =
      event.nativeEvent;
    if (key.key !== 'Enter' || key.shiftKey === true) return;
    // An input method uses Enter to accept a word; that is not a send.
    if (key.isComposing === true || key.keyCode === 229) return;
    event.preventDefault();
    if (canSend) onSend();
  };

  return (
    <View style={styles.root}>
      <View style={[styles.field, { borderColor: focused ? theme.colors.text : theme.colors.border }]}>
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          multiline
          maxLength={MAX_CHAT_TURN_LENGTH}
          placeholder={placeholder}
          // The faint token is too light to read; a placeholder carries a real hint.
          placeholderTextColor={theme.colors.textMuted}
          selectionColor={theme.colors.accent}
          cursorColor={theme.colors.accent}
          accessibilityLabel="Message to the stylist"
          autoCapitalize="sentences"
          onKeyPress={handleKeyPress}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, Platform.OS === 'web' ? { height: webHeight } : null]}
          testID={`${testID}-input`}
        />
      </View>
      {busy ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Stop the reply"
          onPress={onStop}
          style={(state: PressState) => [
            styles.action,
            { backgroundColor: theme.colors.inverse, opacity: pressOpacity(state) },
          ]}
          testID={`${testID}-stop`}
        >
          <Icon name="stop" size={18} tone="onInverse" />
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send"
          accessibilityState={{ disabled: !canSend }}
          aria-disabled={!canSend}
          disabled={!canSend}
          onPress={onSend}
          style={(state: PressState) => [
            styles.action,
            {
              backgroundColor: canSend ? theme.colors.accent : theme.colors.surfaceAlt,
              opacity: canSend ? pressOpacity(state) : 1,
            },
          ]}
          testID={`${testID}-send`}
        >
          <Icon name="arrow-up" size={20} tone={canSend ? 'onAccent' : 'faint'} />
        </Pressable>
      )}
    </View>
  );
}
