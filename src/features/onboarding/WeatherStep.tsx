import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ChoiceCard, MIN_PLACE_QUERY, usePlaceSearch, WeatherSummary } from '@/features/common';
import type { Place } from '@/services';
import type { Settings } from '@/shared/domain';
import { useProfileStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Button, Card, Divider, Icon, ListRow, SearchField, SegmentedControl, Spinner, Text } from '@/ui';
import type { SegmentOption } from '@/ui';

import { StepIntro } from './StepIntro';

type Mode = Settings['location']['mode'];
type Units = Settings['units'];

const UNIT_OPTIONS: readonly SegmentOption<Units>[] = [
  { value: 'metric', label: 'Celsius', testID: 'onboarding-units-metric' },
  { value: 'imperial', label: 'Fahrenheit', testID: 'onboarding-units-imperial' },
];

/** Most places listed for a query. The service ranks them; the first few are what people mean. */
const MAX_RESULTS = 5;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.xl },
    options: { gap: theme.spacing.md },
    search: { gap: theme.spacing.md },
    chosen: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
    chosenText: { flex: 1, minWidth: 0 },
    status: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: 24 },
    failed: { gap: theme.spacing.sm, alignItems: 'flex-start' },
    section: { gap: theme.spacing.md },
  }),
);

/**
 * Step 4: the weather. Use the device's location, pick a place by name, or go without. Each
 * choice is stored as it is made, and a live forecast confirms that it worked.
 */
export function WeatherStep() {
  const styles = useStyles();
  const location = useProfileStore((state) => state.settings.location);
  const units = useProfileStore((state) => state.settings.units);
  const search = usePlaceSearch();
  /** What the user picked here. "Choose a place" can be picked before a place is. */
  const [choice, setChoice] = useState<Mode>(location.mode);
  const [changing, setChanging] = useState(false);

  const hasSavedPlace = location.latitude !== null && location.longitude !== null && location.name !== null;
  const placeChosen = location.mode === 'manual' && hasSavedPlace;
  const searching = choice === 'manual' && (!placeChosen || changing);

  const update = (patch: Partial<Settings['location']>): void =>
    useProfileStore.getState().updateSettings({ location: patch });

  const choose = (next: Mode): void => {
    setChoice(next);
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

  return (
    <View style={styles.root} testID="onboarding-step-weather">
      <StepIntro
        title="Dress for the weather"
        body="With a forecast, outfits come with the right layers. Only approximate coordinates are sent, and only to the weather service."
        testID="onboarding-step-title"
      />
      <View accessibilityRole="radiogroup" accessibilityLabel="Weather" style={styles.options}>
        <ChoiceCard
          icon="navigate-outline"
          title="Use my location"
          description="Asks for permission, then follows you when you travel"
          selected={choice === 'device'}
          onPress={() => choose('device')}
          testID="onboarding-weather-device"
        />
        <ChoiceCard
          icon="search-outline"
          title="Choose a place"
          description="Search for your town or city"
          selected={choice === 'manual'}
          onPress={() => choose('manual')}
          testID="onboarding-weather-manual"
        >
          {choice !== 'manual' ? null : searching ? (
            <View style={styles.search}>
              <SearchField
                value={search.query}
                onChangeText={search.setQuery}
                placeholder="Town or city"
                accessibilityLabel="Search for a town or city"
                autoFocus
                testID="onboarding-place-search"
              />
              {search.status === 'idle' ? (
                <Text variant="caption" tone="muted" testID="onboarding-place-hint">
                  {placeChosen
                    ? `Type at least ${MIN_PLACE_QUERY} letters to look for another place.`
                    : `Type at least ${MIN_PLACE_QUERY} letters. Weather stays off until a place is picked.`}
                </Text>
              ) : null}
              {search.status === 'searching' ? (
                <View style={styles.status} testID="onboarding-place-searching">
                  <Spinner label="Searching for places" />
                  <Text variant="caption" tone="muted">
                    Searching
                  </Text>
                </View>
              ) : null}
              {search.status === 'failed' ? (
                <View style={styles.failed} testID="onboarding-place-error">
                  <Text variant="caption" tone="danger" accessibilityRole="alert">
                    {search.error}
                  </Text>
                  <Button
                    label="Try again"
                    variant="secondary"
                    size="sm"
                    onPress={search.retry}
                    testID="onboarding-place-retry"
                  />
                </View>
              ) : null}
              {search.status === 'done' && results.length === 0 ? (
                <Text variant="caption" tone="muted" testID="onboarding-place-empty">
                  {`Nothing found for "${search.query.trim()}". Check the spelling, or try a bigger town nearby.`}
                </Text>
              ) : null}
              {search.status === 'done' && results.length > 0 ? (
                <Card variant="recessed" padding="none" testID="onboarding-place-results">
                  {results.map((place, index) => (
                    <View key={place.id}>
                      {index > 0 ? <Divider inset="lg" /> : null}
                      <ListRow
                        title={place.name}
                        subtitle={[place.region, place.country].filter(Boolean).join(', ') || undefined}
                        chevron={false}
                        onPress={() => pick(place)}
                        accessibilityLabel={`Use ${place.label}`}
                        testID={`onboarding-place-result-${index}`}
                      />
                    </View>
                  ))}
                </Card>
              ) : null}
              {placeChosen ? (
                <Button
                  label={`Keep ${location.name ?? 'the current place'}`}
                  variant="ghost"
                  size="sm"
                  onPress={() => {
                    setChanging(false);
                    search.clear();
                  }}
                  testID="onboarding-place-keep"
                />
              ) : null}
            </View>
          ) : (
            <View style={styles.chosen} testID="onboarding-place-chosen">
              <Icon name="location-outline" size={18} tone="accent" />
              <Text variant="bodyStrong" numberOfLines={2} style={styles.chosenText}>
                {location.name}
              </Text>
              <Button
                label="Change"
                variant="secondary"
                size="sm"
                onPress={() => setChanging(true)}
                accessibilityLabel="Change the place"
                testID="onboarding-place-change"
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
          testID="onboarding-weather-off"
        />
      </View>
      {location.mode === 'off' ? null : (
        <View style={styles.section}>
          <WeatherSummary testID="onboarding-weather-preview" />
          <SegmentedControl
            options={UNIT_OPTIONS}
            value={units}
            onChange={(next) => useProfileStore.getState().updateSettings({ units: next })}
            accessibilityLabel="Temperature unit"
            testID="onboarding-units"
          />
        </View>
      )}
    </View>
  );
}
