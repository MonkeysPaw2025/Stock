/**
 * Weather sub-score: total warmth against the temperature, rain and snow handling, obvious
 * hot-day and cold-day mistakes, and season tags. Internal to the engine.
 */
import type { Garment } from '@/shared/domain';
import type { Season } from '@/shared/taxonomy';

import { clamp, interpolate } from './math';
import { piecesIn, type Piece } from './pieces';
import { addNote, type NoteSink, type ScoringEnv } from './scoreTypes';
import type { Slot } from './slots';
import { nameInSentence, shortName, theName, upperFirst, verb } from './text';
import type { TemperatureBand } from './weather';

/** Weather sub-score when there is no forecast: neither good nor bad. */
export const NEUTRAL_WEATHER_SCORE = 70;

/** How much one warmth level in each slot adds to the outfit's warmth index. */
const WARMTH_WEIGHT: Record<Slot, number> = {
  top: 1,
  midlayer: 1,
  outerwear: 1.2,
  onepiece: 1.6,
  bottom: 0.8,
  shoes: 0.3,
  accessory: 0,
};

/** Accessories that add real warmth. Each counts 0.3 per warmth level. */
const WARM_ACCESSORIES: ReadonlySet<string> = new Set(['scarf', 'gloves', 'beanie']);
const WARM_ACCESSORY_WEIGHT = 0.3;

/**
 * Ideal warmth index by feels-like temperature (degrees Celsius), interpolated between anchors.
 * For scale: tee, shorts and sandals is about 2; shirt, jeans and sneakers is 5; a sweater, jeans
 * and boots is 7.6; add a wool coat for 13.6; a turtleneck, sweater, wool trousers, parka, boots
 * and scarf is about 18.
 */
const IDEAL_WARMTH_CURVE: readonly (readonly [number, number])[] = [
  [-10, 19],
  [0, 16],
  [5, 13.5],
  [10, 11],
  [15, 7.6],
  [20, 5.2],
  [25, 3.8],
  [30, 2.6],
  [35, 2.2],
];

/** Season tags that make sense in each temperature band, whatever the calendar says. */
const SEASONS_BY_BAND: Record<TemperatureBand, readonly Season[]> = {
  freezing: ['winter'],
  cold: ['winter', 'autumn'],
  cool: ['autumn', 'spring', 'winter'],
  mild: ['spring', 'autumn'],
  warm: ['summer', 'spring'],
  hot: ['summer'],
};

/** The outfit's total warmth: each piece's warmth level times its slot weight. */
export function warmthIndex(pieces: readonly Piece[]): number {
  let total = 0;
  for (const piece of pieces) {
    const weight =
      piece.slot === 'accessory'
        ? WARM_ACCESSORIES.has(piece.garment.subcategory)
          ? WARM_ACCESSORY_WEIGHT
          : 0
        : WARMTH_WEIGHT[piece.slot];
    total += piece.garment.warmth * weight;
  }
  return total;
}

/** The warmth index that suits a feels-like temperature. */
export function idealWarmth(feelsLikeC: number): number {
  return interpolate(IDEAL_WARMTH_CURVE, feelsLikeC);
}

/**
 * How far the warmth index may sit from the ideal before points are lost. The range is wider on
 * the warm side: an extra layer can come off, a missing one cannot be added.
 */
export function warmthTolerance(ideal: number): { under: number; over: number } {
  return { under: Math.max(1.2, 0.2 * ideal), over: Math.max(1, 0.35 * ideal) };
}

/** Points lost per warmth unit below the ideal range, and the most that can be lost that way. */
const UNDERDRESSED_RATE = 13;
const UNDERDRESSED_MAX = 60;
/** Points lost per warmth unit above the ideal range, and the most that can be lost that way. */
const OVERDRESSED_RATE = 9;
const OVERDRESSED_MAX = 50;
/** Extra points lost for having no outer layer at all, by band. */
const NO_OUTER_PENALTY = { freezing: 22, cold: 16 } as const;
/**
 * On a freezing day the outer layers need this much warmth between them (a coat or parka, or a
 * blazer under a shell). A blazer or a thin shell on its own is not a winter coat, however many
 * layers go under it.
 */
