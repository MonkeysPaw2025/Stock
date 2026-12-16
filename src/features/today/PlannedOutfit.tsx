import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { scoreOutfit } from '@/engine';
import { availabilityNote, ConnectedOutfitCard, OutfitActionBar } from '@/features/common';
import { routes } from '@/routes';
import type { Outfit, OutfitContext, PlanEntry } from '@/shared/domain';
import { useOutfitGarments, useProfileStore } from '@/state';
import { useTheme } from '@/theme';
import { Banner, Section } from '@/ui';

/** Props for {@link PlannedOutfit}. */
export interface PlannedOutfitProps {
  plan: PlanEntry;
  outfit: Outfit;
  /** Today's context, with the occasion the user is dressing for. */
  context: OutfitContext;
}

/**
 * The outfit the planner holds for today, leading the screen: scored for today's actual weather,
 * with "wear today" one tap away, and a warning when one of its pieces is in the laundry.
 */
export function PlannedOutfit({ plan, outfit, context }: PlannedOutfitProps) {
  const theme = useTheme();
  const router = useRouter();
  const garments = useOutfitGarments(outfit);
  const profile = useProfileStore((state) => state.profile);
  const note = availabilityNote(garments);

  return (
    <Section
      title="Planned for today"
      description={plan.note ?? 'From your planner'}
      action={{
        label: 'Planner',
        accessibilityLabel: 'Open today in the planner',
        onPress: () => router.push(routes.planner(plan.date)),
        testID: 'today-planned-open-planner',
      }}
      testID="today-planned"
    >
      <View style={{ gap: theme.spacing.md }}>
        {note ? (
          <Banner
            tone="warning"
            message={note}
            action={{
              label: 'Edit the outfit',
              onPress: () => router.push(routes.outfitBuilder({ id: outfit.id, date: plan.date })),
              testID: 'today-planned-edit',
            }}
            testID="today-planned-unavailable"
          />
        ) : null}
        <ConnectedOutfitCard
          name={outfit.name}
          itemIds={outfit.itemIds}
          occasion={context.occasion}
          score={garments.length > 0 ? scoreOutfit(garments, context, profile) : null}
          rationale={outfit.rationale}
          favorite={outfit.favorite}
          source={outfit.source}
          onPress={() => router.push(routes.outfit(outfit.id))}
          footer={
            <OutfitActionBar
              outfit={outfit}
              occasion={context.occasion}
              date={plan.date}
              hideSave
              testID="today-planned-card-actions"
            />
          }
          testID="today-planned-card"
        />
      </View>
    </Section>
  );
}
