import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';

import { formatDayLong, outfitKey } from '@/engine';
import {
  AiConsentSheet,
  OccasionPicker,
  useAiGate,
  useDefaultOccasion,
  useAddPiece,
  useOutfitContext,
  useOutfitSuggestions,
  useToday,
  WeatherSummary,
} from '@/features/common';
import { takeAfterOnboarding } from '@/features/onboarding';
import { routes } from '@/routes';
import type { DayKey } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';
import { useProfileStore, useSessionStore, useWardrobeStore } from '@/state';
import { createThemedStyles, useTheme } from '@/theme';
import { Banner, Button, IconButton, Screen, Text } from '@/ui';

import { MissingPieces } from './MissingPieces';
import { pickTodayNudge } from './nudge';
import type { NudgeAction } from './nudge';
import { PicksSection } from './PicksSection';
import { PlannedOutfit } from './PlannedOutfit';
import { Shortcuts } from './Shortcuts';
import { greetingFor, occasionsForToday, resolveTodayLead } from './todayLogic';
import { WornToday } from './WornToday';

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { gap: theme.spacing.xxl, paddingTop: theme.spacing.md },
    header: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
    titles: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
    add: { paddingTop: theme.spacing.xs },
    day: { gap: theme.spacing.lg },
    plan: { gap: theme.spacing.sm },
    more: { alignSelf: 'center' },
  }),
);

const currentHour = (): number => new Date().getHours();

/** Room left above the picks when the screen scrolls back to them. */
const PICKS_SCROLL_MARGIN = 12;

/**
 * Today: the screen opened every morning. From the top: the date, the weather, the occasion the
 * day is for (one tap to change), and then the answer to "what do I wear":
 *
 * - what was already logged as worn today, if anything, and nothing pushed after it;
 * - otherwise the outfit the planner holds for today, followed by other ideas;
 * - otherwise today's picks from the device, with the AI stylist's take one tap away;
 * - or, when the wardrobe cannot make an outfit yet, exactly what is missing.
 *
 * Below that, one quiet nudge when the wardrobe data calls for it, and short ways into the rest.
 */
