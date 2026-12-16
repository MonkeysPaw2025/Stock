import { View } from 'react-native';

import { GOAL_LABELS, GOALS, VIBE_LABELS, VIBES } from '@/shared/taxonomy';
import type { Goal, Vibe } from '@/shared/taxonomy';
import { useProfileStore } from '@/state';
import { useTheme } from '@/theme';
import { ChipGroup, Text } from '@/ui';
import type { ChipOption } from '@/ui';

import { StepIntro } from './StepIntro';

/** `StyleProfileSchema` holds at most this many style words. */
const MAX_VIBES = 4;

const VIBE_OPTIONS: readonly ChipOption<Vibe>[] = VIBES.map((vibe) => ({
  value: vibe,
  label: VIBE_LABELS[vibe],
  testID: `onboarding-vibe-${vibe}`,
}));

const GOAL_OPTIONS: readonly ChipOption<Goal>[] = GOALS.map((goal) => ({
  value: goal,
  label: GOAL_LABELS[goal],
  testID: `onboarding-goal-${goal}`,
}));

/** Step 2: the style words outfits lean towards, and what the user wants out of the app. A few taps, all optional. */
export function StyleStep() {
  const theme = useTheme();
  const vibes = useProfileStore((state) => state.profile.vibes);
  const goals = useProfileStore((state) => state.profile.goals);

  return (
    <View style={{ gap: theme.spacing.xl }} testID="onboarding-step-style">
      <StepIntro
        title="What are you going for?"
        body="A few taps are enough. Outfits lean towards the style you pick, and nothing here is required."
        testID="onboarding-step-title"
      />
      <View style={{ gap: theme.spacing.md }}>
        <View style={{ gap: theme.spacing.xxs }}>
          <Text variant="subheading" accessibilityRole="header" aria-level={2}>
            Your style
          </Text>
          <Text variant="caption" tone="muted" testID="onboarding-vibes-count">
            {vibes.length === 0 ? `Pick up to ${MAX_VIBES}` : `${vibes.length} of ${MAX_VIBES} picked`}
          </Text>
        </View>
        <ChipGroup
          multiple
          options={VIBE_OPTIONS}
          value={vibes}
          max={MAX_VIBES}
          onChange={(next) => useProfileStore.getState().updateProfile({ vibes: next })}
          accessibilityLabel="Your style"
          testID="onboarding-vibes"
        />
      </View>
      <View style={{ gap: theme.spacing.md }}>
        <View style={{ gap: theme.spacing.xxs }}>
          <Text variant="subheading" accessibilityRole="header" aria-level={2}>
            What would help most
          </Text>
          <Text variant="caption" tone="muted">
            Pick any that fit
          </Text>
        </View>
        <ChipGroup
          multiple
          options={GOAL_OPTIONS}
          value={goals}
          onChange={(next) => useProfileStore.getState().updateProfile({ goals: next })}
          accessibilityLabel="What would help most"
          testID="onboarding-goals"
        />
      </View>
    </View>
  );
}
