/**
 * Purchase advice: should a piece that is not in the wardrobe yet be bought? Judged on how many
 * good outfits it makes with what is already owned, whether it duplicates something, and whether
 * it fills a gap.
 */
import type { ShopVerdict } from '@/shared/api';
import type { DayKey, Garment, GarmentAttributes, StyleProfile, Weather, WearLog } from '@/shared/domain';
import { COLOR_SEASON_LABELS, OCCASIONS, OCCASION_INFO, type Occasion } from '@/shared/taxonomy';

import { colorDistance, isNeutral } from './color';
import { generateOutfits } from './generate';
import { ownEntry, wearCounts } from './history';
import { findWardrobeGaps, type WardrobeGapId } from './insights';
import { toPiece } from './pieces';
import { VERDICT_THRESHOLDS } from './score';
import { isAvailable, outfitKey, slotOf } from './slots';
import {
  colorWord,
  countNoun,
  countOfKind,
  joinList,
  nameInSentence,
  shortName,
  truncate,
  upperFirst,
  verb,
} from './text';

/** Input to {@link evaluatePurchase}. */
export interface EvaluatePurchaseOptions {
  /** The piece being considered, as tagged by the AI or entered by hand. */
  candidate: GarmentAttributes;
  /** The current wardrobe. Archived garments are ignored. */
  garments: readonly Garment[];
  profile?: StyleProfile | null;
  /** Wear history, used to judge whether a similar piece actually gets worn. */
  wearLogs?: readonly WearLog[];
  today: DayKey;
}

/** Result of {@link evaluatePurchase}. Field limits match the server's shop advice response. */
export interface PurchaseEvaluation {
  verdict: ShopVerdict;
  /** One line, at most 120 characters. */
  headline: string;
  /** One to five reasons, most important first, each at most 200 characters. */
  reasons: string[];
  /** Good outfits (score 70 or more) found that include the candidate. The search is bounded, so this tops out at 18. */
  newOutfitCount: number;
  /** Wardrobe pieces that appear with the candidate in those outfits, most frequent first. At most 12. */
  pairsWithIds: string[];
  /** Wardrobe pieces the candidate would largely duplicate, closest first. At most 6. */
  duplicateIds: string[];
}

/** Same subcategory and within this colour distance (and one formality level) is a near-duplicate. */
const DUPLICATE_COLOR_DISTANCE = 12;
/** A near-duplicate worn at least this often makes a second one a reasonable backup. */
const BACKUP_WEAR_COUNT = 8;
/** Owning this many of a subcategory already makes another one hard to justify. */
const CROWDED_COUNT = 4;
const OUTFITS_PER_OCCASION = 6;
const MAX_OCCASIONS = 3;
const MAX_PAIRS = 12;
const MAX_DUPLICATES = 6;
const MAX_REASONS = 5;
const TASTE_DISTANCE = 14;

const GAP_PHRASES: Record<WardrobeGapId, string> = {
  no_tops: 'it would be your first top',
  no_bottoms: 'it would be your first bottom',
  no_shoes: 'it would be your first pair of shoes',
  single_shoes: 'it would be your second pair of shoes',
  no_outerwear: 'it would be your first outer layer',
  no_waterproof: 'it would be your first waterproof outer layer',
  no_warm_outer: 'it would be your first warm coat',
  no_midlayer: 'it would be your first mid layer',
  nothing_dressy: 'it would be your first piece at business formality or above',
  nothing_casual: 'it would be your first casual piece',
  tops_outnumber_bottoms: 'it evens out your tops and bottoms',
  bottoms_outnumber_tops: 'it evens out your bottoms and tops',
  all_neutral: 'it adds the accent colour your wardrobe lacks',
  few_neutrals: 'it is a neutral to anchor your stronger colours',
};

const plainPattern = (pattern: GarmentAttributes['pattern']): string =>
  pattern === 'solid' || pattern === 'textured' ? 'plain' : pattern;

function uniqueCandidateId(garments: readonly Garment[]): string {
  const taken = new Set(garments.map((garment) => garment.id));
  let id = 'candidate';
  for (let suffix = 2; taken.has(id); suffix += 1) id = `candidate-${suffix}`;
  return id;
}

