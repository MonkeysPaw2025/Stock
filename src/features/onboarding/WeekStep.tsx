import { useState } from 'react';
import { View } from 'react-native';

import { WEEKDAY_NAMES } from '@/engine';
import { normalizeWeek, OccasionPicker, setWeekdayOccasion, WEEKDAY_DISPLAY_ORDER } from '@/features/common';
import type { WeekdayIndex } from '@/features/common';
import type { Occasion } from '@/shared/taxonomy';
import { useProfileStore } from '@/state';
import { useTheme } from '@/theme';
import { Card, ChipGroup, Divider, ListRow, Sheet, Text } from '@/ui';
import type { ChipOption } from '@/ui';

import { StepIntro } from './StepIntro';
import { matchWeekPreset, WEEK_PRESETS, weekdayOccasionLabel, weekForPreset } from './weekPlan';
import type { WeekPresetId } from './weekPlan';

const PRESET_OPTIONS: readonly ChipOption<WeekPresetId>[] = WEEK_PRESETS.map((preset) => ({
  value: preset.id,
  label: preset.label,
  testID: `onboarding-week-preset-${preset.id}`,
}));

/**
 * Step 3: the usual week. A ready-made week is already selected, so "Continue" is enough; a
 * different one is one tap, and any single day can be changed from its row.
 */
export function WeekStep() {
  const theme = useTheme();
  const stored = useProfileStore((state) => state.profile.weekdayOccasions);
  const week = normalizeWeek(stored);
  const preset = matchWeekPreset(week);
  // The day stays set while the sheet closes, so its title does not change on the way out.
  const [editing, setEditing] = useState<WeekdayIndex>(1);
  const [sheetOpen, setSheetOpen] = useState(false);

  const save = (next: Occasion[]): void =>
    useProfileStore.getState().updateProfile({ weekdayOccasions: next });
  const presetHint = WEEK_PRESETS.find((entry) => entry.id === preset)?.hint ?? 'Your own week';

  return (
    <>
      <View style={{ gap: theme.spacing.xl }} testID="onboarding-step-week">
        <StepIntro
          title="Your usual week"
          body="What each day normally calls for. Today starts from this, and any single day can still be changed when it comes."
          testID="onboarding-step-title"
        />
        <View style={{ gap: theme.spacing.sm }}>
          <ChipGroup
            options={PRESET_OPTIONS}
            value={preset}
            onChange={(next) => {
              if (next !== null) save(weekForPreset(next));
            }}
            accessibilityLabel="Ready-made weeks"
            testID="onboarding-week-presets"
          />
          <Text variant="caption" tone="muted" testID="onboarding-week-summary">
            {presetHint}
          </Text>
        </View>
        <Card padding="none" testID="onboarding-week-days">
          {WEEKDAY_DISPLAY_ORDER.map((weekday, index) => (
            <View key={weekday}>
              {index > 0 ? <Divider inset="lg" /> : null}
              <ListRow
                title={WEEKDAY_NAMES[weekday]}
                value={weekdayOccasionLabel(week, weekday)}
                onPress={() => {
                  setEditing(weekday);
                  setSheetOpen(true);
                }}
                accessibilityLabel={`${WEEKDAY_NAMES[weekday]}: ${weekdayOccasionLabel(week, weekday)}. Change`}
                testID={`onboarding-week-day-${weekday}`}
              />
            </View>
          ))}
        </Card>
      </View>
      <Sheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={`${WEEKDAY_NAMES[editing]}s`}
        description="What this day usually calls for"
        testID="onboarding-week-sheet"
      >
        <OccasionPicker
          value={week[editing] ?? null}
          onChange={(occasion) => {
            save(setWeekdayOccasion(week, editing, occasion));
            setSheetOpen(false);
          }}
          layout="wrap"
          showHint
          testID="onboarding-week-occasion"
        />
      </Sheet>
    </>
  );
}
