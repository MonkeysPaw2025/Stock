import { useEffect, useRef } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import type { LayoutChangeEvent, ScrollViewInstance } from 'react-native';

import { BILLING_MODE } from '@/config';
import { BILLING_NOTE, useGoBack } from '@/features/common';
import type { SettingsSection } from '@/features/common';
import type { Settings } from '@/shared/domain';
import { useProfileStore } from '@/state';
import { createThemedStyles } from '@/theme';
import type { ThemeMode } from '@/theme';
import {
  Card,
  Divider,
  ListRow,
  Screen,
  ScreenHeader,
  Section,
  SegmentedControl,
  Text,
  ToggleRow,
} from '@/ui';
import type { SegmentOption } from '@/ui';

import { APP_VERSION } from './appInfo';
import { DataSection } from './DataSection';
import { ReminderSection } from './ReminderSection';
import { ServerSection } from './ServerSection';
import { WeatherSection } from './WeatherSection';

/** Props for {@link SettingsScreen}. */
export interface SettingsScreenProps {
  /** The section to bring to the top when the screen opens. `null` starts at the top. */
  initialSection: SettingsSection | null;
}

const THEME_OPTIONS: readonly SegmentOption<ThemeMode>[] = [
  { value: 'system', label: 'System', testID: 'settings-theme-system' },
  { value: 'light', label: 'Light', testID: 'settings-theme-light' },
  { value: 'dark', label: 'Dark', testID: 'settings-theme-dark' },
];

const UNIT_OPTIONS: readonly SegmentOption<Settings['units']>[] = [
  { value: 'metric', label: 'Celsius', testID: 'settings-units-metric' },
  { value: 'imperial', label: 'Fahrenheit', testID: 'settings-units-imperial' },
];

const ROW_INSET = 50;
const OPEN_METEO_URL = 'https://open-meteo.com/';
/** How long after opening the screen a late layout change may still correct the scroll position. */
const SETTLE_MS = 1500;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { gap: theme.spacing.xxxl, paddingTop: theme.spacing.xs },
    field: { gap: theme.spacing.sm, padding: theme.spacing.lg },
    row: { paddingHorizontal: theme.spacing.lg },
  }),
);

/**
 * Settings: how the app looks, where the weather comes from, the daily reminder, the AI server
 * and what may be sent to it, your data, and what this build is.
 *
 * A link can name a section (`weather`, `reminder`, `ai`, `data`): the screen opens with that
 * section at the top. Sections above it can still change height while they load, so the
 * position is corrected for a moment after opening and then left alone.
 */
export function SettingsScreen({ initialSection }: SettingsScreenProps) {
  const styles = useStyles();
  const goBack = useGoBack('settings');
  const themeMode = useProfileStore((state) => state.settings.themeMode);
  const units = useProfileStore((state) => state.settings.units);
  const haptics = useProfileStore((state) => state.settings.haptics);

  const scrollRef = useRef<ScrollViewInstance>(null);
  const target = useRef<SettingsSection | null>(initialSection);
  const offsets = useRef<Partial<Record<SettingsSection, number>>>({});

  useEffect(() => {
    if (initialSection === null) return undefined;
    const timer = setTimeout(() => {
      target.current = null;
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [initialSection]);

  /** Records where a section starts and keeps the wanted one at the top while the layout settles. */
  const onSectionLayout = (section: SettingsSection, event: LayoutChangeEvent): void => {
    offsets.current[section] = event.nativeEvent.layout.y;
    const wanted = target.current;
    if (wanted === null) return;
    const y = offsets.current[wanted];
    if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 4), animated: false });
  };

  const update = useProfileStore.getState().updateSettings;

  return (
    <Screen
      scroll
      scrollRef={scrollRef}
      contentStyle={styles.content}
      header={<ScreenHeader title="Settings" size="compact" onBack={goBack} testID="settings-header" />}
      testID="settings-screen"
    >
      <Section title="Look and feel" testID="settings-appearance">
        <Card padding="none">
          <View style={styles.field}>
            <Text variant="bodyStrong">Theme</Text>
            <SegmentedControl
              options={THEME_OPTIONS}
              value={themeMode}
              onChange={(next) => update({ themeMode: next })}
              accessibilityLabel="Theme"
              testID="settings-theme"
            />
            <Text variant="caption" tone="muted" testID="settings-theme-note">
              {themeMode === 'system' ? 'Follows this device, and changes with it.' : `Always ${themeMode}.`}
            </Text>
          </View>
          <Divider inset="lg" />
          <View style={styles.field}>
            <Text variant="bodyStrong">Temperature</Text>
            <SegmentedControl
              options={UNIT_OPTIONS}
              value={units}
              onChange={(next) => update({ units: next })}
              accessibilityLabel="Temperature unit"
              testID="settings-units"
            />
          </View>
          <Divider inset="lg" />
          <View style={styles.row}>
            <ToggleRow
              label="Haptics"
              description={
                Platform.OS === 'web'
                  ? 'Not available in a browser.'
                  : 'A small tap when you save, wear or plan an outfit.'
              }
              icon="phone-portrait-outline"
              value={Platform.OS !== 'web' && haptics}
              disabled={Platform.OS === 'web'}
              onValueChange={(next) => update({ haptics: next })}
              testID="settings-haptics"
            />
          </View>
        </Card>
      </Section>

      <View onLayout={(event) => onSectionLayout('weather', event)}>
        <WeatherSection />
      </View>

      <View onLayout={(event) => onSectionLayout('reminder', event)}>
        <ReminderSection />
      </View>

      <View onLayout={(event) => onSectionLayout('ai', event)}>
        <ServerSection />
      </View>

      <View onLayout={(event) => onSectionLayout('data', event)}>
        <DataSection />
      </View>

      <Section title="About" testID="settings-about">
        <Card padding="none">
          <ListRow
            title="Version"
            icon="information-circle-outline"
            value={APP_VERSION}
            testID="settings-version"
          />
          <Divider inset={ROW_INSET} />
          <ListRow
            title="Weather data by Open-Meteo"
            subtitle="Forecasts and place search, from open-meteo.com."
            icon="partly-sunny-outline"
            onPress={() => void Linking.openURL(OPEN_METEO_URL).catch(() => undefined)}
            accessibilityLabel="Weather data by Open-Meteo. Opens open-meteo.com"
            testID="settings-open-meteo"
          />
          <Divider inset={ROW_INSET} />
          <ListRow
            title={BILLING_MODE === 'mock' ? 'Purchases are simulated' : 'Purchases are off'}
            subtitle={BILLING_NOTE[BILLING_MODE]}
            icon="card-outline"
            testID="settings-billing"
          />
        </Card>
      </Section>
    </Screen>
  );
}
