import type { OutfitContext } from '@/shared/domain';

import { ConnectedOutfitCard } from './ConnectedOutfitCard';
import { outfitSourceLabel } from './format';
import { OutfitActionBar } from './OutfitActionBar';
import type { OutfitSuggestion } from './suggestions';

/** Props for {@link SuggestionCard}. */
export interface SuggestionCardProps {
  suggestion: OutfitSuggestion;
  /** The context it was suggested for: its occasion is recorded and its date decides the actions. */
  context: Pick<OutfitContext, 'date' | 'occasion'>;
  /** Replaces the source line above the name, for example "Today's pick". The source is then added after it. */
  eyebrow?: string;
  layout?: 'stacked' | 'compact';
  /** Opens the outfit in detail (a score breakdown, swaps). */
  onPress?: () => void;
  /** Show save, wear and plan under the card. Defaults to `true` (stacked layout only). */
  actions?: boolean;
  testID?: string;
}

/**
 * A suggestion as a card: the collage, the name, the engine's score, the rationale, a visible
 * source ("Picked on this device" or "From the AI stylist"), and the outfit actions.
 */
export function SuggestionCard({
  suggestion,
  context,
  eyebrow,
  layout = 'stacked',
  onPress,
  actions = true,
  testID,
}: SuggestionCardProps) {
  const sourceLabel = outfitSourceLabel(suggestion.source);
  return (
    <ConnectedOutfitCard
      name={suggestion.name}
      itemIds={suggestion.itemIds}
      occasion={context.occasion}
      score={suggestion.score}
      rationale={layout === 'stacked' ? suggestion.rationale : null}
      eyebrow={eyebrow ? `${eyebrow} · ${sourceLabel}` : sourceLabel}
      layout={layout}
      onPress={onPress}
      footer={
        actions ? (
          <OutfitActionBar
            outfit={suggestion}
            occasion={context.occasion}
            date={context.date}
            testID={testID ? `${testID}-actions` : undefined}
          />
        ) : undefined
      }
      testID={testID}
    />
  );
}
