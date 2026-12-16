import { DefaultTheme, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import type { ErrorBoundaryProps, Theme as NavigationTheme } from 'expo-router';
import { Stack } from 'expo-router/stack';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initialWindowMetrics, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { DEV_ROUTES_ENABLED } from '@/config';
import { syncDailyReminder } from '@/services';
import { flushPersistence, useHydrated, useProfileStore, useSessionStore } from '@/state';
import { createThemedStyles, HIT_TARGET, MAX_CONTENT_WIDTH, ThemeProvider, useTheme } from '@/theme';
import { UIProvider } from '@/ui';

// Keep the native splash screen up until the stores have loaded, so the first thing on screen is
// the right screen in the right theme. Must run at module scope: inside a component is too late.
SplashScreen.preventAutoHideAsync().catch(() => undefined);

/**
 * Route names of the root stack. A name is the route file's path inside `src/app` without its
 * extension. Paths for navigation live in `@/routes`; these are only for configuring the stack.
 */
const SCREEN = {
  tabs: '(tabs)',
  onboarding: 'onboarding/index',
  garmentNew: 'garment/new',
  garment: 'garment/[id]',
  outfitGenerate: 'outfit/generate',
  outfitBuilder: 'outfit/builder',
  outfit: 'outfit/[id]',
  check: 'check',
  battle: 'battle',
  colorAnalysis: 'color-analysis',
  shop: 'shop',
  paywall: 'paywall',
  insights: 'insights',
  settings: 'settings',
  devGallery: 'dev-gallery',
  devFeatures: 'dev-features',
} as const;

/**
 * Task flows open over the screen they were started from: a sheet on iOS, a screen that slides
 * up on Android. The web stack has no modal presentation, so there they are ordinary pushes.
 */
const MODAL_OPTIONS = Platform.select({
  ios: { presentation: 'modal' },
  android: { presentation: 'modal', animation: 'slide_from_bottom' },
  default: { presentation: 'card' },
} as const);

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flex: 1 },
    launch: { flex: 1, backgroundColor: theme.colors.bg },
    recovery: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.bg,
      paddingHorizontal: theme.spacing.xxl,
    },
    recoveryBody: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignItems: 'center', gap: theme.spacing.md },
    recoveryTitle: { ...theme.typography.title, color: theme.colors.text, textAlign: 'center' },
    recoveryText: { ...theme.typography.body, color: theme.colors.textMuted, textAlign: 'center' },
    recoveryDetail: { ...theme.typography.caption, color: theme.colors.textFaint, textAlign: 'center' },
    recoveryButton: {
      minHeight: HIT_TARGET + 4,
      minWidth: 160,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: theme.spacing.md,
      paddingHorizontal: theme.spacing.xxl,
      borderRadius: theme.radius.pill,
      backgroundColor: theme.colors.inverse,
    },
    recoveryButtonPressed: { opacity: 0.8 },
    recoveryButtonLabel: { ...theme.typography.bodyStrong, color: theme.colors.onInverse },
  }),
);

/** Keeps everything outside the React tree (status bar, window background) in step with the theme. */
function ThemedChrome() {
  const theme = useTheme();

  useEffect(() => {
    // The native root view (and the page body on web) shows through during transitions and
    // overscroll. Left at its default it flashes white in the dark theme.
    SystemUI.setBackgroundColorAsync(theme.colors.bg).catch(() => undefined);
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      // Makes scrollbars, form controls and the browser's own UI follow the app's theme.
      document.documentElement.style.colorScheme = theme.scheme;
    }
  }, [theme]);

  return <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />;
}

/** Calm full-screen fallback for a crash, with a way back. Needs only a theme and safe-area insets. */
function RecoveryScreen({ error, retry }: ErrorBoundaryProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    // If the crash happened during launch, the splash screen would otherwise hide this forever.
    SplashScreen.hide();
  }, []);

  return (
    <View
      style={[styles.recovery, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      testID="error-screen"
    >
      <View style={styles.recoveryBody}>
        <Text accessibilityRole="header" style={styles.recoveryTitle}>
          Something went wrong
        </Text>
        <Text style={styles.recoveryText}>
          This screen ran into a problem. Your wardrobe is saved on this device.
        </Text>
        {__DEV__ ? (
          <Text style={styles.recoveryDetail} numberOfLines={4}>
            {error.message}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            retry().catch(() => undefined);
          }}
          style={({ pressed }) => [styles.recoveryButton, pressed && styles.recoveryButtonPressed]}
          testID="error-retry"
        >
          <Text style={styles.recoveryButtonLabel}>Try again</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Root error boundary. Expo Router renders this in place of the whole layout when anything below
 * throws while rendering, so it brings its own theme: the layout's providers are gone by then.
 */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  const themeMode = useProfileStore((state) => state.settings.themeMode);
  return (
    <ThemeProvider mode={themeMode}>
      <ThemedChrome />
      <RecoveryScreen {...props} />
    </ThemeProvider>
  );
}

/** Session data that should be current whenever the app is in front of the user. */
function useForegroundSync() {
  const location = useProfileStore((state) => state.settings.location);

  // On launch, and again whenever the location setting changes. A no-op while the weather is fresh.
  useEffect(() => {
    void useSessionStore.getState().refreshWeather();
  }, [location]);

  // A reminder that is on is scheduled again at launch: a restored backup or a reinstall brings
  // the setting back but not the notification. Never asks for permission here; the settings
  // screen does that, and shows what stands in the way.
  useEffect(() => {
    const reminder = useProfileStore.getState().settings.dailyReminder;
    if (Platform.OS !== 'web' && reminder.enabled) void syncDailyReminder(reminder, { ask: false });
  }, []);

  useEffect(() => {
    void useSessionStore.getState().checkApi();
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') {
        void useSessionStore.getState().refreshWeather();
        void useSessionStore.getState().checkApi();
      } else {
        // The app may be killed without warning once it is in the background.
        void flushPersistence();
      }
    });
    return () => subscription.remove();
  }, []);
}

