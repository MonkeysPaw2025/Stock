import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { PRO_GATES_AI } from '@/config';
import { AiConsentSheet, ChoiceCard, formatPieceCount } from '@/features/common';
import { api } from '@/services';
import { DEMO_GARMENTS } from '@/shared/demo';
import { useProfileStore, useWardrobeStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Button, Card, Text, ToggleRow } from '@/ui';

import { StepIntro } from './StepIntro';

/** How the user wants to start: add a piece now, explore with the samples, or just open the app. */
export type WardrobeStart = 'add' | 'sample' | 'later';

/** Props for {@link WardrobeStep}. */
export interface WardrobeStepProps {
  value: WardrobeStart;
  onChange: (value: WardrobeStart) => void;
}

/** The label of the button that ends onboarding, for each way to start. */
export const FINISH_LABELS: Record<WardrobeStart, string> = {
  add: 'Add my first piece',
  sample: 'Load samples and open Stock',
  later: 'Open Stock',
};

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.xl },
    options: { gap: theme.spacing.md },
    consent: { gap: theme.spacing.xs },
    consentFoot: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
    consentNote: { flex: 1, minWidth: 0 },
  }),
);

/**
 * Step 5: how to start the wardrobe, and, in a build that has an AI server, whether photos and
 * wardrobe details may be sent to it. The consent switch is off until the user turns it on.
 */
export function WardrobeStep({ value, onChange }: WardrobeStepProps) {
  const styles = useStyles();
  const pieceCount = useWardrobeStore((state) => state.garments.length);
  const hasSamples = useWardrobeStore((state) => state.garments.some((garment) => garment.source === 'demo'));
  const consent = useProfileStore((state) => state.settings.aiConsent);
  const isPro = useProfileStore((state) => state.isPro);
  const [detailsOpen, setDetailsOpen] = useState(false);

  // Onboarding can be run again from the settings, with a wardrobe already there.
  const returning = pieceCount > 0;

  return (
    <View style={styles.root} testID="onboarding-step-wardrobe">
      <StepIntro
        title={returning ? 'Your wardrobe' : 'Start your wardrobe'}
        body={
          returning
            ? `${formatPieceCount(pieceCount)} ${pieceCount === 1 ? 'is' : 'are'} already here. Add more now, or carry on.`
            : 'Outfits are built from your own clothes. A top, a bottom and a pair of shoes are enough to begin.'
        }
        testID="onboarding-step-title"
      />
      <View accessibilityRole="radiogroup" accessibilityLabel="How to start" style={styles.options}>
        <ChoiceCard
          icon="camera-outline"
          title={returning ? 'Add a piece' : 'Add my first piece'}
          description="From a photo, or by picking its type and colour"
          selected={value === 'add'}
          onPress={() => onChange('add')}
          testID="onboarding-start-add"
        />
        {hasSamples ? null : (
          <ChoiceCard
            icon="albums-outline"
            title="Try the sample wardrobe"
            description={`${DEMO_GARMENTS.length} sample pieces to explore with. They never count towards the free limit.`}
            selected={value === 'sample'}
            onPress={() => onChange('sample')}
            testID="onboarding-start-sample"
          />
        )}
        <ChoiceCard
          icon="arrow-forward-outline"
          title={returning ? 'Carry on' : 'Decide later'}
          description={returning ? 'Open the app as it is' : 'Open the app and add pieces when you are ready'}
          selected={value === 'later'}
          onPress={() => onChange('later')}
          testID="onboarding-start-later"
        />
      </View>
      {api.configured ? (
        <Card variant="recessed" testID="onboarding-consent">
          <View style={styles.consent}>
            <Text variant="overline" tone="muted">
              Optional
            </Text>
            <ToggleRow
              label="Let AI features send photos and wardrobe details"
              description="Off unless you turn it on. Your name, location and notes are never sent."
              value={consent}
              onValueChange={(next) => useProfileStore.getState().updateSettings({ aiConsent: next })}
              testID="onboarding-consent-toggle"
            />
            <View style={styles.consentFoot}>
              {PRO_GATES_AI && !isPro ? (
                <Text
                  variant="caption"
                  tone="muted"
                  style={styles.consentNote}
                  testID="onboarding-consent-pro"
                >
                  AI features come with Pro.
                </Text>
              ) : (
                <View style={styles.consentNote} />
              )}
              <Button
                label="What is sent"
                variant="ghost"
                size="sm"
                accessibilityLabel="See exactly what is sent"
                onPress={() => setDetailsOpen(true)}
                testID="onboarding-consent-details"
              />
            </View>
          </View>
          <AiConsentSheet visible={detailsOpen} onClose={() => setDetailsOpen(false)} />
        </Card>
      ) : null}
    </View>
  );
}