export function TodayScreen() {
  const styles = useStyles();
  const theme = useTheme();
  const router = useRouter();
  const today = useToday();
  const addPiece = useAddPiece();
  const ai = useAiGate();
  const scrollRef = useRef<ScrollViewInstance>(null);
  /** Where the picks start in the scrolled content, for scrolling back to them. */
  const picksTop = useRef(0);

  const displayName = useProfileStore((state) => state.profile.displayName);
  const garments = useWardrobeStore((state) => state.garments);
  const outfits = useWardrobeStore((state) => state.outfits);
  const wearLogs = useWardrobeStore((state) => state.wearLogs);
  const plans = useWardrobeStore((state) => state.plans);

  // The occasion the user tapped today. It lapses with the day, back to that day's own plan.
  const defaultOccasion = useDefaultOccasion(today);
  const [chosen, setChosen] = useState<{ date: DayKey; occasion: Occasion } | null>(null);
  const occasion = chosen !== null && chosen.date === today ? chosen.occasion : defaultOccasion;
  const context = useOutfitContext(today, occasion);
  const picks = useOutfitSuggestions({ context });

  const [hour, setHour] = useState(currentHour);
  const [moreIdeas, setMoreIdeas] = useState<DayKey | null>(null);
  const [closedNudge, setClosedNudge] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // The greeting follows the clock each time the tab comes back into view.
  useFocusEffect(
    useCallback(() => {
      setHour(currentHour());
    }, []),
  );

  // "Add my first piece" at the end of onboarding lands here first, then goes on to the add flow.
  // The intent is taken once, so running again when `addPiece` changes does nothing.
  useEffect(() => {
    if (takeAfterOnboarding() === 'add_piece') addPiece();
  }, [addPiece]);

  const lead = resolveTodayLead({
    today,
    wearLogs,
    plans,
    outfits,
    garments,
    hasPicks: picks.suggestions.length > 0,
  });

  // Logging an outfit swaps the picks for the worn outfit, which is at the top.
  const leadKind = lead.kind;
  useEffect(() => {
    if (leadKind === 'worn') scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, [leadKind]);

  const scrollToPicks = (): void => {
    scrollRef.current?.scrollTo({ y: Math.max(0, picksTop.current - PICKS_SCROLL_MARGIN), animated: true });
  };

  // The AI stylist's outfits replace the cards above the button that asked for them.
  const picksSource = picks.source;
  useEffect(() => {
    if (picksSource !== 'ai') return;
    scrollRef.current?.scrollTo({ y: Math.max(0, picksTop.current - PICKS_SCROLL_MARGIN), animated: true });
  }, [picksSource]);

  const hasPicks = picks.suggestions.length > 0;
  const showPicks =
    hasPicks &&
    (lead.kind === 'picks' || lead.kind === 'planned' || (lead.kind === 'worn' && moreIdeas === today));

  const found = pickTodayNudge({ garments, wearLogs, today, diagnosis: picks.diagnosis });
  const nudge = found !== null && found.key !== closedNudge ? found : null;

  const actOnNudge = (action: NudgeAction): void => {
    if (action === 'add_piece') addPiece();
    else if (action === 'open_wardrobe') router.push(routes.wardrobe('pieces'));
    else router.push(routes.insights());
  };

  const refresh = (): void => {
    setRefreshing(true);
    const session = useSessionStore.getState();
    void Promise.all([session.refreshWeather({ force: true }), session.checkApi()]).finally(() =>
      setRefreshing(false),
    );
  };

  return (
    <>
      <Screen
        scroll
        edges={['top']}
        scrollRef={scrollRef}
        contentStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.colors.textMuted} />
        }
        testID="today-screen"
      >
        <View style={styles.header}>
          <View style={styles.titles}>
            <Text variant="overline" tone="muted" testID="today-date">
              {formatDayLong(today)}
            </Text>
            <Text variant="title" accessibilityRole="header" numberOfLines={2} testID="today-greeting">
              {greetingFor(hour, displayName)}
            </Text>
          </View>
          <View style={styles.add}>
            <IconButton
              icon="add"
              variant="filled"
              accessibilityLabel="Add a piece"
              onPress={addPiece}
              testID="today-add"
            />
          </View>
        </View>

        <View style={styles.day}>
          <WeatherSummary testID="today-weather" />
          {showPicks || lead.kind === 'planned' ? (
            <View style={styles.plan}>
              <Text variant="overline" tone="muted">
                Dressing for
              </Text>
              <OccasionPicker
                value={occasion}
                onChange={(next) => setChosen({ date: today, occasion: next })}
                occasions={occasionsForToday(defaultOccasion)}
                bleed="lg"
                accessibilityLabel="What today is for"
                testID="today-occasion"
              />
            </View>
          ) : null}
        </View>

        {lead.kind === 'worn' ? <WornToday logs={lead.logs} context={context} /> : null}
        {lead.kind === 'planned' ? (
          <PlannedOutfit plan={lead.plan} outfit={lead.outfit} context={context} />
        ) : null}
        {lead.kind === 'empty' ? <MissingPieces garments={garments} diagnosis={picks.diagnosis} /> : null}

        {lead.kind === 'worn' && hasPicks ? (
          <View style={styles.more}>
            <Button
              label={moreIdeas === today ? 'Hide other ideas' : 'See other ideas'}
              variant="ghost"
              size="sm"
              onPress={() => setMoreIdeas(moreIdeas === today ? null : today)}
              testID="today-more-ideas"
            />
          </View>
        ) : null}

        {showPicks ? (
          <View
            onLayout={(event) => {
              picksTop.current = event.nativeEvent.layout.y;
            }}
          >
            <PicksSection
              lead={lead.kind === 'picks'}
              picks={picks}
              context={context}
              gate={ai}
              excludeKeys={lead.kind === 'planned' ? [outfitKey(lead.outfit.itemIds)] : undefined}
              onPicksChanged={scrollToPicks}
            />
          </View>
        ) : null}

        {nudge ? (
          <Banner
            message={nudge.message}
            action={
              nudge.action !== null && nudge.actionLabel !== null
                ? {
                    label: nudge.actionLabel,
                    onPress: () => {
                      if (nudge.action !== null) actOnNudge(nudge.action);
                    },
                    testID: 'today-nudge-action',
                  }
                : undefined
            }
            onDismiss={() => setClosedNudge(nudge.key)}
            testID="today-nudge"
          />
        ) : null}

        {garments.length > 0 ? <Shortcuts /> : null}
      </Screen>
      {/* One consent sheet for the screen: asking the AI stylist opens it when consent is what is missing. */}
      <AiConsentSheet {...ai.consentSheet} />
    </>
  );
}
