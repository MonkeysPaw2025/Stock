import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import {
  addDays,
  formatDayLong,
  formatTemperature,
  parseDayKey,
  WEEKDAY_SHORT_NAMES,
  weekdayOf,
} from '@/engine';
import type { DayKey, Weather } from '@/shared/domain';
import { useProfileStore, useSessionStore, useWardrobeStore } from '@/state';
import { createThemedStyles, useTheme } from '@/theme';
import type { SpacingKey } from '@/theme';
import { Text, WEATHER_LABELS, WeatherIcon } from '@/ui';

import { weatherForDay } from './context';
import { checkedProps, pressOpacity, spaceKey } from './pressable';
import type { PressState } from './pressable';
import { useToday } from './useDayContext';

/** Props for {@link DayPicker}. */
export interface DayPickerProps {
  /** The selected day, or `null` for none. */
  value: DayKey | null;
  onChange: (date: DayKey) => void;
  /** The first day offered. Defaults to today. */
  from?: DayKey;
  /** How many days are offered, starting at `from`. Defaults to 7, at most 31. */
  days?: number;
  /** Mark days that already have a plan with a dot. Defaults to `true`. */
  showPlans?: boolean;
  /**
   * Lets the strip run to the screen edge by cancelling this much parent padding (pass the
   * padding of the surrounding screen or sheet, usually `lg` or `xl`).
   */
  bleed?: SpacingKey;
  /** Names the group for screen readers. Defaults to "Day". */
  accessibilityLabel?: string;
  testID?: string;
}

const CELL_WIDTH = 58;
/** With a forecast line, and without one when no day in the strip has a forecast. */
const CELL_HEIGHT = 92;
const CELL_HEIGHT_PLAIN = 66;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    scroll: { flexGrow: 0 },
    content: { gap: theme.spacing.sm, paddingVertical: theme.spacing.xxs },
    cell: {
      width: CELL_WIDTH,
      height: CELL_HEIGHT,
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: theme.spacing.sm,
      paddingBottom: theme.spacing.sm,
      borderRadius: theme.radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    plain: { height: CELL_HEIGHT_PLAIN },
    selected: {
      borderColor: theme.colors.accent,
      borderWidth: 1.5,
      backgroundColor: theme.colors.accentSoft,
    },
    top: { alignItems: 'center' },
    weather: { alignItems: 'center', gap: 1, minHeight: 34, justifyContent: 'flex-end' },
    dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: theme.colors.accent },
    noDot: { width: 5, height: 5 },
  }),
);

/**
 * A strip of the coming days to pick one from, each with its forecast when it is known and a
 * dot when it already has a plan. Scrolls sideways; behaves as a radio group.
 *
 * Days without a forecast (weather off, or past its reach) simply show no weather: the picker
 * never invents one.
 */
export function DayPicker({
  value,
  onChange,
  from,
  days = 7,
  showPlans = true,
  bleed,
  accessibilityLabel = 'Day',
  testID = 'day-picker',
}: DayPickerProps) {
  const styles = useStyles();
  const theme = useTheme();
  const today = useToday();
  const start = from ?? today;
  const count = Math.min(31, Math.max(1, Math.round(days)));
  const weather = useSessionStore((state) => state.weather);
  const forecast = useSessionStore((state) => state.forecast);
  const units = useProfileStore((state) => state.settings.units);
  const plans = useWardrobeStore((state) => state.plans);
  const edge = bleed === undefined ? 0 : theme.spacing[bleed];

  const cells = Array.from({ length: count }, (_, index) => {
    const date = addDays(start, index);
    const sky: Weather | null = weatherForDay(date, today, { weather, forecast });
    const planned = showPlans && plans.some((plan) => plan.date === date);
    return { date, sky, planned };
  });
  // No forecast anywhere (weather off, or still loading): the cells do not keep an empty line for it.
  const showWeather = cells.some((cell) => cell.sky !== null);

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      style={[styles.scroll, { marginHorizontal: -edge }]}
      contentContainerStyle={[styles.content, { paddingHorizontal: edge }]}
      keyboardShouldPersistTaps="handled"
      testID={testID}
    >
      {cells.map(({ date, sky, planned }) => {
        const isSelected = date === value;
        const isToday = date === today;
        const spoken = [
          isToday ? `Today, ${formatDayLong(date)}` : formatDayLong(date),
          sky
            ? `${WEATHER_LABELS[sky.condition].toLowerCase()}, high ${formatTemperature(sky.highC, units)}, low ${formatTemperature(sky.lowC, units)}`
            : null,
          planned ? 'has a plan' : null,
        ]
          .filter(Boolean)
          .join(', ');
        const press = (): void => onChange(date);
        return (
          <Pressable
            key={date}
            accessibilityRole="radio"
            accessibilityLabel={spoken}
            {...checkedProps(isSelected)}
            {...spaceKey(press)}
            onPress={press}
            style={(state: PressState) => [
              styles.cell,
              !showWeather && styles.plain,
              isSelected && styles.selected,
              { opacity: pressOpacity(state) },
            ]}
            testID={`${testID}-${date}`}
          >
            <View style={styles.top}>
              <Text variant="overline" tone={isSelected ? 'accent' : 'muted'} allowFontScaling={false}>
                {isToday ? 'Today' : WEEKDAY_SHORT_NAMES[weekdayOf(date)]}
              </Text>
              <Text variant="subheading" allowFontScaling={false}>
                {parseDayKey(date).getDate()}
              </Text>
            </View>
            {showWeather ? (
              <View style={styles.weather}>
                {sky ? (
                  <>
                    <WeatherIcon condition={sky.condition} isDay size={16} tone="muted" decorative />
                    <Text variant="caption" tone="muted" allowFontScaling={false}>
                      {formatTemperature(sky.highC, units)}
                    </Text>
                  </>
                ) : null}
              </View>
            ) : null}
            <View style={planned ? styles.dot : styles.noDot} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
