/**
 * Developer screen for the shared feature layer: every connected component and hook of
 * `@/features/common`, driven by the real stores, with switches for the states that are awkward
 * to reach by hand (Pro, consent, weather on and off, a full free tier). Not part of the product:
 * the route that shows it is only served when `DEV_ROUTES_ENABLED` is true.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FREE_ITEM_LIMIT } from '@/config';
import { formatDayLong, SLOT_LABELS } from '@/engine';
import type { Slot } from '@/engine';
import { routes } from '@/routes';
import { ImageError, releaseTemporaryImage } from '@/services';
import type { PickedImage } from '@/services';
import type { DayKey, Weather } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';
import { useProfileStore, useSessionStore, useWardrobeStore } from '@/state';
import { ThemeProvider } from '@/theme';
import type { ThemeMode } from '@/theme';
import {
  Badge,
  Banner,
  Button,
  Card,
  Divider,
  EmptyState,
  ListRow,
  Row,
  Screen,
  ScreenHeader,
  Section,
  SegmentedControl,
  Spinner,
  Stack,
  Text,
  ToggleRow,
  UIProvider,
  useToast,
} from '@/ui';

import { AiConsentSheet } from '../AiConsentSheet';
import { AiNotice } from '../AiNotice';
import { ConnectedOutfitCard } from '../ConnectedOutfitCard';
import { DayPicker } from '../DayPicker';
import { BILLING_NOTE } from '../entitlements';
import {
  formatCostPerWear,
  formatOutfitCount,
  formatPieceCount,
  formatPrice,
  garmentFactsLabel,
  garmentSubtitle,
  itemLimitLabel,
  occasionLabel,
  seasonsLabel,
  wearSummary,
} from '../format';
import { GarmentForm, useGarmentForm } from '../GarmentForm';
import { emptyGarmentForm } from '../garmentForm';
import { GarmentPickerSheet } from '../GarmentPickerSheet';
import { useGoBack, useRouteParams } from '../navigation';
import { OccasionPicker } from '../OccasionPicker';
import { OutfitActionBar } from '../OutfitActionBar';
import { describeImageError } from '../photoProblems';
import type { PhotoProblem } from '../photoProblems';
import { PhotoProblemNotice, PhotoSourceSheet } from '../PhotoSourceSheet';
import { parseRouteParams } from '../routeParams';
import { ScoreBreakdown } from '../ScoreBreakdown';
import { SuggestionCard } from '../SuggestionCard';
import { SHOW_DIFFERENT_MESSAGES } from '../suggestions';
import { useAiGate } from '../useAi';
import type { AiGate } from '../useAi';
import { useDefaultOccasion, useOutfitContext, useToday } from '../useDayContext';
import { useEntitlements } from '../useEntitlements';
import { SERVER_ASK_BLOCK_MESSAGES, useOutfitSuggestions } from '../useOutfitSuggestions';
import { usePhotoPicker } from '../usePhotoPicker';
import { WeatherSummary } from '../WeatherSummary';

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  cardRow: { paddingHorizontal: 16 },
});

// ---------------------------------------------------------------------------------------------
// Switches
// ---------------------------------------------------------------------------------------------

/** A place with fixed coordinates, so the weather can be turned on without a permission prompt. */
const SAMPLE_PLACE = { mode: 'manual', name: 'Lisbon', latitude: 38.72, longitude: -9.14 } as const;

function sampleWeather(today: DayKey): { weather: Weather; forecast: Record<DayKey, Weather> } {
  const weather: Weather = {
    temperatureC: 9,
    feelsLikeC: 6,
    highC: 11,
    lowC: 4,
    precipitationProbability: 70,
    precipitationMm: 4,
    windKph: 22,
    condition: 'rain',
    isDay: true,
    locationName: 'Lisbon',
    fetchedAt: new Date().toISOString(),
  };
  return { weather, forecast: { [today]: { ...weather, temperatureC: 8, feelsLikeC: 5 } } };
}

