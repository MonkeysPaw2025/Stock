/**
 * The words and numbers on the profile screen, and the small rules of editing a style profile.
 * Pure: no React, no stores.
 */
import { colorName, normalizeHex } from '@/engine';
import type { WardrobeInsights } from '@/engine';
import { normalizeWeek, WEEKDAY_DISPLAY_ORDER, WORKDAYS } from '@/features/common/week';
import type { WeekdayIndex } from '@/features/common/week';
import type { ColorProfile, StyleProfile } from '@/shared/domain';
import {
  COLOR_SEASON_LABELS,
  GOAL_LABELS,
  OCCASION_INFO,
  PRESENTATION_LABELS,
  VIBE_LABELS,
} from '@/shared/taxonomy';
import type { Goal, Occasion, Vibe } from '@/shared/taxonomy';

/** Longest display name the profile stores (`StyleProfileSchema.displayName`). */
export const MAX_NAME_LENGTH = 40;
/** Most style words a profile holds. */
export const MAX_VIBES = 4;
/** Most liked or avoided colours a profile holds. */
export const MAX_PROFILE_COLORS = 8;

// ---------------------------------------------------------------------------------------------
// Name
// ---------------------------------------------------------------------------------------------

/**
 * A typed name as it is stored: trimmed, inner runs of white space collapsed, cut at the
 * profile's limit. An empty name is `null`, which reads as "no name".
 */
export function cleanDisplayName(text: string): string | null {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH).trim();
  return clean.length > 0 ? clean : null;
}

/** The letter shown in the round mark beside the name, or `null` when there is no name. */
export function monogram(name: string | null): string | null {
  const first = name ? Array.from(name.trim())[0] : undefined;
  if (first === undefined) return null;
  // A name that starts with a digit or a symbol has no initial worth drawing.
  return /\p{L}/u.test(first) ? first.toLocaleUpperCase() : null;
}

// ---------------------------------------------------------------------------------------------
// Row summaries
// ---------------------------------------------------------------------------------------------

/** What a row says when its part of the profile is empty. */
export const NOT_SET = 'Not set';

/** Joins labels the way a row value reads: the first as written, the rest in lower case. */
function joinLabels(labels: readonly string[]): string {
  return labels.map((label, index) => (index === 0 ? label : label.toLowerCase())).join(', ');
}

/**
 * The line under the name: the style words when there are any, otherwise how the user dresses.
 * "Both" on its own says nothing, so it is spelled out.
 */
export function profileTagline(profile: Pick<StyleProfile, 'presentation' | 'vibes'>): string {
  if (profile.vibes.length > 0) return joinLabels(profile.vibes.map((vibe) => VIBE_LABELS[vibe]));
  return profile.presentation === 'both'
    ? 'Menswear and womenswear'
    : PRESENTATION_LABELS[profile.presentation];
}

/** `"Minimal, classic"`, or "Not set". */
export function vibesSummary(vibes: readonly Vibe[]): string {
  return vibes.length === 0 ? NOT_SET : joinLabels(vibes.map((vibe) => VIBE_LABELS[vibe]));
}

/** One goal in its own words, several as the first and a count: `"Get dressed faster and 2 more"`. */
export function goalsSummary(goals: readonly Goal[]): string {
  const [first, ...rest] = goals;
  if (first === undefined) return NOT_SET;
  return rest.length === 0 ? GOAL_LABELS[first] : `${GOAL_LABELS[first]} and ${rest.length} more`;
}

/** A named colour as the profile shows it. */
export interface ProfileColor {
  hex: string;
  name: string;
}

/** Stored hex values with their names, in stored order. Anything that is not a colour is dropped. */
export function profileColors(hexes: readonly string[]): ProfileColor[] {
  const colors: ProfileColor[] = [];
  for (const value of hexes) {
    const hex = normalizeHex(value);
    if (hex === null || colors.some((color) => color.hex === hex)) continue;
    colors.push({ hex, name: colorName(hex) });
  }
  return colors;
}

/** `"Navy, olive and 2 more"`, or "Not set". At most `shown` names are spelled out. */
export function colorsSummary(hexes: readonly string[], shown = 3): string {
  const colors = profileColors(hexes);
  if (colors.length === 0) return NOT_SET;
  const named = joinLabels(colors.slice(0, shown).map((color) => color.name));
  const more = colors.length - shown;
  return more > 0 ? `${named} and ${more} more` : named;
}

/**
 * The profile patch for a new list of liked colours. A colour cannot be liked and avoided at
 * once: whatever is now liked leaves the avoided list.
 */
export function withLikedColors(
  profile: Pick<StyleProfile, 'likedColors' | 'avoidedColors'>,
  liked: readonly string[],
): Pick<StyleProfile, 'likedColors' | 'avoidedColors'> {
  const next = profileColors(liked)
    .map((color) => color.hex)
    .slice(0, MAX_PROFILE_COLORS);
  return {
    likedColors: next,
    avoidedColors: profileColors(profile.avoidedColors)
      .map((color) => color.hex)
      .filter((hex) => !next.includes(hex)),
  };
}