const FREEZING_OUTER_WARMTH = 4;
/** Points lost when the outer layers fall short of {@link FREEZING_OUTER_WARMTH} on a freezing day. */
const LIGHT_OUTER_PENALTY = 14;
/** Points lost in the wet for an outer layer that is not waterproof. */
const UNPROOFED_OUTER_PENALTY = 14;
/** The same for a warm coat in freezing snow, which copes far better than it would in rain. */
const UNPROOFED_COAT_IN_SNOW_PENALTY = 6;
/**
 * Points lost for each piece that leaves legs or feet bare (shorts, a summer-weight dress or skirt,
 * sandals), by feels-like temperature in degrees Celsius, interpolated between anchors. Nothing is
 * lost from 15 degrees up. Warm layers elsewhere do not make up for bare legs.
 */
const EXPOSED_PENALTY_CURVE: readonly (readonly [number, number])[] = [
  [0, 70],
  [5, 45],
  [9, 22],
  [12, 10],
  [15, 0],
];

/** Points one bare-legged or open-toed piece costs at a feels-like temperature. */
export function exposedPenalty(feelsLikeC: number): number {
  return interpolate(EXPOSED_PENALTY_CURVE, feelsLikeC);
}
/** Points lost for a scarf, gloves or beanie of real warmth when it is hot, or warm. */
const WARM_ACCESSORY_PENALTY = { hot: 10, warm: 6 } as const;
/** Warmth notes are only worth showing once this many points are at stake. */
const WARMTH_NOTE_THRESHOLD = 4;

/** Whether a garment's season tags fit the temperature band. */
export function inSeasonForBand(garment: Pick<Garment, 'seasons'>, band: TemperatureBand): boolean {
  const wanted = SEASONS_BY_BAND[band];
  return garment.seasons.some((season) => wanted.includes(season));
}

const isOpenShoe = (piece: Piece): boolean => piece.garment.subcategory === 'sandals';
const isBareLegs = (piece: Piece): boolean =>
  (piece.slot === 'bottom' || piece.slot === 'onepiece') && piece.garment.warmth <= 1;

/** Whether a piece leaves legs or feet bare: shorts, a summer-weight skirt or dress, sandals. */
export function leavesExposed(piece: Piece): boolean {
  return isBareLegs(piece) || isOpenShoe(piece);
}
const isHeavyKnit = (piece: Piece): boolean => piece.slot === 'midlayer' && piece.garment.warmth >= 3;

/**
 * Weather sub-score, 0 to 100. Without a forecast it is always {@link NEUTRAL_WEATHER_SCORE}.
 *
 * - Warmth: 13 points per unit the warmth index falls below the ideal range for the temperature
 *   (up to 60), 9 per unit above it (up to 50). The range is wider on the warm side.
 * - Cold and freezing: no outer layer costs 16 (cold) or 22 (freezing). On a freezing day outer
 *   layers that are all light (a blazer or a thin shell with no coat) cost 14. Bare legs or open
 *   shoes (shorts, a summer-weight dress, sandals) cost 70 each at freezing point, 45 at 5 C, 22 at
 *   9 C and 10 at 12 C, falling to nothing at 15 C: layers elsewhere do not make up for them.
 * - Hot: each outer layer costs 16 and each heavy knit 12, warm boots 6, a warm scarf, gloves or
 *   beanie 10. Warm: a heavy coat costs 12, a heavy knit 8, a warm scarf, gloves or beanie 6. A
 *   light waterproof shell in the rain is exempt.
 * - Wet: a waterproof outer layer gains 6; a non-waterproof one costs 14 (6 for a warm coat in
 *   freezing snow); none at all costs 20.
 *   Suede or sandals cost 12, canvas shoes 8, a suede outer layer 8; waterproof shoes or leather
 *   boots gain 3. Low shoes in snow cost 5.
 * - Season tags: each remaining piece tagged only for seasons that do not fit the temperature
 *   costs 8, up to 24.
 */
