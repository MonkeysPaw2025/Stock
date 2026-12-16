import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { formatDayRelative, formatTemperature, needsRainProtection } from '@/engine';
import { routes } from '@/routes';
import type { DayKey, Weather } from '@/shared/domain';
import { useProfileStore, useSessionStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Button, Icon, Skeleton, Text, WEATHER_LABELS, WeatherIcon } from '@/ui';
import type { IconName } from '@/ui';

import { useDayWeather, useToday } from './useDayContext';

/** Props for {@link WeatherSummary}. */
export interface WeatherSummaryProps {
  /** The day to describe. Defaults to today. */
  date?: DayKey;
  /**
   * `card` (default) is a panel with the temperature, the sky, the range and the place. `inline`
   * is one line, for a header or a sheet.
   */
  variant?: 'card' | 'inline';
  /** Offer "Turn on" and "Try again". Defaults to `true`. Turn it off where a tap must not navigate (inside a sheet). */
  actions?: boolean;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      paddingVertical: theme.spacing.md,
      paddingHorizontal: theme.spacing.lg,
      borderRadius: theme.radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
      minHeight: 76,
    },
    glyph: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    text: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    cardTop: { alignItems: 'flex-start' },
    textWithAction: { paddingTop: theme.spacing.xxs },
    actionBelow: { alignSelf: 'flex-start', marginTop: theme.spacing.sm },
    headline: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: theme.spacing.sm },
    inline: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: 24 },
    inlineText: { flexShrink: 1, minWidth: 0 },
  }),
);

/** The second line: the range, the chance of rain or snow when it matters, and the place. */
function detailLine(weather: Weather, units: 'metric' | 'imperial', showFeelsLike: boolean): string {
  const parts: string[] = [];
  if (showFeelsLike && Math.round(weather.feelsLikeC) !== Math.round(weather.temperatureC)) {
    parts.push(`Feels like ${formatTemperature(weather.feelsLikeC, units)}`);
  }
  parts.push(
    `High ${formatTemperature(weather.highC, units)}, low ${formatTemperature(weather.lowC, units)}`,
  );
  if (needsRainProtection(weather) || weather.precipitationProbability >= 30) {
    // A chance of precipitation on a snow day is a chance of snow.
    const falling = weather.condition === 'snow' ? 'snow' : 'rain';
    parts.push(`${Math.round(weather.precipitationProbability)}% ${falling}`);
  }
  if (weather.locationName) parts.push(weather.locationName);
  return parts.join(' · ');
}

/** What the screen reader says for a day with weather. */
function spoken(weather: Weather, units: 'metric' | 'imperial', day: string, live: boolean): string {
  const sky = WEATHER_LABELS[weather.condition].toLowerCase();
  const now = live ? `${formatTemperature(weather.temperatureC, units)} now, ` : '';
  return `${day}: ${now}${sky}, high ${formatTemperature(weather.highC, units)}, low ${formatTemperature(weather.lowC, units)}`;
}

/**
 * The weather for a day, in the user's units, with every state it can be in:
 *
 * - known: temperature, sky, range, chance of rain when it matters, place;
 * - weather turned off: says so and offers the weather settings;
 * - loading with nothing to show yet: a skeleton;
 * - failed: the reason and "Try again";
 * - a day past the forecast: says there is no forecast for that day yet.
 *
 * While a refresh runs, the last known weather stays on screen. Outfits are still picked without
 * weather (the engine assumes a mild, dry day), and the copy says so.
 */
