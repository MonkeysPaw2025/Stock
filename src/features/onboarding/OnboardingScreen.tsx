import { useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';

import { useProfileStore, useWardrobeStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Button, IconButton, ProgressBar, Screen, Text } from '@/ui';

import { setAfterOnboarding } from './afterOnboarding';
import { PresentationStep } from './PresentationStep';
import {
  isOnboardingStep,
  nextStage,
  ONBOARDING_STEP_COUNT,
  previousStage,
  progressLabel,
  stepNumber,
} from './steps';
import type { OnboardingStage } from './steps';
import { StyleStep } from './StyleStep';
import { defaultUnitsForLocale, deviceLocale, isUntouchedProfile } from './units';
import { FINISH_LABELS, WardrobeStep } from './WardrobeStep';
import type { WardrobeStart } from './WardrobeStep';
import { WeatherStep } from './WeatherStep';
import { WeekStep } from './WeekStep';
import { WelcomeStage } from './WelcomeStage';

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      paddingHorizontal: theme.spacing.lg,
      paddingTop: theme.spacing.sm,
      paddingBottom: theme.spacing.sm,
    },
    // Pulls the chevron out so its glyph, not its touch target, lines up with the content.
    back: { marginLeft: -theme.spacing.sm },
    progress: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
    footer: { gap: theme.spacing.xs },
    note: { paddingTop: theme.spacing.xs },
  }),
);

/**
 * On a profile nothing has been answered in yet, start the temperature unit from the device's
 * region. A guess is only ever written over defaults, never over an answer.
 */
function applyRegionalDefaults(): void {
  const { profile, settings, updateSettings } = useProfileStore.getState();
  if (!isUntouchedProfile(profile, settings)) return;
  const units = defaultUnitsForLocale(deviceLocale());
  if (units !== settings.units) updateSettings({ units });
}

/**
 * Onboarding: a welcome, then five quick steps with a progress bar and a way back. Every answer
 * is stored the moment it is given, every step has a usable default, and the whole thing can be
 * skipped from any step. Finishing marks onboarding as done; the root layout then opens the app.
 */
export function OnboardingScreen() {
  const styles = useStyles();
  const [stage, setStage] = useState<OnboardingStage>('welcome');
  const [start, setStart] = useState<WardrobeStart>('add');
  const scrollRef = useRef<ScrollViewInstance>(null);

  const go = (next: OnboardingStage): void => {
    setStage(next);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const back = previousStage(stage);

  // The hardware back button steps back through onboarding instead of leaving the app.
  useEffect(() => {
    if (back === null) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setStage(back);
      return true;
    });
    return () => subscription.remove();
  }, [back]);

  /** Ends onboarding. The answers so far are already stored. */
  const finish = (how: WardrobeStart): void => {
    if (how === 'sample') useWardrobeStore.getState().loadDemoWardrobe();
    setAfterOnboarding(how === 'add' ? 'add_piece' : null);
    useProfileStore.getState().completeOnboarding();
  };

  const skip = (): void => {
    applyRegionalDefaults();
    finish('later');
  };

  const begin = (): void => {
    applyRegionalDefaults();
    go('presentation');
  };

  const advance = (): void => {
    const next = nextStage(stage);
    if (next === null) finish(start);
    else go(next);
  };

  if (!isOnboardingStep(stage)) {
    return (
      <Screen
        scroll
        scrollRef={scrollRef}
        footer={
          <View style={styles.footer}>
            <Button label="Get started" size="lg" fullWidth onPress={begin} testID="onboarding-start" />
            <Button label="Skip setup" variant="ghost" fullWidth onPress={skip} testID="onboarding-skip" />
            <View style={styles.note}>
              <Text variant="caption" tone="muted" align="center">
                Takes about a minute. Everything stays on this device unless you choose otherwise.
              </Text>
            </View>
          </View>
        }
        testID="onboarding-screen"
      >
        <WelcomeStage />
      </Screen>
    );
  }

  const isLast = nextStage(stage) === null;

  return (
    <Screen
      scroll
      scrollRef={scrollRef}
      header={
        <View style={styles.header}>
          <View style={styles.back}>
            <IconButton
              icon="chevron-back"
              accessibilityLabel="Back"
              onPress={() => {
                if (back !== null) go(back);
              }}
              testID="onboarding-back"
            />
          </View>
          <View style={styles.progress}>
            <Text variant="caption" tone="muted" testID="onboarding-progress-label">
              {progressLabel(stage)}
            </Text>
            <ProgressBar
              value={stepNumber(stage)}
              max={ONBOARDING_STEP_COUNT}
              height={4}
              accessibilityLabel="Setup progress"
              testID="onboarding-progress"
            />
          </View>
          <Button label="Skip setup" variant="ghost" size="sm" onPress={skip} testID="onboarding-skip" />
        </View>
      }
      footer={
        <Button
          label={isLast ? FINISH_LABELS[start] : 'Continue'}
          size="lg"
          fullWidth
          trailingIcon={isLast ? undefined : 'arrow-forward'}
          onPress={advance}
          testID={isLast ? 'onboarding-finish' : 'onboarding-continue'}
        />
      }
      testID="onboarding-screen"
    >
      {stage === 'presentation' ? <PresentationStep /> : null}
      {stage === 'style' ? <StyleStep /> : null}
      {stage === 'week' ? <WeekStep /> : null}
      {stage === 'weather' ? <WeatherStep /> : null}
      {stage === 'wardrobe' ? <WardrobeStep value={start} onChange={setStart} /> : null}
    </Screen>
  );
}