export function scoreWeather(pieces: readonly Piece[], env: ScoringEnv, notes: NoteSink): number {
  const { weather } = env.context;
  const { conditions } = env;
  if (!weather || !conditions.hasWeather) return NEUTRAL_WEATHER_SCORE;
  if (pieces.length === 0) return 0;

  const { band, wet, snowy } = conditions;
  const day = env.indoors ? 'a day indoors' : `a ${band} day`;
  const outerwear = piecesIn(pieces, 'outerwear');
  const midlayers = piecesIn(pieces, 'midlayer');
  const shoes = piecesIn(pieces, 'shoes');
  const flagged = new Set<Piece>();
  let score = 100;

  // Warmth against the temperature.
  const index = warmthIndex(pieces);
  const ideal = idealWarmth(weather.feelsLikeC);
  const tolerance = warmthTolerance(ideal);
  const coldBand = band === 'freezing' || band === 'cold';
  const noOuterPenalty =
    outerwear.length === 0 && (band === 'freezing' || band === 'cold') ? NO_OUTER_PENALTY[band] : 0;
  let outerWarmth = 0;
  for (const piece of outerwear) outerWarmth += piece.garment.warmth;
  const lightOuter = band === 'freezing' && outerwear.length > 0 && outerWarmth < FREEZING_OUTER_WARMTH;
  const shortfall = ideal - tolerance.under - index;
  const excess = index - ideal - tolerance.over;
  // The warmth index is in range. Praise for it is held back until the checks below have had
  // their say: a single piece that is wrong for the temperature (shorts in the cold, a wool scarf
  // in the heat) makes "warm enough" or "light enough" untrue.
  let warmthInRange = false;
  let misjudged = false;
  if (shortfall > 0) {
    const penalty = Math.min(UNDERDRESSED_MAX, shortfall * UNDERDRESSED_RATE) + noOuterPenalty;
    score -= penalty;
    if (penalty >= WARMTH_NOTE_THRESHOLD) {
      addNote(
        notes,
        'weather',
        'problem',
        penalty,
        () => {
          const outer = outerwear[0];
          const lead =
            shortfall < 1.5 && noOuterPenalty === 0 ? `A touch light for ${day}` : `Too light for ${day}`;
          if (!outer && (coldBand || band === 'cool')) return `${lead}: there is no coat or jacket.`;
          if (!outer && band === 'mild') return `${lead}: a light layer on top would help.`;
          if (outer && midlayers.length === 0 && (coldBand || band === 'cool')) {
            return `${lead}: a sweater under ${theName(outer.garment)} would fix it.`;
          }
          if (band === 'warm' || band === 'hot' || env.indoors)
            return `${lead}: one more layer would be more comfortable.`;
          return `${lead}: swap in warmer pieces.`;
        },
        'warmth',
      );
    }
  } else if (excess > 0) {
    const penalty = Math.min(OVERDRESSED_MAX, excess * OVERDRESSED_RATE);
    score -= penalty;
    if (penalty >= WARMTH_NOTE_THRESHOLD) {
      addNote(
        notes,
        'weather',
        'problem',
        penalty,
        () => {
          // Name a layer that can actually come off: the warmest outer layer, else the warmest mid
          // layer. In the rain the waterproof layer stays on, so look under it instead.
          const warmest = (list: readonly Piece[]): Piece | null => {
            let best: Piece | null = null;
            for (const piece of list) {
              if (!best || piece.garment.warmth > best.garment.warmth) best = piece;
            }
            return best;
          };
          const droppable = wet ? outerwear.filter((piece) => !piece.garment.waterproof) : outerwear;
          const heaviest = warmest(droppable) ?? warmest(midlayers);
          return heaviest
            ? `Likely too warm for ${day}: ${theName(heaviest.garment)} ${verb(heaviest.garment, 'is', 'are')} the first thing to drop.`
            : `Likely too warm for ${day}: lighter pieces would be more comfortable.`;
        },
        'warmth',
      );
    }
  } else if (noOuterPenalty > 0) {
    score -= noOuterPenalty;
    addNote(notes, 'weather', 'problem', noOuterPenalty, () => `No outer layer for ${day}.`, 'warmth');
  } else {
    warmthInRange = true;
  }

  // A blazer or a thin shell is not a winter coat, however warm the layers under it.
  if (lightOuter) {
    const outer = outerwear[0];
    score -= LIGHT_OUTER_PENALTY;
    misjudged = true;
    if (outer) {
      addNote(
        notes,
        'weather',
        'problem',
        LIGHT_OUTER_PENALTY,
        () =>
          `${shortName(outer.garment)} ${verb(outer.garment, 'is', 'are')} a light outer layer for ${day}. A proper coat would be warmer.`,
        'warmth',
      );
    }
  }

  // Bare legs and open shoes in the cold.
  if (band === 'freezing' || band === 'cold' || band === 'cool') {
    const penalty = exposedPenalty(weather.feelsLikeC);
    for (const piece of pieces) {
      if (penalty < 1 || !leavesExposed(piece)) continue;
      score -= penalty;
      misjudged = true;
      flagged.add(piece);
      addNote(
        notes,
        'weather',
        'problem',
        penalty,
        () => `${shortName(piece.garment)} ${verb(piece.garment, 'leaves', 'leave')} you exposed on ${day}.`,
        'warmth',
      );
    }
  }

  // Layers that are too much in the heat.
  if (band === 'hot' || band === 'warm') {
    for (const piece of outerwear) {
      const rainShell = wet && piece.garment.waterproof && piece.garment.warmth <= 3;
      if (rainShell) continue;
      if (band === 'warm' && piece.garment.warmth < 4) continue;
      const penalty = band === 'hot' ? 16 : 12;
      score -= penalty;
      misjudged = true;
      flagged.add(piece);
      addNote(
        notes,
        'weather',
        'problem',
        penalty,
        () => `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} one layer too many on ${day}.`,
        'warmth',
      );
    }
    for (const piece of midlayers) {
      if (!isHeavyKnit(piece)) continue;
      if (band === 'warm' && piece.garment.warmth < 4) continue;
      const penalty = band === 'hot' ? 12 : 8;
      score -= penalty;
      misjudged = true;
      flagged.add(piece);
      addNote(
        notes,
        'weather',
        'problem',
        penalty,
        () => `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} a heavy layer for ${day}.`,
        'warmth',
      );
    }
    for (const piece of piecesIn(pieces, 'accessory')) {
      if (!WARM_ACCESSORIES.has(piece.garment.subcategory) || piece.garment.warmth < 3) continue;
      const penalty = WARM_ACCESSORY_PENALTY[band];
      score -= penalty;
      misjudged = true;
      flagged.add(piece);
      addNote(
        notes,
        'weather',
        'problem',
        penalty,
        () =>
          `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} a cold-weather accessory on ${day}.`,
        'warmth',
      );
    }
    if (band === 'hot') {
      for (const piece of shoes) {
        if (piece.garment.warmth < 4) continue;
        score -= 6;
        misjudged = true;
        flagged.add(piece);
        addNote(
          notes,
          'weather',
          'problem',
          6,
          () => `${shortName(piece.garment)} will feel heavy on ${day}.`,
          'warmth',
        );
      }
    }
  }

  if (warmthInRange && !misjudged) {
    addNote(notes, 'weather', 'praise', 5, () => {
      const outer = outerwear[0];
      const under = midlayers[0] ?? piecesIn(pieces, 'top')[0] ?? piecesIn(pieces, 'onepiece')[0];
      if (coldBand || band === 'cool') {
        if (outer && under) {
          return `${upperFirst(nameInSentence(outer.garment))} over ${theName(under.garment)} is warm enough for ${day}.`;
        }
        return `Warm enough for ${day}.`;
      }
      if (band === 'mild') return `The weight is right for ${day}.`;
      return `Light enough for ${day}.`;
    });
  }

  // Rain and snow.
  if (wet) {
    const wetWord = snowy ? 'snow' : 'rain';
    const shell = outerwear.find((piece) => piece.garment.waterproof);
    if (shell) {
      score += 6;
      addNote(
        notes,
        'weather',
        'praise',
        7,
        () => `${shortName(shell.garment)} ${verb(shell.garment, 'keeps', 'keep')} the ${wetWord} off.`,
      );
    } else if (outerwear[0]) {
      const outer = outerwear[0];
      // Snow on a freezing day is dry enough that a warm coat copes; rain soaks through anything.
      const penalty =
        snowy && band === 'freezing' && outerWarmth >= FREEZING_OUTER_WARMTH
          ? UNPROOFED_COAT_IN_SNOW_PENALTY
          : UNPROOFED_OUTER_PENALTY;
      score -= penalty;
      addNote(
        notes,
        'weather',
        'problem',
        penalty,
        () =>
          `${upperFirst(wetWord)} is likely and ${theName(outer.garment)} ${verb(outer.garment, 'is', 'are')} not waterproof.`,
        'unprotected',
      );
    } else {
      score -= 20;
      addNote(
        notes,
        'weather',
        'problem',
        20,
        () => `${upperFirst(wetWord)} is likely and there is no waterproof layer.`,
        'unprotected',
      );
    }

    for (const piece of outerwear) {
      if (piece.garment.material !== 'suede') continue;
      score -= 8;
      flagged.add(piece);
      addNote(
        notes,
        'weather',
        'problem',
        8,
        () =>
          `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} suede, which marks in the ${wetWord}.`,
      );
    }
    for (const piece of shoes) {
      const { material, subcategory, waterproof } = piece.garment;
      if (subcategory === 'sandals') {
        // Already counted once when it is also cold.
        if (!flagged.has(piece)) {
          score -= 12;
          flagged.add(piece);
          addNote(
            notes,
            'weather',
            'problem',
            12,
            () => `${shortName(piece.garment)} are a poor match for ${wetWord}.`,
          );
        }
      } else if (material === 'suede') {
        score -= 12;
        flagged.add(piece);
        addNote(
          notes,
          'weather',
          'problem',
          12,
          () =>
            `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} suede, which marks in the ${wetWord}.`,
        );
      } else if (material === 'canvas') {
        score -= 8;
        flagged.add(piece);
        addNote(
          notes,
          'weather',
          'problem',
          8,
          () =>
            `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} canvas and will soak through in the ${wetWord}.`,
        );
      } else if (
        waterproof ||
        (subcategory === 'boots' && (material === 'leather' || material === 'synthetic'))
      ) {
        score += 3;
        addNote(
          notes,
          'weather',
          'praise',
          3,
          () => `${shortName(piece.garment)} can handle the ${wetWord}.`,
        );
      } else if (snowy && subcategory !== 'boots' && piece.garment.warmth <= 2) {
        score -= 5;
        flagged.add(piece);
        addNote(
          notes,
          'weather',
          'problem',
          5,
          () => `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} low and light for snow.`,
        );
      }
    }
  }

  // Season tags, for pieces nothing above has already called out.
  let seasonPenalty = 0;
  for (const piece of pieces) {
    if (flagged.has(piece) || inSeasonForBand(piece.garment, band)) continue;
    if (seasonPenalty >= 24) break;
    seasonPenalty += 8;
    if (seasonPenalty <= 16) {
      addNote(
        notes,
        'weather',
        'problem',
        8,
        () =>
          `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} tagged for ${piece.garment.seasons.join(' and ')}, not ${day}.`,
      );
    }
  }
  score -= seasonPenalty;

  return clamp(score, 0, 100);
}
