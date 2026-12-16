import { useEffect, useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';

import { ChoiceCard, MIN_PLACE_QUERY, usePlaceSearch, WeatherSummary } from '@/features/common';
import { readLocationPermission } from '@/services';
import type { LocationPermission, Place } from '@/services';
import type { Settings } from '@/shared/domain';
import { useProfileStore, useSessionStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Banner, Button, Card, Divider, Icon, ListRow, SearchField, Section, Spinner, Text } from '@/ui';

type Mode = Settings['location']['mode'];

/** Most places listed for a query. The service ranks them; the first few are what people mean. */
const MAX_RESULTS = 5;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    options: { gap: theme.spacing.md },
    search: { gap: theme.spacing.md },
    chosen: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
    chosenText: { flex: 1, minWidth: 0 },
    status: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: 24 },
    failed: { gap: theme.spacing.sm, alignItems: 'flex-start' },
    start: { alignSelf: 'flex-start' },
  }),
);

/** What to say, and what to offer, when the device's location could not be used. */
function deviceProblem(
  permission: LocationPermission,
  error: string | null,
): { title: string; message: string; action: 'ask' | 'system' | 'retry' } {
  if (permission === 'blocked') {
    return Platform.OS === 'web'
      ? {
          title: 'Location is blocked for this site',
          message:
            'Allow location in your browser’s site settings, then try again. Or choose a place by name instead.',
          action: 'retry',
        }
      : {
          title: 'Location access is off',
          message: 'Turn it on for Stock in the system settings. Or choose a place by name instead.',
          action: 'system',
        };
  }
  if (permission === 'denied' || permission === 'undetermined') {
    return {
      title: 'Location has not been allowed',
      message:
        'The weather needs an approximate position. Allow it when asked, or choose a place by name instead.',
      action: 'ask',
    };
  }
  return {
    title: 'Your location could not be read',
    message: error ?? 'Try again, or choose a place by name instead.',
    action: 'retry',
  };
}

/**
 * Weather: where the forecast is for. The device's own location, a place found by name, or no
 * weather at all. Each choice is stored as it is made and the live forecast underneath confirms
 * that it worked. When the device's location was refused the section says which kind of refusal
 * it was and offers what fixes it: ask again, the system settings, or a place by name.
 */
