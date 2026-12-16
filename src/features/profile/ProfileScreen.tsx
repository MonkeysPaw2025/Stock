import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { APP_NAME } from '@/config';
import { dayKey, formatDaysAgo, paletteFor, wardrobeInsights } from '@/engine';
import { PaletteBand, SwatchDots } from '@/features/color';
import { useAddPiece, useToday } from '@/features/common';
import { APP_VERSION } from '@/features/settings';
import { routes } from '@/routes';
import type { ColorProfile } from '@/shared/domain';
import { COLOR_SEASON_LABELS, FIT_LABELS, PRESENTATION_LABELS } from '@/shared/taxonomy';
import { useProfileStore, useWardrobeStore } from '@/state';
import { createThemedStyles } from '@/theme';
import {
  Button,
  Card,
  Divider,
  EmptyState,
  IconButton,
  ListRow,
  Row,
  Screen,
  ScreenHeader,
  Section,
  StatTile,
  Text,
} from '@/ui';

import { AccountCard } from './AccountCard';
import { ProfileEditSheet } from './ProfileEditSheet';
import type { ProfileFacet } from './ProfileEditSheet';
import {
  colorProfileRowValue,
  colorProfileSourceLabel,
  colorsSummary,
  goalsSummary,
  headlineStats,
  profileColors,
  profileTagline,
  vibesSummary,
  weekSummary,
} from './profileLogic';

const ROW_INSET = 50;

/**
 * A few of the engine's palettes side by side, to show what the analysis ends in before it has
 * been done. One per family: spring, summer, autumn, winter.
 */
const SAMPLE_BANDS = (['true_spring', 'true_summer', 'true_autumn', 'true_winter'] as const).map((season) =>
  // The first colour of each palette is its white or black; the six after it carry the character.
  paletteFor(season).palette.slice(2, 8),
);

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { gap: theme.spacing.xxxl, paddingTop: theme.spacing.xs },
    season: { gap: theme.spacing.md },
    seasonHead: { gap: theme.spacing.xxs },
    invite: { gap: theme.spacing.lg },
    inviteText: { gap: theme.spacing.xs },
    bands: { gap: theme.spacing.xs + 2 },
    start: { alignSelf: 'flex-start' },
    foot: { alignItems: 'center', paddingTop: theme.spacing.xs },
  }),
);

/** When a stored analysis was done, as "3 days ago". `null` when its timestamp cannot be read. */
function analyzedAgo(colorProfile: ColorProfile, today: string): string | null {
  const when = new Date(colorProfile.analyzedAt);
  if (Number.isNaN(when.getTime())) return null;
  try {
    return formatDaysAgo(dayKey(when), today);
  } catch {
    return null;
  }
}

/**
 * The Profile tab: who the app thinks you are, and the way to everything that is not daily.
 *
 * The account card holds the name and the plan. Under it: a few numbers that lead to the
 * insights, the style profile as rows that each open one small editor, the colour season (or
 * the invitation to find it), and the rows to insights, colour analysis and settings.
 */
