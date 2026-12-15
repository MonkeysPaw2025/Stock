import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import type { ReactNode, Ref } from 'react';
import type { TextInputInstance, TextInputProps } from 'react-native';

import { createThemedStyles, HIT_TARGET, useTheme } from '@/theme';

import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { invalidProps } from '../internal/a11y';
import { Text } from '../Text';

/** Props for {@link TextField}. Other `TextInput` props (keyboard, autofill, submit) pass through. */
export interface TextFieldProps
  extends Omit<TextInputProps, 'style' | 'value' | 'onChangeText' | 'multiline' | 'editable' | 'ref'> {
  value: string;
  onChangeText: (text: string) => void;
  /** Shown above the input and used as its screen reader name. */
  label?: string;
  /** Guidance under the input. Hidden while an error is shown. */
  helper?: string;
  /** Validation message. Turns the border red and is announced when it appears. */
  error?: string | null;
  /** A taller input that grows with its content. */
  multiline?: boolean;
  /** Icon inside the leading edge of the input. */
  leadingIcon?: IconName;
  /** Content inside the trailing edge of the input: a unit, a small button. */
  trailing?: ReactNode;
  /** With `maxLength`: show "12/80" under the input. */
  showCount?: boolean;
  disabled?: boolean;
  /** Ref to the underlying input, for focusing the next field on submit. */
  inputRef?: Ref<TextInputInstance>;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.xs + 2 },
    box: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
      minHeight: HIT_TARGET + 4,
      paddingHorizontal: theme.spacing.md + 2,
      borderWidth: 1,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surface,
    },
    boxMultiline: { alignItems: 'flex-start', minHeight: 104 },
    input: {
      ...theme.typography.body,
      flex: 1,
      minWidth: 0,
      paddingVertical: theme.spacing.md,
      color: theme.colors.text,
      // The box draws the focus state; the browser's own ring would double it. Browsers paint
      // their default `auto` ring whatever its width, so the style has to change as well.
      outlineStyle: 'solid',
      outlineWidth: 0,
    },
    inputMultiline: { minHeight: 100, textAlignVertical: 'top' },
    leading: { paddingTop: 0 },
    leadingMultiline: { paddingTop: theme.spacing.md + 2 },
    footer: { flexDirection: 'row', gap: theme.spacing.md },
    footerText: { flex: 1 },
    disabled: { opacity: 0.5 },
  }),
);

/**
 * A labelled text input with helper text, an error state and an optional character count.
 * The border darkens on focus and turns red on error; the error text is a live region.
 */
export function TextField({
  value,
  onChangeText,
  label,
  helper,
  error,
  multiline = false,
  leadingIcon,
  trailing,
  showCount = false,
  disabled = false,
  inputRef,
  testID,
  onFocus,
  onBlur,
  maxLength,
  accessibilityLabel,
  ...inputProps
}: TextFieldProps) {
  const styles = useStyles();
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const hasError = typeof error === 'string' && error.length > 0;
  const borderColor = hasError ? theme.colors.danger : focused ? theme.colors.text : theme.colors.border;
  const count = showCount && maxLength !== undefined ? `${value.length}/${maxLength}` : null;

  return (
    <View style={[styles.root, disabled && styles.disabled]}>
      {label ? <Text variant="label">{label}</Text> : null}
      <View style={[styles.box, multiline && styles.boxMultiline, { borderColor }]}>
        {leadingIcon ? (
          <View style={multiline ? styles.leadingMultiline : styles.leading}>
            <Icon name={leadingIcon} size={18} tone="muted" />
          </View>
        ) : null}
        <TextInput
          {...inputProps}
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          multiline={multiline}
          editable={!disabled}
          maxLength={maxLength}
          accessibilityLabel={accessibilityLabel ?? label}
          aria-disabled={disabled}
          {...invalidProps(hasError)}
          // The faint token is too light to read (under 3:1); placeholders carry real hints.
          placeholderTextColor={theme.colors.textMuted}
          selectionColor={theme.colors.accent}
          cursorColor={theme.colors.accent}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[styles.input, multiline && styles.inputMultiline]}
          testID={testID}
        />
        {trailing}
      </View>
      {hasError || helper || count ? (
        <View style={styles.footer}>
          <View style={styles.footerText}>
            {hasError ? (
              <Text
                variant="caption"
                tone="danger"
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                testID={testID ? `${testID}-error` : undefined}
              >
                {error}
              </Text>
            ) : helper ? (
              <Text variant="caption" tone="muted">
                {helper}
              </Text>
            ) : null}
          </View>
          {count ? (
            <Text variant="caption" tone="muted">
              {count}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
