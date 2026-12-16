import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { describeOutfit, scoreOutfit } from '@/engine';
import { ConnectedOutfitCard, OutfitActionBar } from '@/features/common';
import { routes } from '@/routes';
import type { OutfitContext, WearLog } from '@/shared/domain';
import { useOutfit, useOutfitGarments, useProfileStore } from '@/state';
import { useTheme } from '@/theme';
import { Section } from '@/ui';

/** Props for {@link WornToday}. */
export interface WornTodayProps {
  /** Today's wear logs, newest first. At least one. */
  logs: readonly WearLog[];
  /** Today's context: the weather and the occasion the day is being dressed for. */
  context: OutfitContext;
}

function WornCard({ log, context, lead }: { log: WearLog; context: OutfitContext; lead: boolean }) {
  const router = useRouter();
  const outfit = useOutfit(log.outfitId);
  const garments = useOutfitGarments(log);
  const profile = useProfileStore((state) => state.profile);
  // Scored for the occasion it was logged with, in today's weather.
  const scored: OutfitContext = { ...context, occasion: log.occasion ?? context.occasion };
  const name = outfit?.name ?? describeOutfit(garments, scored).name;
  const testID = lead ? 'today-worn-card' : `today-worn-card-${log.id}`;

  return (
    <ConnectedOutfitCard
      name={name}
      itemIds={log.itemIds}
      occasion={log.occasion}
      score={garments.length > 0 ? scoreOutfit(garments, scored, profile) : null}
      rationale={lead ? (log.note ?? outfit?.rationale ?? null) : null}
      eyebrow="Worn today"
      favorite={outfit?.favorite ?? false}
      onPress={outfit ? () => router.push(routes.outfit(outfit.id)) : undefined}
      footer={
        <OutfitActionBar
          outfit={{ id: outfit?.id ?? null, name, itemIds: log.itemIds, occasion: log.occasion }}
          occasion={log.occasion ?? context.occasion}
          date={log.date}
          testID={`${testID}-actions`}
        />
      }
      testID={testID}
    />
  );
}

/**
 * What the screen shows once today's outfit is logged: the outfit itself, marked as worn, with
 * the way to take that back. No further suggestions are pushed at the user.
 */
export function WornToday({ logs, context }: WornTodayProps) {
  const theme = useTheme();
  return (
    <Section
      title="Today's outfit"
      description={logs.length > 1 ? `${logs.length} outfits logged today` : 'Logged as worn'}
      testID="today-worn"
    >
      <View style={{ gap: theme.spacing.md }}>
        {logs.map((log, index) => (
          <WornCard key={log.id} log={log} context={context} lead={index === 0} />
        ))}
      </View>
    </Section>
  );
}
