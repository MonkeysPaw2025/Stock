import { View } from 'react-native';

import { ChoiceCard } from '@/features/common';
import { NAMED_COLORS } from '@/shared/taxonomy';
import type { Presentation, Subcategory } from '@/shared/taxonomy';
import { useProfileStore } from '@/state';
import { useTheme } from '@/theme';
import { GarmentGlyph } from '@/ui';

import { StepIntro } from './StepIntro';

interface PresentationOption {
  value: Presentation;
  title: string;
  description: string;
  /** A garment drawn beside the option, in one of the named garment colours. */
  glyph: { subcategory: Subcategory; color: string };
}

/** A garment colour from the taxonomy, by name. Garment colours are data, not theme colours. */
const garmentColor = (name: string): string =>
  NAMED_COLORS.find((color) => color.name === name)?.hex ?? NAMED_COLORS[2]?.hex ?? '';

const OPTIONS: readonly PresentationOption[] = [
  {
    value: 'womenswear',
    title: 'Womenswear',
    description: 'Dresses, skirts, blouses and everything around them',
    glyph: { subcategory: 'dress', color: garmentColor('Rust') },
  },
  {
    value: 'menswear',
    title: 'Menswear',
    description: 'Shirts, trousers, tailoring and everything around them',
    glyph: { subcategory: 'shirt', color: garmentColor('Light blue') },
  },
  {
    value: 'both',
    title: 'A mix of both',
    description: 'No leaning either way',
    glyph: { subcategory: 'jacket', color: garmentColor('Olive') },
  },
];

/** Step 1: how the user dresses. One tap; stored at once. */
export function PresentationStep() {
  const theme = useTheme();
  const presentation = useProfileStore((state) => state.profile.presentation);
  const choose = (value: Presentation): void =>
    useProfileStore.getState().updateProfile({ presentation: value });

  return (
    <View style={{ gap: theme.spacing.xl }} testID="onboarding-step-presentation">
      <StepIntro
        title="How do you dress?"
        body="It steers what gets suggested. You can change it any time in your profile."
        testID="onboarding-step-title"
      />
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="How you dress"
        style={{ gap: theme.spacing.md }}
      >
        {OPTIONS.map((option) => (
          <ChoiceCard
            key={option.value}
            title={option.title}
            description={option.description}
            leading={
              <GarmentGlyph subcategory={option.glyph.subcategory} color={option.glyph.color} size={30} />
            }
            selected={presentation === option.value}
            onPress={() => choose(option.value)}
            testID={`onboarding-presentation-${option.value}`}
          />
        ))}
      </View>
    </View>
  );
}
