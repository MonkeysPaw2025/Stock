import { useState } from 'react';
import { View } from 'react-native';

import { AiSuggestionsPanel, SHOW_DIFFERENT_MESSAGES, SuggestionCard } from '@/features/common';
import type { AiGate, OutfitSuggestion, OutfitSuggestions } from '@/features/common';
import type { OutfitContext } from '@/shared/domain';
import { useTheme } from '@/theme';
import { Button, Section, useToast } from '@/ui';

import { PickDetailSheet } from './PickDetailSheet';
import { picksCaption } from './todayLogic';

/** Props for {@link PicksSection}. */
export interface PicksSectionProps {
  /**
   * Whether the picks are the screen's answer. Under a planned or worn outfit they are only
   * "other ideas", and none of them is called the top pick.
   */
  lead: boolean;
  picks: OutfitSuggestions;
  context: OutfitContext;
  gate: AiGate;
  /** Sets of pieces to leave out because the screen already shows them (the planned outfit). */
  excludeKeys?: readonly string[];
  /**
   * Called when the user asked for other outfits and the cards are about to change. The button
   * sits under the cards, so the screen scrolls back up to them.
   */
  onPicksChanged?: () => void;
}

const NO_KEYS: readonly string[] = Object.freeze([]);

/**
 * The day's outfits: each with its score, a one-line reason, and wear, plan and save. Tapping a
 * card opens it in detail. Below them, "show different ones" and the AI stylist's take.
 */
export function PicksSection({
  lead,
  picks,
  context,
  gate,
  excludeKeys = NO_KEYS,
  onPicksChanged,
}: PicksSectionProps) {
  const theme = useTheme();
  const toast = useToast();
  // The pick stays set while the sheet closes, so its content does not vanish on the way out.
  const [detail, setDetail] = useState<OutfitSuggestion | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const shown = picks.suggestions.filter((suggestion) => !excludeKeys.includes(suggestion.key));
  const leading = lead && picks.source === 'engine' && picks.round === 0;

  const showDifferent = (): void => {
    const result = picks.showDifferent();
    const message = SHOW_DIFFERENT_MESSAGES[result];
    if (message !== null) toast.show(message);
    if (result !== 'nothing_else') onPicksChanged?.();
  };

  return (
    <>
      <Section
        title={lead ? "Today's picks" : 'Other ideas'}
        description={picksCaption(context)}
        gap="lg"
        testID="today-picks"
      >
        <View style={{ gap: theme.spacing.md }}>
          {shown.map((suggestion, index) => (
            <SuggestionCard
              key={suggestion.key}
              suggestion={suggestion}
              context={context}
              eyebrow={leading && index === 0 ? 'Top pick' : undefined}
              onPress={() => {
                setDetail(suggestion);
                setDetailOpen(true);
              }}
              testID={`today-pick-${index}`}
            />
          ))}
        </View>
        <View style={{ gap: theme.spacing.md }}>
          <Button
            label="Show different ones"
            variant="secondary"
            icon="shuffle-outline"
            fullWidth
            onPress={showDifferent}
            testID="today-show-different"
          />
          <AiSuggestionsPanel gate={gate} server={picks.server} quietWithoutServer testID="today-ai" />
        </View>
      </Section>
      {/* Outside the section, so the open sheet is not a child that takes a gap on native. */}
      <PickDetailSheet
        visible={detailOpen}
        onClose={() => setDetailOpen(false)}
        suggestion={detail}
        context={context}
      />
    </>
  );
}
