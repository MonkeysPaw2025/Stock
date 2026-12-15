import type { ReactNode } from 'react';

import { ConfirmProvider } from './feedback/ConfirmDialog';
import { ToastProvider } from './feedback/Toast';

/** Props for {@link UIProvider}. */
export interface UIProviderProps {
  children?: ReactNode;
}

/**
 * Everything the kit needs mounted once per app: the toast host and the confirm dialog host.
 * Put it in the root layout, inside `ThemeProvider` and `SafeAreaProvider` and around the
 * navigator. `useToast` and `useConfirm` throw without it.
 */
export function UIProvider({ children }: UIProviderProps) {
  return (
    <ToastProvider>
      <ConfirmProvider>{children}</ConfirmProvider>
    </ToastProvider>
  );
}