/** A plausible day for wearing the candidate, so it is judged in its own season. `null` means any mild day. */
function naturalWeather(candidate: GarmentAttributes, today: DayKey): Weather | null {
  const seasons = new Set(candidate.seasons);
  const slot = slotOf(candidate);
  let feelsLikeC: number | null = null;
  if (slot !== 'accessory' && candidate.warmth >= 5) feelsLikeC = 2;
  else if ((slot === 'bottom' || slot === 'shoes') && candidate.warmth <= 1) feelsLikeC = 27;
  else if (seasons.size === 4 || (seasons.has('spring') && seasons.has('autumn'))) feelsLikeC = null;
  else if (seasons.has('summer')) feelsLikeC = 25;
  else if (seasons.has('winter')) feelsLikeC = 5;

  // Rainwear is judged on a wet day, which is when it earns its place.
  const wet = slot === 'outerwear' && candidate.waterproof;
  if (feelsLikeC === null && !wet) return null;
  const temperature = feelsLikeC ?? 14;
  return {
    temperatureC: temperature,
    feelsLikeC: temperature,
    highC: temperature + 2,
    lowC: temperature - 3,
    precipitationProbability: wet ? 85 : 5,
    precipitationMm: wet ? 5 : 0,
    windKph: 8,
    condition: wet ? 'rain' : 'clear',
    isDay: true,
    locationName: null,
    fetchedAt: `${today}T12:00:00.000Z`,
  };
}

/** Up to three occasions the candidate's formality suits, closest ideal first. */
function occasionsFor(candidate: GarmentAttributes): Occasion[] {
  const fitting = OCCASIONS.filter((occasion) => {
    const { min, max } = OCCASION_INFO[occasion].formality;
    return candidate.formality >= min && candidate.formality <= max;
  });
  const ranked = (fitting.length > 0 ? fitting : [...OCCASIONS])
    .map((occasion, index) => ({
      occasion,
      index,
      gap: Math.abs(OCCASION_INFO[occasion].formality.ideal - candidate.formality),
    }))
    .sort((a, b) => a.gap - b.gap || a.index - b.index);
  return ranked.slice(0, MAX_OCCASIONS).map((entry) => entry.occasion);
}

/**
 * Advises on buying a piece.
 *
 * - Outfits: the candidate is added to the wardrobe and outfits containing it are generated for
 *   up to three occasions that suit its formality, in weather that suits its season. Those
 *   scoring 70 or more are counted (`newOutfitCount`), and the pieces they use become
 *   `pairsWithIds`.
 * - Duplicates: owned pieces of the same subcategory, within a colour distance of 12, within one
 *   formality level and with the same kind of pattern (`duplicateIds`).
 * - Gaps: whether the wardrobe's gaps (see `findWardrobeGaps`) shrink with the candidate in it.
 * - Taste: liked and avoided colours, and the colour-analysis palette for pieces worn near the
 *   face.
 *
 * Verdict: each signal adds or removes points. Filling a gap and making six or more good outfits
 * are the strong positives; a near-duplicate, an avoided colour and making no good outfit are the
 * strong negatives. 3 points or more is `buy`, -2 or fewer is `skip`, anything between is
 * `consider`. A piece that duplicates something owned, or makes no good outfit, is never `buy`.
 * With an empty wardrobe there is nothing to judge against and the verdict is `consider`.
 */
