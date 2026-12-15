/**
 * Theme access for components. Tokens live in `./tokens`; this module turns the user's theme
 * setting and the device colour scheme into the active `Theme` and hands it to the tree.
 *
 * Usage
 *   <ThemeProvider mode={settings.themeMode}>...</ThemeProvider>
 *   const theme = useTheme();
 *   const useStyles = createThemedStyles((theme) => StyleSheet.create({ ... }));  // module scope
 *   const styles = useStyles();                                                   // in a component
 */
import { createContext, createElement, useContext, useMemo, useSyncExternalStore } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { Appearance } from 'react-native';

import { darkTheme, lightTheme } from './tokens';
import type { Theme } from './tokens';

export * from './tokens';

/** The user's theme preference. `system` follows the device. */
export type ThemeMode = 'system' | 'light' | 'dark';

/** A resolved colour scheme. */
export type ColorScheme = Theme['scheme'];

function subscribeToSystemScheme(onChange: () => void): () => void {
  const subscription = Appearance.addChangeListener(onChange);
  return () => subscription.remove();
}

function readSystemScheme(): ColorScheme {
  return Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';
}

function readServerScheme(): ColorScheme {
  return 'light';
}

/**
 * The device colour scheme, updated live when the user switches it.
 *
 * Built on `useSyncExternalStore` so a client-rendered web app paints the right scheme on its
 * first frame, and a statically rendered one hydrates against the same `light` snapshot the
 * server used and only then switches, instead of logging a hydration mismatch.
 */
export function useSystemColorScheme(): ColorScheme {
  return useSyncExternalStore(subscribeToSystemScheme, readSystemScheme, readServerScheme);
}

/** Resolves a theme preference against the device scheme. */
export function resolveColorScheme(mode: ThemeMode, system: ColorScheme): ColorScheme {
  return mode === 'system' ? system : mode;
}

/** The token set for a colour scheme. Always returns one of two stable objects. */
export function themeForScheme(scheme: ColorScheme): Theme {
  return scheme === 'dark' ? darkTheme : lightTheme;
}

const ThemeContext = createContext<Theme>(lightTheme);

/** Props for {@link ThemeProvider}. */
export interface ThemeProviderProps {
  /** `system` follows the device scheme and updates live; `light` and `dark` pin it. */
  mode: ThemeMode;
  children?: ReactNode;
}

/** Provides the active theme to everything below it. Providers can be nested. */
export function ThemeProvider({ mode, children }: ThemeProviderProps): ReactElement {
  const system = useSystemColorScheme();
  const theme = themeForScheme(resolveColorScheme(mode, system));
  return createElement(ThemeContext, { value: theme }, children);
}

/** The active theme. Falls back to the light theme outside a {@link ThemeProvider}. */
export function useTheme(): Theme {
  return useContext(ThemeContext);
}

/**
 * Builds a styles hook from a theme-to-styles factory. Call it once at module scope.
 *
 * The factory runs at most once per theme for the whole app (not once per component instance),
 * and the hook returns the same object on every render, so it is safe to use in long lists and
 * needs no memoisation at the call site.
 *
 * @example
 * const useStyles = createThemedStyles((theme) =>
 *   StyleSheet.create({ card: { backgroundColor: theme.colors.surface, padding: theme.spacing.lg } }),
 * );
 * function Card() {
 *   const styles = useStyles();
 *   return <View style={styles.card} />;
 * }
 */
export function createThemedStyles<S>(factory: (theme: Theme) => S): () => S {
  const cache = new WeakMap<Theme, { styles: S }>();
  const stylesFor = (theme: Theme): S => {
    const cached = cache.get(theme);
    if (cached) return cached.styles;
    const styles = factory(theme);
    cache.set(theme, { styles });
    return styles;
  };
  return function useStyles(): S {
    return stylesFor(useTheme());
  };
}

/**
 * Builds styles from the active theme inside a component. The result is memoised per component
 * instance and recomputed when the theme or the factory changes, so pass a module-scope factory
 * (or let the React Compiler keep an inline one stable). Prefer {@link createThemedStyles} for
 * components that are rendered many times.
 */
export function useThemedStyles<S>(factory: (theme: Theme) => S): S {
  const theme = useTheme();
  return useMemo(() => factory(theme), [factory, theme]);
}
