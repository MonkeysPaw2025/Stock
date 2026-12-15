import { useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import type { Ref } from 'react';
import type { TextInputInstance } from 'react-native';

import { createThemedStyles, HIT_TARGET, useTheme } from '@/theme';

import { Icon } from '../Icon';
import { IconButton } from './IconButton';

/** Props for {@link SearchField}. */
export interface SearchFieldProps {
  value: string;
  onChangeText: (text: string) => void;
  /** Defaults to "Search". Also the screen reader name unless `accessibilityLabel` is given. */
  placeholder?: string;
  /** Called when the keyboard's search key is pressed. */
  onSubmit?: (text: string) => void;
  /** Called after the clear button empties the field. */
  onClear?: () => void;
  autoFocus?: boolean;
  accessibilityLabel?: string;
  inputRef?: Ref<TextInputInstance>;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: HIT_TARGET,
      paddingLeft: theme.spacing.md,
      paddingRight: theme.spacing.xs,
      gap: theme.spacing.sm,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceAlt,
    },
    // The field's focus indicator: the input's own ring is switched off below, and a caret alone
    // is easy to miss. An outline rather than a border, so it takes no room in the 44 pt field.
    focused: { outlineStyle: 'solid', outlineWidth: 1, outlineOffset: -1, outlineColor: theme.colors.text },
    input: {
      ...theme.typography.body,
      flex: 1,
      minWidth: 0,
      minHeight: HIT_TARGET,
      paddingVertical: theme.spacing.sm + 2,
      color: theme.colors.text,
      // Browsers paint their default `auto` focus ring whatever its width: change the style too.
      outlineStyle: 'solid',
      outlineWidth: 0,
    },
    // Keeps the row from jumping when the clear button appears.
    clearSlot: { width: 36, height: 36 },
  }),
);

/**
 * Hands the input to the caller's ref (object or callback) alongside the field's own, and
 * returns how to detach it again. A callback ref's own cleanup function is honoured.
 */
function attachRef(ref: Ref<TextInputInstance> | undefined, instance: TextInputInstance | null): () => void {
  if (typeof ref === 'function') {
    const cleanup = ref(instance);
    return typeof cleanup === 'function' ? cleanup : () => void ref(null);
  }
  if (ref) {
    ref.current = instance;
    return () => {
      ref.current = null;
    };
  }
  return () => undefined;
}

/**
 * A recessed search input with a clear button that appears once there is text. Clearing keeps
 * the cursor in the field, so the user can type the next search straight away (and keyboard
 * focus is not dropped when the clear button disappears). A hairline in the text colour marks
 * the field while it has focus.
 */
export function SearchField({
  value,
  onChangeText,
  placeholder = 'Search',
  onSubmit,
  onClear,
  autoFocus,
  accessibilityLabel,
  inputRef,
  testID,
}: SearchFieldProps) {
  const styles = useStyles();
  const theme = useTheme();
  const ownRef = useRef<TextInputInstance | null>(null);
  const [focused, setFocused] = useState(false);

  return (
    <View style={[styles.root, focused && styles.focused]}>
      <Icon name="search" size={18} tone="muted" />
      <TextInput
        ref={(instance) => {
          ownRef.current = instance;
          const detach = attachRef(inputRef, instance);
          return () => {
            ownRef.current = null;
            detach();
          };
        }}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.textMuted}
        selectionColor={theme.colors.accent}
        cursorColor={theme.colors.accent}
        accessibilityLabel={accessibilityLabel ?? placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
        inputMode="search"
        returnKeyType="search"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onSubmitEditing={(event) => onSubmit?.(event.nativeEvent.text)}
        style={styles.input}
        testID={testID}
      />
      <View style={styles.clearSlot}>
        {value.length > 0 ? (
          <IconButton
            icon="close-circle"
            size="sm"
            tone="muted"
            accessibilityLabel="Clear search"
            onPress={() => {
              onChangeText('');
              // The button unmounts now; without this, focus would fall back to the page.
              ownRef.current?.focus();
              onClear?.();
            }}
            testID={testID ? `${testID}-clear` : undefined}
          />
        ) : null}
      </View>
    </View>
  );
}