export function WeatherSummary({
  date,
  variant = 'card',
  actions = true,
  testID = 'weather-summary',
}: WeatherSummaryProps) {
  const styles = useStyles();
  const router = useRouter();
  const today = useToday();
  const day = date ?? today;
  const weather = useDayWeather(day);
  /** For today, the live reading: its temperature is "now" rather than the day's average. */
  const current = useSessionStore((state) => state.weather);
  const status = useSessionStore((state) => state.weatherStatus);
  const error = useSessionStore((state) => state.weatherError);
  const units = useProfileStore((state) => state.settings.units);

  const isToday = day === today;
  const shown = isToday ? (current ?? weather) : weather;
  const live = isToday && current !== null;
  const dayLabel = formatDayRelative(day, today);

  const retry = (): void => {
    void useSessionStore.getState().refreshWeather({ force: true });
  };
  const openSettings = (): void => router.push(routes.settings('weather'));

  // --- One line ---------------------------------------------------------------------------------
  if (variant === 'inline') {
    if (shown) {
      const temperature = live
        ? formatTemperature(shown.temperatureC, units)
        : `${formatTemperature(shown.highC, units)} / ${formatTemperature(shown.lowC, units)}`;
      return (
        <View
          accessible
          accessibilityLabel={spoken(shown, units, dayLabel, live)}
          style={styles.inline}
          testID={testID}
        >
          <WeatherIcon
            condition={shown.condition}
            isDay={live ? shown.isDay : true}
            size={18}
            tone="muted"
            decorative
          />
          <Text variant="label" tone="muted" numberOfLines={1} style={styles.inlineText}>
            {`${temperature} · ${WEATHER_LABELS[shown.condition]}`}
          </Text>
        </View>
      );
    }
    const quiet: { icon: IconName; text: string } =
      status === 'off'
        ? { icon: 'cloud-offline-outline', text: 'Weather is off' }
        : status === 'error'
          ? { icon: 'alert-circle-outline', text: 'Weather unavailable' }
          : status === 'loading' || status === 'idle'
            ? { icon: 'cloud-outline', text: 'Loading weather' }
            : { icon: 'cloud-outline', text: 'No forecast yet' };
    return (
      <View style={styles.inline} testID={testID}>
        <Icon name={quiet.icon} size={18} tone="muted" />
        <Text variant="label" tone="muted" numberOfLines={1} style={styles.inlineText}>
          {quiet.text}
        </Text>
      </View>
    );
  }

  // --- Card -------------------------------------------------------------------------------------
  if (shown) {
    return (
      <View
        accessible
        accessibilityLabel={spoken(shown, units, dayLabel, live)}
        style={styles.card}
        testID={testID}
      >
        <View style={styles.glyph}>
          <WeatherIcon condition={shown.condition} isDay={live ? shown.isDay : true} size={24} decorative />
        </View>
        <View style={styles.text}>
          <View style={styles.headline}>
            <Text variant="heading" testID={`${testID}-temperature`}>
              {live
                ? formatTemperature(shown.temperatureC, units)
                : `${formatTemperature(shown.highC, units)} / ${formatTemperature(shown.lowC, units)}`}
            </Text>
            <Text variant="bodyStrong">{WEATHER_LABELS[shown.condition]}</Text>
          </View>
          <Text variant="caption" tone="muted">
            {live
              ? detailLine(shown, units, true)
              : [dayLabel, ...(shown.locationName ? [shown.locationName] : [])].join(' · ')}
          </Text>
        </View>
      </View>
    );
  }

  if (status === 'loading' || status === 'idle') {
    return (
      <View
        accessible
        accessibilityLabel="Loading the weather"
        role="status"
        style={styles.card}
        testID={`${testID}-loading`}
      >
        <Skeleton width={44} height={44} radius={22} />
        <View style={styles.text}>
          <Skeleton width="45%" height={20} />
          <Skeleton width="70%" height={14} />
        </View>
      </View>
    );
  }

  const empty: {
    icon: IconName;
    title: string;
    body: string;
    action: { label: string; onPress: () => void } | null;
    id: string;
  } =
    status === 'off'
      ? {
          icon: 'cloud-offline-outline',
          title: 'Weather is off',
          body: 'Assuming a mild, dry day.',
          action: { label: 'Turn on', onPress: openSettings },
          id: 'off',
        }
      : status === 'error'
        ? {
            icon: 'alert-circle-outline',
            title: 'Weather unavailable',
            body: error ?? 'The weather could not be loaded.',
            action: { label: 'Try again', onPress: retry },
            id: 'error',
          }
        : {
            icon: 'calendar-outline',
            title: 'No forecast for this day yet',
            body: 'Forecasts reach about a week ahead. Assuming a mild, dry day.',
            action: null,
            id: 'none',
          };

  const action =
    actions && empty.action ? (
      <Button
        label={empty.action.label}
        variant="secondary"
        size="sm"
        onPress={empty.action.onPress}
        testID={`${testID}-action`}
      />
    ) : null;
  // A short line leaves room for the action beside it; an error message can run to three lines
  // and gets the action underneath instead.
  const actionBelow = status === 'error';

  return (
    <View role="status" style={[styles.card, actionBelow && styles.cardTop]} testID={`${testID}-${empty.id}`}>
      <View style={styles.glyph}>
        <Icon name={empty.icon} size={22} tone="muted" />
      </View>
      <View style={[styles.text, actionBelow && styles.textWithAction]}>
        <Text variant="bodyStrong">{empty.title}</Text>
        <Text variant="caption" tone="muted">
          {empty.body}
        </Text>
        {actionBelow && action ? <View style={styles.actionBelow}>{action}</View> : null}
      </View>
      {actionBelow ? null : action}
    </View>
  );
}
