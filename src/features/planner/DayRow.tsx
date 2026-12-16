import { Pressable, StyleSheet, View } from 'react-native';

import {
  describeOutfit,
  formatDayLong,
  formatTemperature,
  parseDayKey,
  WEEKDAY_SHORT_NAMES,
  weekdayOf,
} from '@/engine';
import { availabilityNote, occasionLabel, pressOpacity, useDayWeather } from '@/features/common';
import type { PressState } from '@/features/common';
import { useOutfit, useOutfitGarments, useProfileStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Icon, OutfitCollage, Text, WEATHER_LABELS, WeatherIcon } from '@/ui';

import { dayCaption } from './plannerLogic';
import type { DaySummary } from './plannerLogic';

/** Props for {@link DayRow}. */
export interface DayRowProps {
  summary: DaySummary;
  onPress: () => void;
  /** The row's test id is this followed by the date. Defaults to `planner-day`. */
  testIDPrefix?: string;
}

const THUMB = 52;
const NO_ITEMS: { itemIds: readonly string[] } = Object.freeze({ itemIds: [] });

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: 76,
      paddingVertical: theme.spacing.md,
      paddingHorizontal: theme.spacing.lg,
    },
    date: { width: 40, alignItems: 'center', gap: theme.spacing.xxs },
    number: {
      minWidth: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
    },
    today: { backgroundColor: theme.colors.accentSoft },
    body: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    text: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    status: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
    statusText: { flexShrink: 1 },
    weather: { alignItems: 'center', minWidth: 34, gap: 1 },
  }),
);

/**
 * One day of the week: the date, what is planned or what was worn, and the forecast when there
 * is one. A day ahead with nothing on it invites a plan; a day behind with nothing on it simply
 * says so.
 */
export function DayRow({ summary, onPress, testIDPrefix = 'planner-day' }: DayRowProps) {
  const styles = useStyles();
  const { date, kind, lead, planned, worn } = summary;
  const units = useProfileStore((state) => state.settings.units);
  const sky = useDayWeather(date);
  const log = worn[0] ?? null;
  const wornOutfit = useOutfit(log?.outfitId);
  const shownItems = lead === 'worn' && log ? log : lead === 'planned' && planned ? planned.outfit : NO_ITEMS;
  const garments = useOutfitGarments(shownItems);

  const isToday = kind === 'today';
  let name: string | null = null;
  let status = '';
  let caption = '';
  if (lead === 'worn' && log) {
    name =
      wornOutfit?.name ??
      (garments.length > 0
        ? describeOutfit(garments, { date, occasion: log.occasion ?? 'everyday', weather: null }).name
        : 'Outfit');
    status = summary.wornAsPlanned
      ? 'Worn as planned'
      : worn.length > 1
        ? `Worn, and ${worn.length - 1} more`
        : 'Worn';
    caption = dayCaption([log.occasion ? occasionLabel(log.occasion) : null, log.note]);
  } else if (lead === 'planned' && planned) {
    name = planned.outfit.name;
    status = 'Planned';
    caption = dayCaption([
      occasionLabel(planned.plan.occasion ?? planned.outfit.occasion, ''),
      availabilityNote(garments) ? 'A piece is not ready to wear' : planned.plan.note,
    ]);
  }

  const emptyText = kind === 'past' ? 'Nothing logged' : 'Nothing planned';
  const spoken = [
    isToday ? `Today, ${formatDayLong(date)}` : formatDayLong(date),
    name ? `${status}: ${name}` : emptyText,
    caption || null,
    sky && kind !== 'past'
      ? `${WEATHER_LABELS[sky.condition].toLowerCase()}, high ${formatTemperature(sky.highC, units)}`
      : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint="Opens the day"
      onPress={onPress}
      style={(press: PressState) => [styles.root, { opacity: pressOpacity(press) }]}
      testID={`${testIDPrefix}-${date}`}
    >
      <View style={styles.date}>
        <Text variant="overline" tone={isToday ? 'accent' : 'muted'} allowFontScaling={false}>
          {isToday ? 'Today' : WEEKDAY_SHORT_NAMES[weekdayOf(date)]}
        </Text>
        <View style={[styles.number, isToday && styles.today]}>
          <Text
            variant="subheading"
            tone={isToday ? 'accent' : kind === 'past' ? 'muted' : 'default'}
            allowFontScaling={false}
          >
            {parseDayKey(date).getDate()}
          </Text>
        </View>
      </View>

      <View style={styles.body}>
        {name !== null ? (
          <>
            <OutfitCollage garments={garments} width={THUMB} radius="sm" />
            <View style={styles.text}>
              <Text variant="bodyStrong" numberOfLines={2} testID={`${testIDPrefix}-${date}-name`}>
                {name}
              </Text>
              <View style={styles.status}>
                <Icon
                  name={lead === 'worn' ? 'checkmark-circle' : 'calendar-outline'}
                  size={14}
                  tone={lead === 'worn' ? 'success' : 'muted'}
                />
                <Text
                  variant="caption"
                  tone="muted"
                  numberOfLines={1}
                  style={styles.statusText}
                  testID={`${testIDPrefix}-${date}-status`}
                >
                  {caption ? `${status} · ${caption}` : status}
                </Text>
              </View>
            </View>
          </>
        ) : (
          <View style={styles.text}>
            <Text
              variant="body"
              tone={kind === 'past' ? 'faint' : 'muted'}
              testID={`${testIDPrefix}-${date}-status`}
            >
              {emptyText}
            </Text>
          </View>
        )}
      </View>

      {sky && kind !== 'past' ? (
        <View style={styles.weather}>
          <WeatherIcon condition={sky.condition} isDay size={18} tone="muted" decorative />
          <Text variant="caption" tone="muted" allowFontScaling={false}>
            {formatTemperature(sky.highC, units)}
          </Text>
        </View>
      ) : name === null && kind !== 'past' ? (
        <Icon name="add" size={20} tone="muted" />
      ) : null}
    </Pressable>
  );
}
