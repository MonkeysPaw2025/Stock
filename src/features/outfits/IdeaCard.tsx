import { StyleSheet, View } from 'react-native';

import { ConnectedOutfitCard, OutfitActionBar } from '@/features/common';
import type { ActionableOutfit } from '@/features/common';
import type { OutfitContext } from '@/shared/domain';
import { createThemedStyles } from '@/theme';
import { Button } from '@/ui';

import { savedSourceOf, sourceLine } from './shownOutfit';
import type { ShownOutfit } from './shownOutfit';

/** Props for {@link IdeaCard}. */
export interface IdeaCardProps {
  outfit: ShownOutfit;
  /** The day and occasion it is shown for: they decide the actions and what is recorded. */
  context: Pick<OutfitContext, 'date' | 'occasion'>;
  /** Opens the score breakdown and the pieces. */
  onOpen: () => void;
  onSwap: () => void;
  onEdit: () => void;
  testID: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    footer: { gap: theme.spacing.md },
    more: { flexDirection: 'row', gap: theme.spacing.xs, marginHorizontal: -theme.spacing.sm },
    grow: { flex: 1, minWidth: 0 },
  }),
);

/** How a shown outfit is handed to save, wear and plan. */
export function toActionable(
  outfit: ShownOutfit,
  context: Pick<OutfitContext, 'occasion'>,
): ActionableOutfit {
  return {
    name: outfit.name,
    itemIds: outfit.itemIds,
    occasion: context.occasion,
    source: savedSourceOf(outfit),
    rationale: outfit.rationale,
  };
}

/**
 * One outfit idea: the collage, the name, the engine's score and the reason, with wear, plan and
 * save, and below them the three ways to take it further: swap a piece, edit it in the builder,
 * or look at how the score is made up.
 */
export function IdeaCard({ outfit, context, onOpen, onSwap, onEdit, testID }: IdeaCardProps) {
  const styles = useStyles();
  return (
    <ConnectedOutfitCard
      name={outfit.name}
      itemIds={outfit.itemIds}
      occasion={context.occasion}
      score={outfit.score}
      rationale={outfit.rationale}
      eyebrow={sourceLine(outfit)}
      onPress={onOpen}
      footer={
        <View style={styles.footer}>
          <OutfitActionBar
            outfit={toActionable(outfit, context)}
            occasion={context.occasion}
            date={context.date}
            testID={`${testID}-actions`}
          />
          <View style={styles.more}>
            <Button
              label="Swap"
              variant="ghost"
              size="sm"
              icon="swap-horizontal-outline"
              accessibilityLabel={`Swap a piece of ${outfit.name}`}
              onPress={onSwap}
              style={styles.grow}
              testID={`${testID}-swap`}
            />
            <Button
              label="Edit"
              variant="ghost"
              size="sm"
              icon="create-outline"
              accessibilityLabel={`Edit ${outfit.name} in the builder`}
              onPress={onEdit}
              style={styles.grow}
              testID={`${testID}-edit`}
            />
            <Button
              label="Score"
              variant="ghost"
              size="sm"
              icon="stats-chart-outline"
              accessibilityLabel={`How ${outfit.name} scores`}
              onPress={onOpen}
              style={styles.grow}
              testID={`${testID}-details`}
            />
          </View>
        </View>
      }
      testID={testID}
    />
  );
}