export function ProfileScreen() {
  const styles = useStyles();
  const router = useRouter();
  const addPiece = useAddPiece();
  const today = useToday();
  const profile = useProfileStore((state) => state.profile);
  const garments = useWardrobeStore((state) => state.garments);
  const wearLogs = useWardrobeStore((state) => state.wearLogs);
  const outfitCount = useWardrobeStore((state) => state.outfits.length);

  // The facet stays set while the sheet closes, so its content does not change on the way out.
  const [facet, setFacet] = useState<ProfileFacet>('name');
  const [editing, setEditing] = useState(false);
  const edit = (next: ProfileFacet): void => {
    setFacet(next);
    setEditing(true);
  };

  const insights = wardrobeInsights(garments, wearLogs, today);
  const stats = headlineStats({ insights, outfitCount });
  const liked = profileColors(profile.likedColors);
  const avoided = profileColors(profile.avoidedColors);
  const colorProfile = profile.colorProfile;
  const tagline = profileTagline(profile);
  const openInsights = (): void => router.push(routes.insights());

  return (
    <>
      <Screen
        scroll
        edges={['top']}
        header={
          <ScreenHeader
            title="Profile"
            right={
              <IconButton
                icon="settings-outline"
                accessibilityLabel="Settings"
                onPress={() => router.push(routes.settings())}
                testID="profile-settings"
              />
            }
            testID="profile-header"
          />
        }
        contentStyle={styles.content}
        testID="profile-screen"
      >
        <AccountCard name={profile.displayName} tagline={tagline} onEditName={() => edit('name')} />

        <Section
          title="Your wardrobe"
          action={
            stats.length > 0
              ? {
                  label: 'Insights',
                  onPress: openInsights,
                  accessibilityLabel: 'See all insights',
                  testID: 'profile-insights-link',
                }
              : undefined
          }
          testID="profile-stats"
        >
          {stats.length === 0 ? (
            <Card padding="none">
              <EmptyState
                compact
                icon="shirt-outline"
                title="No pieces yet"
                body="Add what you own and the numbers fill in: what you wear, what you never do, and what is missing."
                action={{
                  label: 'Add a piece',
                  icon: 'add',
                  onPress: addPiece,
                  testID: 'profile-add-piece',
                }}
                testID="profile-stats-empty"
              />
            </Card>
          ) : (
            <>
              <Row gap="sm" align="stretch">
                {stats.map((stat) => (
                  <StatTile
                    key={stat.id}
                    value={stat.value}
                    label={stat.label}
                    caption={stat.caption ?? undefined}
                    onPress={openInsights}
                    testID={`profile-stat-${stat.id}`}
                  />
                ))}
              </Row>
              {insights.mostWorn.length === 0 ? (
                <Text variant="caption" tone="muted" testID="profile-stats-hint">
                  Log what you wear from Today or the planner, and this starts to show what earns its place.
                </Text>
              ) : null}
            </>
          )}
        </Section>

        <Section
          title="Your style"
          description="Outfits are picked with this in mind."
          testID="profile-style"
        >
          <Card padding="none">
            <ListRow
              title="How you dress"
              icon="body-outline"
              value={PRESENTATION_LABELS[profile.presentation]}
              onPress={() => edit('presentation')}
              testID="profile-row-presentation"
            />
            <Divider inset={ROW_INSET} />
            <ListRow
              title="Style words"
              subtitle={vibesSummary(profile.vibes)}
              icon="sparkles-outline"
              onPress={() => edit('vibes')}
              testID="profile-row-vibes"
            />
            <Divider inset={ROW_INSET} />
            <ListRow
              title="Goals"
              subtitle={goalsSummary(profile.goals)}
              icon="flag-outline"
              onPress={() => edit('goals')}
              testID="profile-row-goals"
            />
            <Divider inset={ROW_INSET} />
            <ListRow
              title="Fit"
              icon="resize-outline"
              value={FIT_LABELS[profile.fitPreference]}
              onPress={() => edit('fit')}
              testID="profile-row-fit"
            />
            <Divider inset={ROW_INSET} />
            <ListRow
              title="Colours you like"
              subtitle={colorsSummary(profile.likedColors)}
              icon="heart-outline"
              trailing={liked.length > 0 ? <SwatchDots colors={liked} max={4} /> : undefined}
              onPress={() => edit('liked')}
              testID="profile-row-liked"
            />
            <Divider inset={ROW_INSET} />
            <ListRow
              title="Colours you avoid"
              subtitle={colorsSummary(profile.avoidedColors)}
              icon="remove-circle-outline"
              trailing={avoided.length > 0 ? <SwatchDots colors={avoided} max={4} /> : undefined}
              onPress={() => edit('avoided')}
              testID="profile-row-avoided"
            />
            <Divider inset={ROW_INSET} />
            <ListRow
              title="Usual week"
              subtitle={weekSummary(profile.weekdayOccasions)}
              icon="calendar-outline"
              onPress={() => edit('week')}
              testID="profile-row-week"
            />
          </Card>
        </Section>

        <Section title="Your colours" testID="profile-colors">
          {colorProfile ? (
            <Card
              onPress={() => router.push(routes.colorAnalysis())}
              accessibilityLabel={`Your colour season: ${COLOR_SEASON_LABELS[colorProfile.season]}. Open the analysis`}
              testID="profile-color-card"
            >
              <View style={styles.season}>
                <View style={styles.seasonHead}>
                  <Text variant="overline" tone="muted">
                    Colour season
                  </Text>
                  <Text variant="title" testID="profile-color-season">
                    {COLOR_SEASON_LABELS[colorProfile.season]}
                  </Text>
                  <Text variant="caption" tone="muted" testID="profile-color-source">
                    {[colorProfileSourceLabel(colorProfile.source), analyzedAgo(colorProfile, today)]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
                <PaletteBand colors={colorProfile.palette} height={28} testID="profile-color-band" />
                <Text variant="caption" tone="muted">
                  Outfit picks lean towards these colours. Open it for the names, and what to keep away from
                  your face.
                </Text>
              </View>
            </Card>
          ) : (
            <Card testID="profile-color-invite">
              <View style={styles.invite}>
                <View style={styles.bands}>
                  {SAMPLE_BANDS.map((band, index) => (
                    <PaletteBand key={index} colors={band} height={10} />
                  ))}
                </View>
                <View style={styles.inviteText}>
                  <Text variant="subheading">Find the colours that suit you</Text>
                  <Text variant="body" tone="muted">
                    Six questions about your hair, eyes and skin give you a colour season and a palette.
                    Outfit picks then lean towards it.
                  </Text>
                </View>
                <View style={styles.start}>
                  <Button
                    label="Find my colours"
                    variant="secondary"
                    trailingIcon="arrow-forward"
                    onPress={() => router.push(routes.colorAnalysis())}
                    testID="profile-color-start"
                  />
                </View>
              </View>
            </Card>
          )}
        </Section>

        <Section title="More" testID="profile-more">
          <Card padding="none">
            <ListRow
              title="Insights"
              subtitle="What you wear, what you do not, and what is missing"
              icon="stats-chart-outline"
              onPress={openInsights}
              testID="profile-row-insights"
            />
            <Divider inset={ROW_INSET} />
            <ListRow
              title="Colour analysis"
              icon="color-palette-outline"
              value={colorProfileRowValue(colorProfile)}
              onPress={() => router.push(routes.colorAnalysis())}
              testID="profile-row-color"
            />
            <Divider inset={ROW_INSET} />
            <ListRow
              title="Settings"
              subtitle="Weather, reminder, AI server, your data"
              icon="settings-outline"
              onPress={() => router.push(routes.settings())}
              testID="profile-row-settings"
            />
          </Card>
          <View style={styles.foot}>
            <Text variant="caption" tone="muted" testID="profile-version">
              {`${APP_NAME} ${APP_VERSION}`}
            </Text>
          </View>
        </Section>
      </Screen>
      <ProfileEditSheet facet={facet} visible={editing} onClose={() => setEditing(false)} />
    </>
  );
}
