/**
 * What the Today screen leads with, and the small facts around it. Pure: the screen binds these
 * to the stores and the clock.
 */
import { weatherPhrase } from '@/engine';
import type { DayKey, Garment, Outfit, OutfitContext, PlanEntry, WearLog } from '@/shared/domain';
import { OCCASION_INFO, OCCASIONS } from '@/shared/taxonomy';
import type { Occasion } from '@/shared/taxonomy';

/**
 * The one thing the screen answers "what do I wear" with:
 * - `worn`: something is already logged for today. Show that, newest first, and stop suggesting.
 * - `planned`: the planner has an outfit for today. Lead with it.
 * - `picks`: nothing decided yet, and the wardrobe can make outfits. Show today's picks.
 * - `empty`: the wardrobe cannot make an outfit yet. Say what is missing.
 */
export type TodayLead =
  | { kind: 'worn'; logs: readonly WearLog[] }
  | { kind: 'planned'; plan: PlanEntry; outfit: Outfit }
  | { kind: 'picks' }
  | { kind: 'empty' };

/** What {@link resolveTodayLead} decides from. */
export interface TodayLeadInput {
  today: DayKey;
  wearLogs: readonly WearLog[];
  plans: readonly PlanEntry[];
  outfits: readonly Outfit[];
  garments: readonly Garment[];
  /** Whether the engine has at least one outfit for today's context. */
  hasPicks: boolean;
}

/**
 * Decides the lead. Logged beats planned beats picked: once the user has said what they wore,
 * the screen confirms it instead of suggesting more.
 *
 * A plan only leads while its outfit still exists and at least one of its pieces is still in
 * the wardrobe. A wear log counts as soon as it names one piece that is still there.
 */
export function resolveTodayLead(input: TodayLeadInput): TodayLead {
  const owned = new Set(input.garments.map((garment) => garment.id));
  const stillThere = (itemIds: readonly string[]): boolean => itemIds.some((id) => owned.has(id));

  const logs = input.wearLogs
    .filter((log) => log.date === input.today && stillThere(log.itemIds))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  if (logs.length > 0) return { kind: 'worn', logs };

  const plan = input.plans.find((entry) => entry.date === input.today);
  if (plan) {
    const outfit = input.outfits.find((entry) => entry.id === plan.outfitId);
    if (outfit && stillThere(outfit.itemIds)) return { kind: 'planned', plan, outfit };
  }

  return input.hasPicks ? { kind: 'picks' } : { kind: 'empty' };
}

/** The longest name a greeting carries. A longer one would push the greeting past two lines. */
export const MAX_GREETING_NAME = 18;

/**
 * The name as the greeting uses it: the whole name when it is short, the first word of a long
 * one ("Alexandria" for "Alexandria Montgomery-Fitzgerald"), and nothing when even that is long.
 */
export function greetingName(name: string | null | undefined): string | null {
  const trimmed = name?.trim().replace(/\s+/g, ' ') ?? '';
  if (trimmed.length === 0) return null;
  if (trimmed.length <= MAX_GREETING_NAME) return trimmed;
  const first = trimmed.split(' ')[0] ?? '';
  return first.length > 0 && first.length <= MAX_GREETING_NAME ? first : null;
}

/** "Good morning", "Good afternoon" or "Good evening" for an hour of the day (0 to 23), with the name when there is one. */
export function greetingFor(hour: number, name: string | null | undefined): string {
  const safeHour = Number.isFinite(hour) ? ((Math.floor(hour) % 24) + 24) % 24 : 12;
  const greeting =
    safeHour >= 5 && safeHour < 12
      ? 'Good morning'
      : safeHour >= 12 && safeHour < 18
        ? 'Good afternoon'
        : 'Good evening';
  const shown = greetingName(name);
  return shown ? `${greeting}, ${shown}` : greeting;
}

/**
 * The occasions in the order the picker shows them: the day's own occasion first, so the
 * current plan is always in view, then the rest in their usual order. Ordered by the day's
 * default rather than by the selection, so tapping a chip never moves it.
 */
export function occasionsForToday(defaultOccasion: Occasion): Occasion[] {
  return [defaultOccasion, ...OCCASIONS.filter((occasion) => occasion !== defaultOccasion)];
}

/**
 * One line saying what the picks were chosen for: "For work, cold and rainy", or "For work"
 * when there is no forecast. The engine's weather words come in several shapes ("cold and
 * rainy", "freezing with snow", "warm with some cloud"), so they follow a comma rather than
 * being fitted into a sentence.
 */
export function picksCaption(context: Pick<OutfitContext, 'occasion' | 'weather'>): string {
  const occasion = OCCASION_INFO[context.occasion].label.toLowerCase();
  const sky = weatherPhrase(context.weather);
  return sky ? `For ${occasion}, ${sky}` : `For ${occasion}`;
}

/** What the empty state can offer, from what the wardrobe holds. */
export interface EmptyWardrobeHelp {
  /** Nothing has been added at all (archived pieces aside). */
  isEmpty: boolean;
  /** The sample pieces are not loaded, so loading them is an option. */
  canLoadSamples: boolean;
  /** Pieces in the laundry: marking one as clean may be all it takes. */
  laundryCount: number;
}

/** See {@link EmptyWardrobeHelp}. */
export function emptyWardrobeHelp(garments: readonly Garment[]): EmptyWardrobeHelp {
  const active = garments.filter((garment) => !garment.archived);
  return {
    isEmpty: active.length === 0,
    canLoadSamples: !garments.some((garment) => garment.source === 'demo'),
    laundryCount: active.filter((garment) => garment.inLaundry).length,
  };
}

/** A missing-piece sentence from the engine as a full sentence: ends with a full stop exactly once. */
export function asSentence(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) return '';
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}