export function WeatherSection() {
  const styles = useStyles();
  const location = useProfileStore((state) => state.settings.location);
  const weatherStatus = useSessionStore((state) => state.weatherStatus);
  const weatherError = useSessionStore((state) => state.weatherError);
  const search = usePlaceSearch();
  /**
   * "Choose a place" can be picked before a place is: the stored mode is still `off` then, and
   * this remembers what the user is in the middle of. Everything else reads the stored mode, so
   * the cards follow the setting when it changes elsewhere (a restored backup, for one).
   */
  const [wantsPlace, setWantsPlace] = useState(false);
  const [changing, setChanging] = useState(false);
  const [permission, setPermission] = useState<LocationPermission>('unknown');

  const hasSavedPlace = location.latitude !== null && location.longitude !== null && location.name !== null;
  const placeChosen = location.mode === 'manual' && hasSavedPlace;
  const choice: Mode = wantsPlace && location.mode === 'off' ? 'manual' : location.mode;
  const searching = choice === 'manual' && (!placeChosen || changing);
  const deviceFailed = location.mode === 'device' && weatherStatus === 'error';

  // After a failed read of the device's position, find out whether permission was the reason.
  useEffect(() => {
    if (!deviceFailed) return undefined;
    let active = true;
    void readLocationPermission().then((next) => {
      if (active) setPermission(next);
    });
    return () => {
      active = false;
    };
  }, [deviceFailed, weatherError]);

  const update = (patch: Partial<Settings['location']>): void =>
    useProfileStore.getState().updateSettings({ location: patch });
  const refresh = (): void => {
    void useSessionStore.getState().refreshWeather({ force: true });
  };

  const choose = (next: Mode): void => {
    setWantsPlace(next === 'manual');
    setChanging(false);
    if (next === 'device') update({ mode: 'device', name: null, latitude: null, longitude: null });
    else if (next === 'off') update({ mode: 'off' });
    // A place picked earlier is still saved: choosing "a place" again brings it back. Without
    // one, the weather is off until a place is picked, whatever was chosen before.
    else update({ mode: hasSavedPlace ? 'manual' : 'off' });
  };

  const pick = (place: Place): void => {
    update({ mode: 'manual', name: place.label, latitude: place.latitude, longitude: place.longitude });
    setChanging(false);
    search.clear();
  };

  const results = search.places.slice(0, MAX_RESULTS);
  const problem = deviceFailed ? deviceProblem(permission, weatherError) : null;

  return (
    <Section
      title="Weather"
      description="Outfits are picked for the forecast. Only an approximate position is sent, and only to the weather service."
      testID="settings-weather"
    >
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Where the weather is for"
        style={styles.options}
      >
        <ChoiceCard
          icon="navigate-outline"
          title="Use my location"
          description="Follows you when you travel"
          selected={choice === 'device'}
          onPress={() => choose('device')}
          testID="settings-weather-device"
        />
        <ChoiceCard
          icon="search-outline"
          title="Choose a place"
          description="Search for your town or city"
          selected={choice === 'manual'}
          onPress={() => choose('manual')}
          testID="settings-weather-manual"
        >
          {choice !== 'manual' ? null : searching ? (
            <View style={styles.search}>
              <SearchField
                value={search.query}
                onChangeText={search.setQuery}
                placeholder="Town or city"
                accessibilityLabel="Search for a town or city"
                testID="settings-place-search"
              />
              {search.status === 'idle' ? (
                <Text variant="caption" tone="muted" testID="settings-place-hint">
                  {placeChosen
                    ? `Type at least ${MIN_PLACE_QUERY} letters to look for another place.`
                    : `Type at least ${MIN_PLACE_QUERY} letters. Weather stays off until a place is picked.`}
                </Text>
              ) : null}
              {search.status === 'searching' ? (
                <View style={styles.status} testID="settings-place-searching">
                  <Spinner label="Searching for places" />
                  <Text variant="caption" tone="muted">
                    Searching
                  </Text>
                </View>
              ) : null}
              {search.status === 'failed' ? (
                <View style={styles.failed} testID="settings-place-error">
                  <Text variant="caption" tone="danger" accessibilityRole="alert">
                    {search.error}
                  </Text>
                  <Button
                    label="Try again"
                    variant="secondary"
                    size="sm"
                    onPress={search.retry}
                    testID="settings-place-retry"
                  />
                </View>
              ) : null}
              {search.status === 'done' && results.length === 0 ? (
                <Text variant="caption" tone="muted" testID="settings-place-empty">
                  {`Nothing found for "${search.query.trim()}". Check the spelling, or try a bigger town nearby.`}
                </Text>
              ) : null}
              {search.status === 'done' && results.length > 0 ? (
                <Card variant="recessed" padding="none" testID="settings-place-results">
                  {results.map((place, index) => (
                    <View key={place.id}>
                      {index > 0 ? <Divider inset="lg" /> : null}
                      <ListRow
                        title={place.name}
                        subtitle={[place.region, place.country].filter(Boolean).join(', ') || undefined}
                        chevron={false}
                        onPress={() => pick(place)}
                        accessibilityLabel={`Use ${place.label}`}
                        testID={`settings-place-result-${index}`}
                      />
                    </View>
                  ))}
                </Card>
              ) : null}
              {placeChosen ? (
                <View style={styles.start}>
                  <Button
                    label={`Keep ${location.name ?? 'the current place'}`}
                    variant="ghost"
                    size="sm"
                    onPress={() => {
                      setChanging(false);
                      search.clear();
                    }}
                    testID="settings-place-keep"
                  />
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.chosen} testID="settings-place-chosen">
              <Icon name="location-outline" size={18} tone="accent" />
              <Text
                variant="bodyStrong"
                numberOfLines={2}
                style={styles.chosenText}
                testID="settings-place-name"
              >
                {location.name}
              </Text>
              <Button
                label="Change"
                variant="secondary"
                size="sm"
                onPress={() => setChanging(true)}
                accessibilityLabel="Change the place"
                testID="settings-place-change"
              />
            </View>
          )}
        </ChoiceCard>
        <ChoiceCard
          icon="cloud-offline-outline"
          title="No weather"
          description="Outfits are picked for a mild, dry day"
          selected={choice === 'off'}
          onPress={() => choose('off')}
          testID="settings-weather-off"
        />
      </View>

      {problem ? (
        <>
          <Banner
            tone="warning"
            title={problem.title}
            message={problem.message}
            action={
              problem.action === 'system'
                ? {
                    label: 'Open system settings',
                    onPress: () => void Linking.openSettings().catch(() => undefined),
                    testID: 'settings-weather-system',
                  }
                : {
                    label: problem.action === 'ask' ? 'Ask again' : 'Try again',
                    onPress: refresh,
                    testID: 'settings-weather-retry',
                  }
            }
            testID="settings-weather-problem"
          />
          <View style={styles.start}>
            <Button
              label="Choose a place instead"
              variant="secondary"
              size="sm"
              icon="search-outline"
              onPress={() => choose('manual')}
              testID="settings-weather-use-place"
            />
          </View>
        </>
      ) : location.mode === 'off' ? (
        <Text variant="caption" tone="muted" testID="settings-weather-status-off">
          {choice === 'manual'
            ? 'Weather is off until you pick a place.'
            : 'Weather is off. Nothing is fetched, and outfits assume a mild, dry day.'}
        </Text>
      ) : (
        <WeatherSummary actions testID="settings-weather-now" />
      )}
    </Section>
  );
}