/** The mirror of {@link withLikedColors}: whatever is now avoided leaves the liked list. */
export function withAvoidedColors(
  profile: Pick<StyleProfile, 'likedColors' | 'avoidedColors'>,
  avoided: readonly string[],
): Pick<StyleProfile, 'likedColors' | 'avoidedColors'> {
  const next = profileColors(avoided)
    .map((color) => color.hex)
    .slice(0, MAX_PROFILE_COLORS);
  return {
    likedColors: profileColors(profile.likedColors)
      .map((color) => color.hex)
      .filter((hex) => !next.includes(hex)),
    avoidedColors: next,
  };
}

// ---------------------------------------------------------------------------------------------
// The usual week
// ---------------------------------------------------------------------------------------------

const DAY_SHORT: Record<WeekdayIndex, string> = {
  0: 'Sun',
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
};

/** The week with Monday to Friday all set to one occasion, as a new array. */
export function withWorkdays(week: readonly Occasion[], occasion: Occasion): Occasion[] {
  const next = normalizeWeek(week);
  for (const day of WORKDAYS) next[day] = occasion;
  return next;
}

/** True when Monday to Friday already share this occasion. */
export function workdaysAre(week: readonly Occasion[], occasion: Occasion): boolean {
  const normalized = normalizeWeek(week);
  return WORKDAYS.every((day) => normalized[day] === occasion);
}

/**
 * The week in one line, Monday first, runs of the same occasion folded together:
 * `"Work Mon to Fri · Everyday Sat, Sun"`. A week of one occasion reads `"Everyday all week"`.
 */
export function weekSummary(occasions: readonly Occasion[] | null | undefined): string {
  const week = normalizeWeek(occasions);
  const runs: { occasion: Occasion; days: WeekdayIndex[] }[] = [];
  for (const day of WEEKDAY_DISPLAY_ORDER) {
    const occasion = week[day] ?? 'everyday';
    const last = runs[runs.length - 1];
    if (last && last.occasion === occasion) last.days.push(day);
    else runs.push({ occasion, days: [day] });
  }
  if (runs.length === 1 && runs[0]) return `${OCCASION_INFO[runs[0].occasion].label} all week`;
  return runs
    .map(({ occasion, days }) => {
      const first = days[0];
      const last = days[days.length - 1];
      if (first === undefined || last === undefined) return '';
      const span =
        days.length === 1
          ? DAY_SHORT[first]
          : days.length === 2
            ? `${DAY_SHORT[first]}, ${DAY_SHORT[last]}`
            : `${DAY_SHORT[first]} to ${DAY_SHORT[last]}`;
      return `${OCCASION_INFO[occasion].label} ${span}`;
    })
    .join(' · ');
}

// ---------------------------------------------------------------------------------------------
// Colour profile
// ---------------------------------------------------------------------------------------------

/** Where a stored colour profile came from, in words. */
export function colorProfileSourceLabel(source: ColorProfile['source']): string {
  return source === 'ai' ? 'Read from a photo' : 'From the colour quiz';
}

/** The season of a stored colour profile, or the words for not having one. */
export function colorProfileRowValue(colorProfile: ColorProfile | null): string {
  return colorProfile ? COLOR_SEASON_LABELS[colorProfile.season] : 'Not done';
}

// ---------------------------------------------------------------------------------------------
// Headline numbers
// ---------------------------------------------------------------------------------------------

/** One figure at the top of the profile. */
export interface HeadlineStat {
  id: 'pieces' | 'wears' | 'unworn' | 'outfits';
  /** Formatted figure. */
  value: string;
  label: string;
  caption: string | null;
}

/** What {@link headlineStats} needs to know. */
export interface HeadlineInput {
  insights: Pick<
    WardrobeInsights,
    'activeItems' | 'totalItems' | 'wearsLast30Days' | 'neverWorn' | 'mostWorn'
  >;
  /** Saved outfits. */
  outfitCount: number;
}

/**
 * The few numbers the profile leads with. Wear figures only appear once something has been
 * logged as worn: before that, "never worn" would simply be the whole wardrobe, so saved outfits
 * stand in. An empty wardrobe has no numbers at all.
 */
export function headlineStats({ insights, outfitCount }: HeadlineInput): HeadlineStat[] {
  if (insights.activeItems === 0) return [];
  const archived = insights.totalItems - insights.activeItems;
  const pieces: HeadlineStat = {
    id: 'pieces',
    value: String(insights.activeItems),
    label: insights.activeItems === 1 ? 'Piece' : 'Pieces',
    caption: archived > 0 ? `${archived} archived` : null,
  };
  const outfits: HeadlineStat = {
    id: 'outfits',
    value: String(outfitCount),
    label: outfitCount === 1 ? 'Saved outfit' : 'Saved outfits',
    caption: null,
  };
  if (insights.mostWorn.length === 0) return [pieces, outfits];
  return [
    pieces,
    {
      id: 'wears',
      value: String(insights.wearsLast30Days),
      label: insights.wearsLast30Days === 1 ? 'Wear' : 'Wears',
      caption: 'Last 30 days',
    },
    {
      id: 'unworn',
      value: String(insights.neverWorn.length),
      label: 'Never worn',
      caption: insights.neverWorn.length === 0 ? 'Nothing idle' : `Of ${insights.activeItems}`,
    },
  ];
}
