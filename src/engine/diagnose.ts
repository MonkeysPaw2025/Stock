/**
 * Explaining why a wardrobe can or cannot produce outfits for a day.
 */
import type { Garment, OutfitContext } from '@/shared/domain';
import { OCCASION_INFO } from '@/shared/taxonomy';

import { groupBySlot, isAvailable } from './slots';
import { occasionPhrase } from './text';
import { createScoringEnv } from './score';

/** Result of {@link diagnoseWardrobe}. */
export interface WardrobeDiagnosis {
  /** Whether at least one complete outfit (a top and a bottom, or a one-piece) can be built today. */
  canGenerate: boolean;
  /** What stops generation, as user-facing sentences. Empty exactly when `canGenerate` is true. */
  missing: string[];
  /** Things that would make today's outfits better but do not stop generation: shoes, a coat, a waterproof layer. */
  hints: string[];
}

/**
 * Checks whether outfits can be generated from the available garments (not archived, not in the
 * laundry) and says what is missing, for example `"Add at least one bottom or a one-piece"`.
 * When pieces exist but are all in the laundry, the message says so instead of asking for more.
 * `hints` covers gaps for this particular day: no shoes, no warm outer layer on a cold day, nothing
 * waterproof in the rain, nothing at the right formality for the occasion.
 */
export function diagnoseWardrobe(garments: readonly Garment[], context: OutfitContext): WardrobeDiagnosis {
  const missing: string[] = [];
  const hints: string[] = [];
  const active = garments.filter((garment) => !garment.archived);
  const available = groupBySlot(active.filter(isAvailable));
  const owned = groupBySlot(active);

  const hasUpper = available.top.length + available.midlayer.length > 0;
  const hasBottom = available.bottom.length > 0;
  const hasOnepiece = available.onepiece.length > 0;
  const canGenerate = hasOnepiece || (hasUpper && hasBottom);

  if (!canGenerate) {
    const ownsUpper = owned.top.length + owned.midlayer.length > 0;
    const ownsBottom = owned.bottom.length > 0;
    if (active.length === 0) {
      missing.push('Add a few pieces to get started: a top, a bottom and a pair of shoes');
    } else if (!hasUpper && !hasBottom && !ownsUpper && !ownsBottom) {
      missing.push('Add at least one top and one bottom, or a one-piece');
    } else {
      if (!hasUpper) {
        missing.push(
          ownsUpper
            ? 'Every top is in the laundry. Mark one as clean, or add a top or a one-piece'
            : 'Add at least one top or a one-piece',
        );
      }
      if (!hasBottom) {
        missing.push(
          ownsBottom
            ? 'Every bottom is in the laundry. Mark one as clean, or add a bottom or a one-piece'
            : 'Add at least one bottom or a one-piece',
        );
      }
    }
  }

  if (active.length > 0) {
    if (available.shoes.length === 0) {
      hints.push(
        owned.shoes.length > 0
          ? 'Every pair of shoes is in the laundry, so outfits will come without shoes'
          : 'Add a pair of shoes so outfits can be finished',
      );
    }

    const { conditions } = createScoringEnv(context);
    if (conditions.hasWeather) {
      const coldBand = conditions.band === 'freezing' || conditions.band === 'cold';
      if (coldBand && !available.outerwear.some((garment) => garment.warmth >= 3)) {
        hints.push(`Add a coat or warm jacket for ${conditions.band} days`);
      }
      if (conditions.wet && !available.outerwear.some((garment) => garment.waterproof)) {
        hints.push('Add a waterproof layer for wet days');
      }
    }

    const core = [...available.top, ...available.midlayer, ...available.bottom, ...available.onepiece];
    if (canGenerate && core.length > 0) {
      const { min, max } = OCCASION_INFO[context.occasion].formality;
      const occasion = occasionPhrase(context.occasion);
      if (!core.some((garment) => garment.formality >= min)) {
        hints.push(`Nothing available is dressy enough for ${occasion}, so these are the closest options`);
      } else if (!core.some((garment) => garment.formality <= max)) {
        hints.push(`Nothing available is relaxed enough for ${occasion}, so these are the closest options`);
      }
    }
  }

  return { canGenerate, missing, hints };
}
