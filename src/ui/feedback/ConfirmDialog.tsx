import { createContext, use, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { createThemedStyles } from '@/theme';

import { Button } from '../controls/Button';
import { FILL } from '../internal/a11y';
import { Text } from '../Text';

/** The question a confirmation asks. */
export interface ConfirmOptions {
  /** The question, for example "Delete this outfit?". */
  title: string;
  /** What will happen, and whether it can be undone. */
  message?: string;
  /** Defaults to "Confirm". Name the action: "Delete", "Reset". */
  confirmLabel?: string;
  /** Defaults to "Cancel". */
  cancelLabel?: string;
  /** Styles the confirm button as destructive. */
  destructive?: boolean;
}

/** Props for {@link ConfirmDialog}. */
export interface ConfirmDialogProps extends ConfirmOptions {
  visible: boolean;
  onConfirm: () => void;
  /** Also called for the hardware back button, the Escape key and a press outside the dialog. */
  onCancel: () => void;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: theme.spacing.xxl },
    scrim: { ...FILL, backgroundColor: theme.colors.scrim },
    card: {
      width: '100%',
      maxWidth: 400,
      gap: theme.spacing.xl,
      padding: theme.spacing.xxl,
      borderRadius: theme.radius.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
      // Above the scrim, which comes later in the tree so that focus lands in the card first.
      zIndex: 1,
    },
    text: { gap: theme.spacing.sm },
    actions: { flexDirection: 'row', flexWrap: 'wrap-reverse', gap: theme.spacing.sm },
    action: { flexGrow: 1, flexBasis: 120 },
  }),
);

/**
 * A modal question with a cancel and a confirm button, built on the platform `Modal` so it
 * behaves the same on iOS, Android and the web (where `Alert.alert` does nothing).
 *
 * Controlled. Most callers want {@link useConfirm} instead, which wraps this in a promise.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
  testID = 'confirm-dialog',
}: ConfirmDialogProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View
          role="alertdialog"
          aria-modal
          aria-label={title}
          accessibilityViewIsModal
          style={styles.card}
          testID={testID}
        >
          <View style={styles.text}>
            <Text variant="heading" accessibilityRole="header" aria-level={2}>
              {title}
            </Text>
            {message ? (
              <Text variant="body" tone="muted">
                {message}
              </Text>
            ) : null}
          </View>
          <View style={styles.actions}>
            <Button
              label={cancelLabel}
              variant="secondary"
              onPress={onCancel}
              style={styles.action}
              testID={`${testID}-cancel`}
            />
            <Button
              label={confirmLabel}
              variant={destructive ? 'danger' : 'primary'}
              onPress={onConfirm}
              style={styles.action}
              testID={`${testID}-confirm`}
            />
          </View>
        </View>
        <Pressable
          // The card's Cancel button is the accessible way out; this is the pointer shortcut.
          aria-hidden
          importantForAccessibility="no"
          tabIndex={-1}
          onPress={onCancel}
          style={styles.scrim}
          testID={`${testID}-scrim`}
        />
      </View>
    </Modal>
  );
}

/** Asks a question and resolves to `true` when the user confirms, `false` otherwise. */
export type ConfirmFunction = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFunction | null>(null);

/** Props for {@link ConfirmProvider}. */
export interface ConfirmProviderProps {
  children?: ReactNode;
}

/**
 * Hosts the dialog behind {@link useConfirm}. Mount it once, inside the theme and safe-area
 * providers and around the navigator.
 */
export function ConfirmProvider({ children }: ConfirmProviderProps) {
  const [request, setRequest] = useState<ConfirmOptions | null>(null);
  // What the dialog shows. It keeps the last question while the dialog fades out.
  const [shown, setShown] = useState<ConfirmOptions | null>(null);
  if (request !== null && request !== shown) setShown(request);
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);

  const settle = (confirmed: boolean): void => {
    resolver.current?.(confirmed);
    resolver.current = null;
    setRequest(null);
  };

  const confirm = useMemo<ConfirmFunction>(
    () => (options) =>
      new Promise<boolean>((resolve) => {
        // A second question while one is open answers the first with "no".
        resolver.current?.(false);
        resolver.current = resolve;
        // A fresh object every time, so asking the same question twice still reopens the dialog.
        setRequest({ ...options });
      }),
    [],
  );

  useEffect(
    () => () => {
      // Nobody is left to answer: do not leave a caller waiting forever.
      resolver.current?.(false);
      resolver.current = null;
    },
    [],
  );

  return (
    <ConfirmContext value={confirm}>
      {children}
      {shown ? (
        <ConfirmDialog
          {...shown}
          visible={request !== null}
          onConfirm={() => settle(true)}
          onCancel={() => settle(false)}
        />
      ) : null}
    </ConfirmContext>
  );
}

/**
 * Promise-based confirmation for destructive actions:
 *
 * @example
 * const confirm = useConfirm();
 * if (await confirm({ title: 'Delete this outfit?', confirmLabel: 'Delete', destructive: true })) remove();
 *
 * Resolves `false` when the user cancels, presses outside, uses the back button or Escape, or
 * when another question replaces this one.
 *
 * @throws When there is no `ConfirmProvider` above the caller.
 */
export function useConfirm(): ConfirmFunction {
  const confirm = use(ConfirmContext);
  if (confirm === null) throw new Error('useConfirm must be used inside a ConfirmProvider (or UIProvider).');
  return confirm;
}