function RootNavigator() {
  const theme = useTheme();
  const onboardingCompleted = useProfileStore((state) => state.onboardingCompleted);
  useForegroundSync();

  useEffect(() => {
    SplashScreen.hide();
  }, []);

  // The navigators paint these behind and between screens, so they must match the theme too.
  const navigationTheme = useMemo<NavigationTheme>(
    () => ({
      dark: theme.scheme === 'dark',
      colors: {
        primary: theme.colors.accent,
        background: theme.colors.bg,
        card: theme.colors.surface,
        text: theme.colors.text,
        border: theme.colors.border,
        notification: theme.colors.accent,
      },
      fonts: DefaultTheme.fonts,
    }),
    [theme],
  );

  return (
    <NavigationThemeProvider value={navigationTheme}>
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.bg } }}
        // A crash in one screen is contained to that screen: the rest of the app keeps working.
        unstable_screenErrorBoundary={RecoveryScreen}
      >
        {/* Everything except onboarding needs onboarding to be done; until then it leads there. */}
        <Stack.Protected guard={onboardingCompleted} redirectTo={SCREEN.onboarding}>
          <Stack.Screen name={SCREEN.tabs} />
          <Stack.Screen name={SCREEN.garment} />
          <Stack.Screen name={SCREEN.outfit} />
          <Stack.Screen name={SCREEN.insights} />
          <Stack.Screen name={SCREEN.settings} />
          <Stack.Screen name={SCREEN.garmentNew} options={MODAL_OPTIONS} />
          <Stack.Screen name={SCREEN.outfitGenerate} options={MODAL_OPTIONS} />
          <Stack.Screen name={SCREEN.outfitBuilder} options={MODAL_OPTIONS} />
          <Stack.Screen name={SCREEN.check} options={MODAL_OPTIONS} />
          <Stack.Screen name={SCREEN.battle} options={MODAL_OPTIONS} />
          <Stack.Screen name={SCREEN.colorAnalysis} options={MODAL_OPTIONS} />
          <Stack.Screen name={SCREEN.shop} options={MODAL_OPTIONS} />
          <Stack.Screen name={SCREEN.paywall} options={MODAL_OPTIONS} />
        </Stack.Protected>
        {/* And once it is done, onboarding is closed: going there leads back to the tabs. */}
        <Stack.Protected guard={!onboardingCompleted} redirectTo={SCREEN.tabs}>
          <Stack.Screen name={SCREEN.onboarding} options={{ gestureEnabled: false, animation: 'fade' }} />
        </Stack.Protected>
        {/* Developer screens: not part of the product, so only a build made for testing has them. */}
        <Stack.Protected guard={DEV_ROUTES_ENABLED} redirectTo={SCREEN.tabs}>
          <Stack.Screen name={SCREEN.devGallery} />
          <Stack.Screen name={SCREEN.devFeatures} />
        </Stack.Protected>
      </Stack>
    </NavigationThemeProvider>
  );
}

export default function RootLayout() {
  const styles = useStyles();
  const hydrated = useHydrated();
  // Still the default (`system`) until the stores have loaded, which is what the splash shows.
  const themeMode = useProfileStore((state) => state.settings.themeMode);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <ThemeProvider mode={themeMode}>
          <ThemedChrome />
          {/* Hosts toasts and confirm dialogs for every screen: `useToast` and `useConfirm` need it. */}
          <UIProvider>{hydrated ? <RootNavigator /> : <LaunchBackdrop />}</UIProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** What is behind the splash screen (and briefly visible on web) while the stores load. */
function LaunchBackdrop() {
  const styles = useStyles();
  return <View style={styles.launch} />;
}