function ControlsSection() {
  const toast = useToast();
  const today = useToday();
  const entitlements = useEntitlements();
  const garmentCount = useWardrobeStore((state) => state.garments.length);
  const sampleCount = useWardrobeStore(
    (state) => state.garments.filter((garment) => garment.source === 'demo').length,
  );
  const consent = useProfileStore((state) => state.settings.aiConsent);
  const units = useProfileStore((state) => state.settings.units);
  const locationMode = useProfileStore((state) => state.settings.location.mode);
  const apiStatus = useSessionStore((state) => state.apiStatus);
  const weatherStatus = useSessionStore((state) => state.weatherStatus);

  const addOwnPiece = (): void => {
    if (!entitlements.requireRoomFor(1)) return;
    const number =
      useWardrobeStore.getState().garments.filter((garment) => garment.source !== 'demo').length + 1;
    useWardrobeStore.getState().addGarment({
      name: `Own tee ${number}`,
      category: 'top',
      subcategory: 'tshirt',
      colors: [{ hex: '#2F5DA8', name: 'Blue' }],
      pattern: 'solid',
      material: 'cotton',
      formality: 2,
      warmth: 1,
      seasons: ['spring', 'summer', 'autumn', 'winter'],
      waterproof: false,
      fit: 'regular',
      source: 'manual',
    });
  };

  return (
    <Section title="Switches" description="State the sections below react to." testID="dev-controls">
      <Card padding="none">
        <View style={styles.cardRow}>
          <ToggleRow
            label="Pro"
            description={BILLING_NOTE[entitlements.billing]}
            value={entitlements.isPro}
            onValueChange={(value) => useProfileStore.getState().setPro(value)}
            testID="dev-toggle-pro"
          />
        </View>
        <Divider inset="lg" />
        <View style={styles.cardRow}>
          <ToggleRow
            label="AI consent"
            description="settings.aiConsent"
            value={consent}
            onValueChange={(value) => useProfileStore.getState().updateSettings({ aiConsent: value })}
            testID="dev-toggle-consent"
          />
        </View>
        <Divider inset="lg" />
        <View style={styles.cardRow}>
          <ToggleRow
            label="Imperial units"
            value={units === 'imperial'}
            onValueChange={(value) =>
              useProfileStore.getState().updateSettings({ units: value ? 'imperial' : 'metric' })
            }
            testID="dev-toggle-units"
          />
        </View>
      </Card>
      <Card>
        <Stack gap="md">
          <Row justify="between" wrap>
            <Text variant="bodyStrong">Wardrobe</Text>
            <Text variant="caption" tone="muted" testID="dev-wardrobe-count">
              {`${formatPieceCount(garmentCount)}, ${sampleCount} sample`}
            </Text>
          </Row>
          <Text variant="caption" tone="muted" testID="dev-item-limit">
            {itemLimitLabel(entitlements.items) ?? 'No limit on pieces'}
            {entitlements.piecesLeft === null ? '' : ` · ${entitlements.piecesLeft} left`}
          </Text>
          <Row gap="sm" wrap>
            <Button
              label="Load samples"
              size="sm"
              variant="secondary"
              onPress={() =>
                toast.show(`${useWardrobeStore.getState().loadDemoWardrobe()} sample pieces added`)
              }
              testID="dev-load-samples"
            />
            <Button
              label="Remove samples"
              size="sm"
              variant="secondary"
              onPress={() =>
                toast.show(
                  `${useWardrobeStore.getState().removeDemoWardrobe().removed} sample pieces removed`,
                )
              }
              testID="dev-remove-samples"
            />
            <Button
              label="Add own piece"
              size="sm"
              variant="secondary"
              icon="add"
              onPress={addOwnPiece}
              testID="dev-add-own"
            />
            <Button
              label="Only a dress"
              size="sm"
              variant="ghost"
              onPress={() => {
                const wardrobe = useWardrobeStore.getState();
                wardrobe.clearAll();
                wardrobe.addGarment({
                  name: 'Black dress',
                  category: 'onepiece',
                  subcategory: 'dress',
                  colors: [{ hex: '#111111', name: 'Black' }],
                  pattern: 'solid',
                  material: 'cotton',
                  formality: 3,
                  warmth: 2,
                  seasons: ['spring', 'summer', 'autumn', 'winter'],
                  waterproof: false,
                  fit: 'regular',
                  source: 'demo',
                });
              }}
              testID="dev-only-dress"
            />
            <Button
              label="Clear wardrobe"
              size="sm"
              variant="ghost"
              onPress={() => {
                useWardrobeStore.getState().clearAll();
              }}
              testID="dev-clear-wardrobe"
            />
          </Row>
        </Stack>
      </Card>
      <Card>
        <Stack gap="md">
          <Row justify="between" wrap>
            <Text variant="bodyStrong">Weather</Text>
            <Text variant="caption" tone="muted" testID="dev-weather-status">
              {`${locationMode} · ${weatherStatus}`}
            </Text>
          </Row>
          <Row gap="sm" wrap>
            <Button
              label="Use Lisbon"
              size="sm"
              variant="secondary"
              onPress={() => useProfileStore.getState().updateSettings({ location: SAMPLE_PLACE })}
              testID="dev-weather-on"
            />
            <Button
              label="Turn off"
              size="sm"
              variant="secondary"
              onPress={() =>
                useProfileStore
                  .getState()
                  .updateSettings({ location: { mode: 'off', name: null, latitude: null, longitude: null } })
              }
              testID="dev-weather-off"
            />
            <Button
              label="Show sample"
              size="sm"
              variant="ghost"
              onPress={() =>
                useSessionStore.setState({
                  ...sampleWeather(today),
                  weatherStatus: 'ready',
                  weatherError: null,
                })
              }
              testID="dev-weather-sample"
            />
            <Button
              label="Show loading"
              size="sm"
              variant="ghost"
              onPress={() =>
                useSessionStore.setState({
                  weather: null,
                  forecast: {},
                  weatherStatus: 'loading',
                  weatherError: null,
                })
              }
              testID="dev-weather-loading"
            />
            <Button
              label="Show error"
              size="sm"
              variant="ghost"
              onPress={() =>
                useSessionStore.setState({
                  weather: null,
                  forecast: {},
                  weatherStatus: 'error',
                  weatherError: 'Could not reach the weather service. Check your connection.',
                })
              }
              testID="dev-weather-error"
            />
          </Row>
        </Stack>
      </Card>
      <Card>
        <Row justify="between" wrap>
          <Text variant="bodyStrong">AI server</Text>
          <Row gap="sm">
            <Text variant="caption" tone="muted" testID="dev-api-status">
              {apiStatus}
            </Text>
            <Button
              label="Check"
              size="sm"
              variant="secondary"
              onPress={() => void useSessionStore.getState().checkApi()}
              testID="dev-check-api"
            />
          </Row>
        </Row>
      </Card>
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Day, weather, context
// ---------------------------------------------------------------------------------------------

function ContextSection({
  date,
  onDateChange,
  occasion,
  onOccasionChange,
}: {
  date: DayKey;
  onDateChange: (date: DayKey) => void;
  occasion: Occasion | null;
  onOccasionChange: (occasion: Occasion) => void;
}) {
  const today = useToday();
  const fallback = useDefaultOccasion(date);
  const context = useOutfitContext(date, occasion);
  return (
    <Section
      title="Day and weather"
      description="The day rolls over at midnight and on return to the app."
      testID="dev-context"
    >
      <WeatherSummary date={date} testID="dev-weather" />
      <Card>
        <Stack gap="lg">
          <Row justify="between" wrap>
            <Text variant="label" testID="dev-today">{`Today is ${formatDayLong(today)}`}</Text>
            <WeatherSummary date={date} variant="inline" testID="dev-weather-inline" />
          </Row>
          <DayPicker value={date} onChange={onDateChange} days={10} bleed="lg" testID="dev-day-picker" />
          <OccasionPicker
            value={occasion ?? fallback}
            onChange={onOccasionChange}
            bleed="lg"
            showHint
            testID="dev-occasion"
          />
          <Text variant="caption" tone="muted" testID="dev-context-summary">
            {`Context: ${context.date}, ${occasionLabel(context.occasion).toLowerCase()}, ${
              context.weather
                ? `${Math.round(context.weather.feelsLikeC)}° felt`
                : 'no weather (mild and dry assumed)'
            }. Default for this day: ${occasionLabel(fallback).toLowerCase()}.`}
          </Text>
        </Stack>
      </Card>
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------------------------

function AiSection({ gate }: { gate: AiGate }) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const consent = useProfileStore((state) => state.settings.aiConsent);
  return (
    <Section
      title="AI availability"
      description="One state for the whole app, with the action that fixes it."
      testID="dev-ai"
    >
      <Row gap="sm" wrap>
        <Badge
          label={gate.ready ? 'Ready' : `Not available: ${gate.reason ?? ''}`}
          tone={gate.ready ? 'success' : 'neutral'}
          testID="dev-ai-status"
        />
        <Badge
          label={consent ? 'Consent given' : 'No consent'}
          tone={consent ? 'accent' : 'neutral'}
          testID="dev-ai-consent"
        />
      </Row>
      {gate.ready ? (
        <Banner
          tone="success"
          message="The AI server can be used. The notice below renders nothing in this state."
        />
      ) : null}
      <AiNotice gate={gate} fallback="Outfits below are picked on this device." testID="dev-ai-notice" />
      <AiNotice gate={gate} variant="inline" hostConsentSheet={false} testID="dev-ai-notice-inline" />
      <Button
        label="Open the consent sheet"
        variant="secondary"
        fullWidth
        onPress={() => setSheetOpen(true)}
        testID="dev-open-consent"
      />
      <AiConsentSheet visible={sheetOpen} onClose={() => setSheetOpen(false)} testID="dev-consent-sheet" />
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------------------------

function SuggestionsSection({
  gate,
  date,
  occasion,
}: {
  gate: AiGate;
  date: DayKey;
  occasion: Occasion | null;
}) {
  const toast = useToast();
  const context = useOutfitContext(date, occasion);
  const [mustIncludeIds, setMustIncludeIds] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const picks = useOutfitSuggestions({ context, mustIncludeIds });
  const { server } = picks;
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const detail = picks.suggestions.find((entry) => entry.key === detailKey) ?? picks.suggestions[0] ?? null;

  return (
    <Section
      title="Outfit suggestions"
      description="Picked on this device first. The AI stylist only when asked."
      testID="dev-suggestions"
    >
      <Row gap="sm" wrap>
        <Button
          label={
            mustIncludeIds.length > 0
              ? `Must include ${formatPieceCount(mustIncludeIds.length)}`
              : 'Style a piece'
          }
          size="sm"
          variant="secondary"
          icon="shirt-outline"
          onPress={() => setPickerOpen(true)}
          testID="dev-must-include"
        />
        <Button
          label="Show different ones"
          size="sm"
          variant="secondary"
          icon="shuffle"
          disabled={picks.suggestions.length === 0}
          onPress={() => {
            const message = SHOW_DIFFERENT_MESSAGES[picks.showDifferent()];
            if (message) toast.show(message);
          }}
          testID="dev-show-different"
        />
        <Badge label={`Round ${picks.round + 1}`} size="sm" testID="dev-round" />
      </Row>

      {server.blocked ? (
        <Banner message={SERVER_ASK_BLOCK_MESSAGES[server.blocked]} testID="dev-server-blocked" />
      ) : server.status === 'running' ? (
        <Card variant="recessed">
          <Row gap="md" justify="between">
            <Row gap="md" style={styles.grow}>
              <Spinner label="Asking the AI stylist" testID="dev-server-running" />
              <Text variant="label">Asking the AI stylist</Text>
            </Row>
            <Button
              label="Stop"
              size="sm"
              variant="ghost"
              onPress={server.cancel}
              testID="dev-server-cancel"
            />
          </Row>
        </Card>
      ) : server.status === 'failed' && server.error ? (
        <Banner
          tone="danger"
          title="The AI stylist could not answer"
          message={`${server.error.message} The outfits below were picked on this device.`}
          action={
            server.error.retryable
              ? { label: 'Try again', onPress: server.retry, testID: 'dev-server-retry' }
              : undefined
          }
          onDismiss={server.dismiss}
          testID="dev-server-failed"
        />
      ) : (
        <Button
          label={server.status === 'done' ? 'Ask the AI stylist again' : 'Ask the AI stylist'}
          variant="inverse"
          icon="sparkles"
          fullWidth
          onPress={() => gate.request(server.ask)}
          testID="dev-ask-server"
        />
      )}
      {server.status === 'done' ? (
        <Row justify="between" wrap>
          <Text variant="caption" tone="muted" testID="dev-server-done">
            {`${formatOutfitCount(picks.suggestions.length)} from the AI stylist${
              server.droppedCount > 0
                ? `, ${server.droppedCount} left out for not matching your wardrobe`
                : ''
            }.`}
          </Text>
          <Button
            label="Back to device picks"
            size="sm"
            variant="ghost"
            onPress={server.dismiss}
            testID="dev-server-dismiss"
          />
        </Row>
      ) : null}

      {picks.suggestions.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon="shirt-outline"
            title="No outfits yet"
            body={
              picks.diagnosis.missing[0]
                ? `${picks.diagnosis.missing[0]}.`
                : 'Nothing fits this day and occasion.'
            }
            action={{
              label: 'Load the sample wardrobe',
              onPress: () => {
                useWardrobeStore.getState().loadDemoWardrobe();
              },
              testID: 'dev-empty-load-samples',
            }}
            compact
            testID="dev-suggestions-empty"
          />
        </Card>
      ) : (
        picks.suggestions.map((suggestion, index) => (
          <SuggestionCard
            key={suggestion.key}
            suggestion={suggestion}
            context={context}
            eyebrow={index === 0 && picks.source === 'engine' && picks.round === 0 ? 'Top pick' : undefined}
            onPress={() => setDetailKey(suggestion.key)}
            testID={`dev-suggestion-${index}`}
          />
        ))
      )}

      {detail ? (
        <Card testID="dev-score">
          <ScoreBreakdown score={detail.score} title={detail.name} />
        </Card>
      ) : null}

      <GarmentPickerSheet
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSubmit={(ids) => {
          setMustIncludeIds(ids);
          setPickerOpen(false);
        }}
        multiple
        max={2}
        selectedIds={mustIncludeIds}
        title="Style these pieces"
        testID="dev-must-picker"
      />
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Saved outfits, pickers
// ---------------------------------------------------------------------------------------------

function SavedSection() {
  const outfits = useWardrobeStore((state) => state.outfits);
  const plans = useWardrobeStore((state) => state.plans);
  const wearLogs = useWardrobeStore((state) => state.wearLogs);
  const today = useToday();
  return (
    <Section
      title="Saved, planned, worn"
      description="What the outfit actions above have written to the store."
      testID="dev-saved"
    >
      <Text variant="caption" tone="muted" testID="dev-saved-summary">
        {`${formatOutfitCount(outfits.length)} saved · ${plans.length} planned · ${wearLogs.length} worn`}
      </Text>
      {outfits.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon="bookmark-outline"
            title="Nothing saved yet"
            body="Save or plan a suggestion above and it shows up here."
            compact
          />
        </Card>
      ) : (
        outfits
          .slice(-3)
          .map((outfit) => (
            <ConnectedOutfitCard
              key={outfit.id}
              name={outfit.name}
              itemIds={outfit.itemIds}
              occasion={outfit.occasion}
              source={outfit.source}
              favorite={outfit.favorite}
              footer={<OutfitActionBar outfit={outfit} hideSave testID={`dev-saved-actions-${outfit.id}`} />}
              testID={`dev-saved-${outfit.id}`}
            />
          ))
      )}
      {plans.length > 0 ? (
        <Card padding="none">
          {plans.slice(0, 4).map((plan, index) => (
            <View key={plan.id}>
              {index > 0 ? <Divider inset="lg" /> : null}
              <ListRow
                title={formatDayLong(plan.date)}
                subtitle={outfits.find((outfit) => outfit.id === plan.outfitId)?.name}
                value={plan.date === today ? 'Today' : occasionLabel(plan.occasion, '')}
                icon="calendar-outline"
              />
            </View>
          ))}
        </Card>
      ) : null}
    </Section>
  );
}

const SLOT_CHOICES: readonly Slot[] = ['top', 'bottom', 'shoes', 'outerwear', 'onepiece'];

function PickerSection() {
  const garments = useWardrobeStore((state) => state.garments);
  const wearLogs = useWardrobeStore((state) => state.wearLogs);
  const today = useToday();
  const [mode, setMode] = useState<'single' | 'multiple' | 'slot' | null>(null);
  const [slot, setSlot] = useState<Slot>('shoes');
  const [chosen, setChosen] = useState<string[]>([]);
  const first = garments.find((garment) => garment.id === chosen[0]) ?? null;

  const toggleLaundry = (): void => {
    const target = garments.find((garment) => !garment.archived);
    if (target) useWardrobeStore.getState().setGarmentLaundry(target.id, !target.inLaundry);
  };
  const toggleArchived = (): void => {
    const target = garments[1];
    if (target) useWardrobeStore.getState().setGarmentArchived(target.id, !target.archived);
  };

  return (
    <Section
      title="Garment picker"
      description="Search, category filter, slot filter, laundry and archived state."
      testID="dev-picker"
    >
      <Row gap="sm" wrap>
        <Button
          label="Pick one"
          size="sm"
          variant="secondary"
          onPress={() => setMode('single')}
          testID="dev-pick-single"
        />
        <Button
          label="Pick several"
          size="sm"
          variant="secondary"
          onPress={() => setMode('multiple')}
          testID="dev-pick-multiple"
        />
        <Button
          label={`Pick ${SLOT_LABELS[slot].toLowerCase()}`}
          size="sm"
          variant="secondary"
          onPress={() => setMode('slot')}
          testID="dev-pick-slot"
        />
        <Button
          label="Next slot"
          size="sm"
          variant="ghost"
          onPress={() =>
            setSlot(SLOT_CHOICES[(SLOT_CHOICES.indexOf(slot) + 1) % SLOT_CHOICES.length] ?? 'shoes')
          }
          testID="dev-next-slot"
        />
      </Row>
      <Row gap="sm" wrap>
        <Button
          label="Toggle laundry on first"
          size="sm"
          variant="ghost"
          onPress={toggleLaundry}
          testID="dev-toggle-laundry"
        />
        <Button
          label="Toggle archive on second"
          size="sm"
          variant="ghost"
          onPress={toggleArchived}
          testID="dev-toggle-archive"
        />
      </Row>
      <Card>
        <Stack gap="xs">
          <Text variant="label" testID="dev-picked">
            {chosen.length === 0 ? 'Nothing picked yet' : `${formatPieceCount(chosen.length)} picked`}
          </Text>
          {first ? (
            <>
              <Text variant="bodyStrong">{first.name}</Text>
              <Text variant="caption" tone="muted">
                {`${garmentSubtitle(first)} · ${garmentFactsLabel(first)} · ${seasonsLabel(first.seasons)}`}
              </Text>
              <Text variant="caption" tone="muted">
                {wearSummary(
                  wearLogs.filter((log) => log.itemIds.includes(first.id)).length,
                  wearLogs.filter((log) => log.itemIds.includes(first.id)).at(-1)?.date ?? null,
                  today,
                )}
              </Text>
            </>
          ) : null}
        </Stack>
      </Card>
      <GarmentPickerSheet
        visible={mode !== null}
        onClose={() => setMode(null)}
        onSubmit={(ids) => {
          setChosen(ids);
          setMode(null);
        }}
        multiple={mode === 'multiple'}
        selectedIds={mode === 'multiple' ? chosen : undefined}
        slots={mode === 'slot' ? [slot] : undefined}
        onAddGarment={() => {
          useWardrobeStore.getState().loadDemoWardrobe();
        }}
        testID="dev-garment-picker"
      />
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Garment form
// ---------------------------------------------------------------------------------------------

function FormSection() {
  const toast = useToast();
  const entitlements = useEntitlements();
  const fit = useProfileStore((state) => state.profile.fitPreference);
  const form = useGarmentForm(() => emptyGarmentForm({ fit }));
  const [outcome, setOutcome] = useState('Not checked yet');

  const add = (): void => {
    const result = form.validate();
    if (!result.ok) {
      setOutcome(`Needs attention: ${Object.keys(result.errors).join(', ')}`);
      return;
    }
    if (!entitlements.requireRoomFor(1)) {
      setOutcome('The free limit is reached. The paywall was opened.');
      return;
    }
    try {
      const garment = useWardrobeStore
        .getState()
        .addGarment({ ...result.attributes, ...result.extras, source: 'manual' });
      setOutcome(`Added “${garment.name}”`);
      toast.show({ message: `${garment.name} added`, tone: 'success' });
      form.setValue(emptyGarmentForm({ fit }));
    } catch (error) {
      setOutcome(error instanceof Error ? error.message : 'Could not be added');
    }
  };

  return (
    <Section
      title="Garment form"
      description="Kind, colour and name up front. The rest follows the type until you change it."
      testID="dev-form"
    >
      <GarmentForm {...form.props} testID="dev-garment-form" />
      <Text variant="caption" tone="muted" testID="dev-form-outcome">
        {`${outcome}${form.isDirty ? ' · edited' : ''}`}
      </Text>
      <Row gap="sm">
        <Button label="Add to wardrobe" onPress={add} style={styles.grow} testID="dev-form-submit" />
        <Button
          label="Reset"
          variant="secondary"
          onPress={() => {
            form.setValue(emptyGarmentForm({ fit }));
            setOutcome('Not checked yet');
          }}
          testID="dev-form-reset"
        />
      </Row>
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------------------------

/** One problem of each kind, built the way the hook builds them. */
const PROBLEM_SAMPLES: readonly { label: string; id: string; problem: PhotoProblem }[] = [
  {
    label: 'Denied, can ask',
    id: 'ask',
    problem: describeImageError(
      new ImageError('permission_denied', 'Camera access is off.', { canAskAgain: true }),
      {
        source: 'camera',
        canOpenSettings: true,
      },
    ),
  },
  {
    label: 'Denied for good',
    id: 'settings',
    problem: describeImageError(
      new ImageError('permission_denied', 'Camera access is off.', { canAskAgain: false }),
      {
        source: 'camera',
        canOpenSettings: true,
      },
    ),
  },
  {
    label: 'Unreadable photo',
    id: 'unreadable',
    problem: describeImageError(new ImageError('processing_failed', 'The photo could not be read.'), {
      source: null,
      canOpenSettings: true,
    }),
  },
];

function PhotoSection() {
  const photos = usePhotoPicker();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [picked, setPicked] = useState<PickedImage | null>(null);
  const [note, setNote] = useState('No photo yet');
  const [demo, setDemo] = useState<PhotoProblem | null>(null);

  const keep = (images: readonly PickedImage[]): void => {
    const [first, ...rest] = images;
    for (const extra of rest) releaseTemporaryImage(extra.uri);
    if (!first) {
      if (photos.problem === null) setNote('Cancelled');
      return;
    }
    if (picked) releaseTemporaryImage(picked.uri);
    setPicked(first);
    setNote(`Picked ${first.width}×${first.height}`);
  };

  return (
    <Section
      title="Photos"
      description="Source sheet, picker hook, and every way it can go wrong."
      testID="dev-photos"
    >
      <Button
        label="Add a photo"
        variant="secondary"
        icon="camera-outline"
        loading={photos.busy}
        fullWidth
        onPress={() => setSheetOpen(true)}
        testID="dev-open-photo-sheet"
      />
      <Text variant="caption" tone="muted" testID="dev-photo-note">
        {note}
      </Text>
      <PhotoProblemNotice
        photos={photos}
        onResolved={({ photos: again }) => keep(again)}
        testID="dev-photo-problem"
      />
      <Row gap="sm" wrap>
        {PROBLEM_SAMPLES.map((sample) => (
          <Button
            key={sample.id}
            label={sample.label}
            size="sm"
            variant="ghost"
            onPress={() => setDemo(sample.problem)}
            testID={`dev-photo-sample-${sample.id}`}
          />
        ))}
      </Row>
      <PhotoProblemNotice
        photos={{ problem: demo, resolveProblem: async () => [], clearProblem: () => setDemo(null) }}
        testID="dev-photo-sample"
      />
      <PhotoSourceSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onSelect={(choice) => {
          setSheetOpen(false);
          if (choice === 'none') {
            setNote('Continuing without a photo');
            return;
          }
          void photos.pick(choice).then(keep);
        }}
        allowNone
        noneDescription="Describe the piece by hand"
        description="A clear shot of one piece on a plain background works best."
        testID="dev-photo-sheet"
      />
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Params and formatters
// ---------------------------------------------------------------------------------------------

function ReferenceSection() {
  const entitlements = useEntitlements();
  const good = parseRouteParams('outfitGenerate', {
    occasion: 'date',
    mustInclude: 'g-1',
    date: '2026-12-24',
  });
  const bad = parseRouteParams('outfitGenerate', { occasion: 'brunch', date: '2026-02-30' });
  const rows: readonly [string, string][] = [
    ['formatPrice(1240.5)', formatPrice(1240.5) ?? 'none'],
    ['formatCostPerWear(120, 7)', formatCostPerWear(120, 7) ?? 'none'],
    ['formatPieceCount(1) / (12)', `${formatPieceCount(1)} / ${formatPieceCount(12)}`],
    ['Free limit', `${FREE_ITEM_LIMIT} pieces`],
    ['Valid params', JSON.stringify(good)],
    ['Invalid params', JSON.stringify(bad)],
  ];
  return (
    <Section title="Params, plan, formatters" testID="dev-reference">
      <Card padding="none">
        {rows.map(([label, value], index) => (
          <View key={label}>
            {index > 0 ? <Divider inset="lg" /> : null}
            <ListRow title={label} subtitle={value} />
          </View>
        ))}
      </Card>
      <Row gap="sm">
        <Button
          label="Paywall: item limit"
          size="sm"
          variant="secondary"
          onPress={() => entitlements.openPaywall('item_limit')}
          style={styles.grow}
          testID="dev-open-paywall"
        />
        <Button
          label="Need room for 3"
          size="sm"
          variant="secondary"
          onPress={() => entitlements.requireRoomFor(3)}
          style={styles.grow}
          testID="dev-require-room"
        />
      </Row>
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------------------------

const THEME_OPTIONS: readonly { value: ThemeMode; label: string; testID: string }[] = [
  { value: 'system', label: 'System', testID: 'dev-theme-system' },
  { value: 'light', label: 'Light', testID: 'dev-theme-light' },
  { value: 'dark', label: 'Dark', testID: 'dev-theme-dark' },
];

function Features({ mode, onModeChange }: { mode: ThemeMode; onModeChange: (mode: ThemeMode) => void }) {
  const goBack = useGoBack(routes.today());
  const today = useToday();
  const gate = useAiGate();
  // This screen reads the generator's params, so `/dev-features?occasion=date&date=2026-12-24`
  // shows the typed readers at work: valid values are used, anything else is ignored.
  const params = useRouteParams('outfitGenerate');
  const [date, setDate] = useState<DayKey | null>(null);
  const [occasion, setOccasion] = useState<Occasion | null>(null);
  const day = date ?? params.date ?? today;
  const chosenOccasion = occasion ?? params.occasion;

  return (
    <Screen
      scroll
      header={
        <ScreenHeader
          title="Feature layer"
          subtitle="Connected components of features/common."
          onBack={goBack}
          size="compact"
          testID="dev-features-header"
        />
      }
      testID="dev-features"
    >
      <Stack gap="xxxl">
        <SegmentedControl
          options={THEME_OPTIONS}
          value={mode}
          onChange={onModeChange}
          accessibilityLabel="Theme"
        />
        <ControlsSection />
        <Text variant="caption" tone="muted" testID="dev-route-params">
          {`Route params: ${JSON.stringify(params)}`}
        </Text>
        <ContextSection
          date={day}
          onDateChange={setDate}
          occasion={chosenOccasion}
          onOccasionChange={setOccasion}
        />
        <AiSection gate={gate} />
        <SuggestionsSection gate={gate} date={day} occasion={chosenOccasion} />
        <SavedSection />
        <PickerSection />
        <FormSection />
        <PhotoSection />
        <ReferenceSection />
      </Stack>
    </Screen>
  );
}

/** The developer screen. Brings its own theme switch so both schemes can be checked side by side. */
export function DevFeaturesScreen() {
  const [mode, setMode] = useState<ThemeMode>('system');
  return (
    <ThemeProvider mode={mode}>
      <UIProvider>
        <Features mode={mode} onModeChange={setMode} />
      </UIProvider>
    </ThemeProvider>
  );
}
