/**
 * How suitable a single garment is for a day and an occasion, before it is combined with anything.
 * The generator uses this to shortlist each slot. Internal to the engine.
 */
import { clamp } from './math';
import type { Piece } from './pieces';
import { activePenalty } from './scoreFormality';
import type { ScoringEnv } from './scoreTypes';
import { inSeasonForBand, leavesExposed } from './scoreWeather';
import type { Slot } from './slots';
import type { TemperatureBand } from './weather';

/** The warmth level (1 to 5) that suits each slot in each temperature band. */
const IDEAL_SLOT_WARMTH: Record<Exclude<Slot, 'accessory'>, Record<TemperatureBand, number>> = {
  top: { freezing: 3, cold: 2.5, cool: 2, mild: 1.5, warm: 1, hot: 1 },
  midlayer: { freezing: 4, cold: 4, cool: 3.5, mild: 3, warm: 2, hot: 1 },
  bottom: { freezing: 3, cold: 3, cool: 3, mild: 2.5, warm: 2, hot: 1 },
  onepiece: { freezing: 3, cold: 3, cool: 2.5, mild: 2, warm: 1.5, hot: 1 },
  outerwear: { freezing: 5, cold: 4.5, cool: 3, mild: 2.5, warm: 2, hot: 1 },
  shoes: { freezing: 4, cold: 3.5, cool: 3, mild: 2, warm: 2, hot: 1.5 },
};

/** How far a garment's warmth may sit from the ideal for its slot at no cost. */
const SLOT_WARMTH_TOLERANCE: Record<Exclude<Slot, 'accessory'>, number> = {
  top: 1,
  midlayer: 0.5,
  bottom: 0.5,
  onepiece: 0.5,
  outerwear: 0.5,
  shoes: 1,
};

/** 0 to 100: how close a garment's formality is to what the occasion wants. */
export function formalityFit(piece: Piece, env: ScoringEnv): number {
  const { min, ideal, max } = env.occasion.formality;
  const formality = piece.garment.formality;
  let fit = 100 - 14 * Math.abs(formality - ideal);
  if (formality < min) fit -= 22 * (min - formality);
  else if (formality > max) fit -= 14 * (formality - max);
  // On active days practicality counts double here, so trainers and joggers reach the shortlist first.
  if (env.occasion.id === 'active') fit -= 2 * activePenalty(piece);
  return clamp(fit, 0, 100);
}

/**
 * 0 to 100 (waterproof outerwear in the wet can reach 120): how well a garment suits the weather
 * for its slot. Without a forecast the day is assumed mild and dry, which favours all-season,
 * middle-weight pieces over shorts or heavy coats.
 */
export function weatherFit(piece: Piece, env: ScoringEnv): number {
  const { band, wet, snowy, hasWeather } = env.conditions;
  const { garment, slot } = piece;
  if (slot === 'accessory') return 100;

  const gap = Math.abs(garment.warmth - IDEAL_SLOT_WARMTH[slot][band]) - SLOT_WARMTH_TOLERANCE[slot];
  let fit = 100 - 16 * Math.max(0, gap);
  if (!inSeasonForBand(garment, band)) fit -= 22;
  // A rain shell on a dry day is wearable but rarely the best jacket in the wardrobe.
  if (!wet && garment.subcategory === 'raincoat') fit -= 18;
  // Bare legs and open shoes are for warm days, whatever the garment's season tags say.
  if (hasWeather && leavesExposed(piece)) {
    if (band === 'freezing' || band === 'cold') fit -= 40;
    else if (band === 'cool') fit -= 15;
  }
  if (!hasWeather) return clamp(fit, 0, 100);

  if (wet) {
    if (slot === 'shoes') {
      if (garment.subcategory === 'sandals') fit -= 40;
      else if (garment.material === 'suede') fit -= 35;
      else if (garment.material === 'canvas') fit -= 20;
      else if (garment.waterproof || garment.subcategory === 'boots') fit += 10;
      if (snowy && garment.subcategory !== 'boots' && garment.warmth <= 2) fit -= 10;
    } else if (slot === 'outerwear') {
      if (garment.waterproof) fit += 20;
      else if (garment.material === 'suede') fit -= 25;
    }
  }
  return clamp(fit, 0, 120);
}

/** Points a garment gains or loses for matching the person's stated taste. */
export function tasteAdjustment(piece: Piece): number {
  const taste = piece.taste;
  if (!taste) return 0;
  let adjustment = 0;
  if (taste.liked) adjustment += 6;
  if (taste.avoided) adjustment -= 20;
  if (taste.vibe !== null) adjustment += (taste.vibe - 0.4) * 10;
  const nearFace = piece.slot === 'top' || piece.slot === 'midlayer' || piece.slot === 'onepiece';
  if (nearFace) {
    if (taste.paletteAvoid) adjustment -= 6;
    else if ((taste.paletteFit ?? 0) >= 0.7) adjustment += 4;
  }
  return adjustment;
}

/** Overall suitability of one garment for the day: formality and weather in roughly equal parts, plus taste. */
export function suitability(piece: Piece, env: ScoringEnv): number {
  return 0.55 * formalityFit(piece, env) + 0.45 * weatherFit(piece, env) + tasteAdjustment(piece);
}
