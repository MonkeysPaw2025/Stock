/**
 * Which icon and words stand for a weather condition. Pure, so it can be tested without loading
 * the icon font; `WeatherIcon` checks the names against the icon set's type.
 */
import type { WeatherCondition } from '@/shared/domain';

/** Short user-facing name of each condition. */
export const WEATHER_LABELS: Record<WeatherCondition, string> = {
  clear: 'Clear',
  partly_cloudy: 'Partly cloudy',
  cloudy: 'Cloudy',
  fog: 'Fog',
  drizzle: 'Drizzle',
  rain: 'Rain',
  snow: 'Snow',
  storm: 'Storm',
};

/** The Ionicons glyphs the weather display uses. */
export type WeatherGlyphName =
  | 'sunny-outline'
  | 'moon-outline'
  | 'partly-sunny-outline'
  | 'cloudy-night-outline'
  | 'cloud-outline'
  | 'reorder-three-outline'
  | 'water-outline'
  | 'rainy-outline'
  | 'snow-outline'
  | 'thunderstorm-outline';

/**
 * The glyph for a condition. Only clear and partly cloudy skies look different at night; the
 * rest read the same around the clock.
 */
export function weatherGlyphName(condition: WeatherCondition, isDay: boolean): WeatherGlyphName {
  switch (condition) {
    case 'clear':
      return isDay ? 'sunny-outline' : 'moon-outline';
    case 'partly_cloudy':
      return isDay ? 'partly-sunny-outline' : 'cloudy-night-outline';
    case 'cloudy':
      return 'cloud-outline';
    case 'fog':
      // Ionicons has no fog glyph; three soft bars read as mist.
      return 'reorder-three-outline';
    case 'drizzle':
      return 'water-outline';
    case 'rain':
      return 'rainy-outline';
    case 'snow':
      return 'snow-outline';
    case 'storm':
      return 'thunderstorm-outline';
  }
}

/** Words for a screen reader: the condition, and "night" when that changes the picture. */
export function weatherDescription(condition: WeatherCondition, isDay: boolean): string {
  const label = WEATHER_LABELS[condition];
  return !isDay && (condition === 'clear' || condition === 'partly_cloudy') ? `${label}, night` : label;
}