export function evaluatePurchase(options: EvaluatePurchaseOptions): PurchaseEvaluation {
  const { candidate, today } = options;
  const profile = options.profile ?? null;
  const owned = options.garments.filter((garment) => !garment.archived);
  const colour = upperFirst(colorWord(candidate));

  if (owned.length === 0) {
    return {
      verdict: 'consider',
      headline: 'Nothing to compare it with yet',
      reasons: [
        'Your wardrobe is empty, so there is no way to tell how this would fit in. Add what you own first.',
      ],
      newOutfitCount: 0,
      pairsWithIds: [],
      duplicateIds: [],
    };
  }

  const candidateId = uniqueCandidateId(options.garments);
  const candidateGarment: Garment = {
    ...candidate,
    id: candidateId,
    imageRef: null,
    brand: null,
    price: null,
    purchasedOn: null,
    notes: null,
    favorite: false,
    inLaundry: false,
    archived: false,
    source: 'manual',
    createdAt: `${today}T00:00:00.000Z`,
    updatedAt: `${today}T00:00:00.000Z`,
  };
  const candidateHex = candidate.colors[0]?.hex ?? '#808080';

  // Near-duplicates.
  const duplicates = owned
    .filter(
      (garment) =>
        garment.subcategory === candidate.subcategory &&
        Math.abs(garment.formality - candidate.formality) <= 1 &&
        plainPattern(garment.pattern) === plainPattern(candidate.pattern),
    )
    .map((garment) => ({
      garment,
      distance: colorDistance(garment.colors[0]?.hex ?? '#808080', candidateHex),
    }))
    .filter((entry) => entry.distance <= DUPLICATE_COLOR_DISTANCE)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, MAX_DUPLICATES)
    .map((entry) => entry.garment);

  // Outfits the candidate makes with what is owned.
  const wearable = [...owned.filter(isAvailable), candidateGarment];
  const weather = naturalWeather(candidate, today);
  const goodKeys = new Set<string>();
  const partnerCounts = new Map<string, number>();
  for (const occasion of occasionsFor(candidate)) {
    const outfits = generateOutfits({
      garments: wearable,
      context: { occasion, weather, date: today },
      profile,
      count: OUTFITS_PER_OCCASION,
      seed: 'purchase',
      mustIncludeIds: [candidateId],
    });
    for (const outfit of outfits) {
      if (outfit.score.total < VERDICT_THRESHOLDS.good || !outfit.itemIds.includes(candidateId)) continue;
      const partners = outfit.itemIds.filter((id) => id !== candidateId);
      const key = outfitKey(partners);
      if (goodKeys.has(key)) continue;
      goodKeys.add(key);
      for (const id of partners) partnerCounts.set(id, (partnerCounts.get(id) ?? 0) + 1);
    }
  }
  const newOutfitCount = goodKeys.size;
  // Main pieces before accessories, then by how often each appears.
  const order = new Map(owned.map((garment, index) => [garment.id, index]));
  const accessoryIds = new Set(
    owned.filter((garment) => slotOf(garment) === 'accessory').map((garment) => garment.id),
  );
  const pairsWithIds = [...partnerCounts.entries()]
    .sort(
      (a, b) =>
        Number(accessoryIds.has(a[0])) - Number(accessoryIds.has(b[0])) ||
        b[1] - a[1] ||
        (order.get(a[0]) ?? 0) - (order.get(b[0]) ?? 0),
    )
    .slice(0, MAX_PAIRS)
    .map(([id]) => id);

  // Gaps before and after.
  const before = findWardrobeGaps(owned).map((gap) => gap.id);
  const after = new Set(findWardrobeGaps([...owned, candidateGarment]).map((gap) => gap.id));
  const filled = before.filter((id) => !after.has(id));
  const opened = [...after].filter((id) => !before.includes(id));

  const reasons: { weight: number; text: string }[] = [];
  let points = 0;
  const counts = wearCounts(options.wearLogs ?? []);

  const [closest] = duplicates;
  let backup = false;
  if (closest) {
    const worn = ownEntry(counts, closest.id) ?? 0;
    backup = duplicates.length === 1 && worn >= BACKUP_WEAR_COUNT;
    if (backup) {
      points -= 1;
      reasons.push({
        weight: 9,
        text: `You already own ${nameInSentence(closest)}, which is nearly the same, but you have worn it ${worn} times, so a second one could be a sensible backup.`,
      });
    } else {
      points -= duplicates.length > 1 ? 4 : 3;
      const usage = worn === 0 ? ', which you have not worn yet' : `, worn ${countNoun(worn, 'time')} so far`;
      reasons.push({
        weight: 10,
        text:
          duplicates.length > 1
            ? `You already own ${duplicates.length} very similar pieces: ${joinList(duplicates.slice(0, 3).map((garment) => nameInSentence(garment)))}.`
            : `You already own ${nameInSentence(closest)}${usage}. This would do the same job.`,
      });
    }
  }

  if (filled.length > 0) {
    points += Math.min(3, 1 + filled.length);
    reasons.push({
      weight: 9,
      text: `Fills a gap: ${joinList(filled.slice(0, 2).map((id) => GAP_PHRASES[id]))}.`,
    });
  }

  const partnerNames = pairsWithIds
    .slice(0, 3)
    .map((id) => owned.find((garment) => garment.id === id))
    .filter((garment): garment is Garment => garment !== undefined)
    .map((garment) => nameInSentence(garment));
  if (duplicates.length === 0) {
    if (newOutfitCount >= 6) {
      points += 2;
      reasons.push({
        weight: 8,
        text: `Works in at least ${newOutfitCount} good outfits with what you own, for example with ${joinList(partnerNames)}.`,
      });
    } else if (newOutfitCount >= 3) {
      points += 1;
      reasons.push({
        weight: 7,
        text: `Makes ${newOutfitCount} good outfits with what you own, for example with ${joinList(partnerNames)}.`,
      });
    } else if (newOutfitCount >= 1) {
      reasons.push({
        weight: 6,
        text: `Only ${countNoun(newOutfitCount, 'good outfit')} with what you own, so it would not get much wear yet.`,
      });
    } else {
      points -= 2;
      reasons.push({
        weight: 8,
        text: 'Nothing you own makes a good outfit with it yet, so it would need more purchases to work.',
      });
    }
  }

  const sameKind = owned.filter((garment) => garment.subcategory === candidate.subcategory).length;
  if (duplicates.length === 0 && sameKind >= CROWDED_COUNT) {
    points -= 1;
    reasons.push({ weight: 5, text: `You already own ${countOfKind(sameKind, candidate)}.` });
  }
  if (opened.includes('tops_outnumber_bottoms')) {
    points -= 1;
    reasons.push({
      weight: 5,
      text: 'Your tops already outnumber your bottoms; a bottom would unlock more outfits than another top.',
    });
  }

  if (profile) {
    const near = (targets: readonly string[]): boolean =>
      targets.some((target) => colorDistance(candidateHex, target) <= TASTE_DISTANCE);
    if (near(profile.avoidedColors)) {
      points -= 2;
      reasons.push({ weight: 9, text: `${colour} is on your avoid list.` });
    } else if (near(profile.likedColors)) {
      points += 1;
      reasons.push({ weight: 4, text: `${colour} is one of your liked colours.` });
    }
    const taste = toPiece(candidateGarment, profile).taste;
    const slot = slotOf(candidate);
    const nearFace =
      slot === 'top' || slot === 'midlayer' || slot === 'onepiece' || candidate.subcategory === 'scarf';
    if (profile.colorProfile && taste && nearFace) {
      const season = COLOR_SEASON_LABELS[profile.colorProfile.season];
      if (taste.paletteAvoid) {
        points -= 1;
        reasons.push({
          weight: 6,
          text: `${colour} is on the avoid side of your ${season} palette, and this is worn near your face.`,
        });
      } else if ((taste.paletteFit ?? 0) >= 0.7) {
        points += 1;
        reasons.push({ weight: 4, text: `${colour} sits in your ${season} palette.` });
      }
    }
  }

  if (reasons.length < 2 && isNeutral(candidateHex) && duplicates.length === 0) {
    reasons.push({ weight: 2, text: `${colour} is a neutral, so it will sit with most of what you own.` });
  }

  let verdict: ShopVerdict = points >= 3 ? 'buy' : points <= -2 ? 'skip' : 'consider';
  if (verdict === 'buy' && (duplicates.length > 0 || newOutfitCount === 0)) verdict = 'consider';

  let headline: string;
  if (verdict === 'buy') {
    headline =
      filled.length > 0
        ? `A good buy: ${shortName(candidate)} ${verb(candidate, 'fills', 'fill')} a gap`
        : `A good buy: ${shortName(candidate)} ${verb(candidate, 'works', 'work')} with what you own`;
  } else if (verdict === 'skip') {
    if (closest) headline = 'Skip it: you already own this';
    else if (newOutfitCount === 0) headline = 'Skip it: it does not work with your wardrobe yet';
    else headline = 'Skip it: the downsides outweigh what it adds';
  } else if (backup) {
    headline = 'Worth considering as a backup for a piece you wear a lot';
  } else if (closest) {
    headline = 'Think twice: you own something very close';
  } else {
    headline =
      newOutfitCount >= 3
        ? 'Worth considering: it works, but it is not a clear win'
        : 'Worth considering, but it would not get much wear yet';
  }

  const ordered = reasons
    .sort((a, b) => b.weight - a.weight)
    .slice(0, MAX_REASONS)
    .map((reason) => truncate(reason.text, 200));
  return {
    verdict,
    headline: truncate(headline, 120),
    reasons: ordered.length > 0 ? ordered : ['There is not enough in your wardrobe to judge this against.'],
    newOutfitCount,
    pairsWithIds,
    duplicateIds: duplicates.map((garment) => garment.id),
  };
}
