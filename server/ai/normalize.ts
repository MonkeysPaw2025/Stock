/**
 * Model JSON to response-shaped values.
 *
 * One normaliser per task. Each takes the parsed model reply as `unknown` (see `schemas.ts` for
 * what the model was asked for) and returns a value shaped like the route's response: numbers
 * clamped and rounded, levels forced to integers 1 to 5, hex upper-cased, strings trimmed and cut
 * to the contract's lengths, arrays capped, enum values matched leniently, unusable items dropped.
 *
 * Normalisers repair what is safe to repair and drop what is not; they do not judge the result.
 * A field that cannot be repaired is left invalid on purpose, so the strict shared schema in
 * `guard.ts` rejects the reply as `ai_bad_output` instead of this file inventing a value.
 */
import type {
  AnalyzeGarmentsResponse,
  BoundingBox,
  DetectedGarment,
  GenerateOutfitsRequest,
  ShopAdviceRequest,
  StylistChatRequest,
} from '../../src/shared/api';
import { CHECK_CATEGORY_KEYS, MAX_DETECTED_GARMENTS } from '../../src/shared/api';
import type { GarmentAttributes } from '../../src/shared/domain';
import {
  COLOR_SEASONS,
  FITS,
  MATERIALS,
  PATTERNS,
  SEASONS,
  SUBCATEGORIES,
  SUBCATEGORY_INFO,
  type Fit,
  type Material,
  type Pattern,
  type Season,
  type Subcategory,
} from '../../src/shared/taxonomy';
import {
  asArray,
  asBoolean,
  asNumber,
  asRecord,
  lineList,
  matchEnum,
  multiLine,
  normalizeColors,
  singleLine,
  toLevel,
  toScore,
  toUnit,
} from './coerce';
import { filterKnownIds, sanitizeOutfits, type OutfitCandidate } from './outfits';

// Canonical alias (lower-case letters and digits only) to vocabulary value. Only synonyms that
// mean the same thing; a value with no safe equivalent is dropped by the caller instead.
const SUBCATEGORY_ALIASES: Readonly<Record<string, Subcategory>> = {
  tee: 'tshirt',
  longsleevetee: 'longsleeve',
  poloshirt: 'polo',
  buttondown: 'shirt',
  buttonup: 'shirt',
  dressshirt: 'shirt',
  tanktop: 'tank',
  jumper: 'sweater',
  pullover: 'sweater',
  pants: 'trousers',
  slacks: 'trousers',
  sweatpants: 'joggers',
  puffer: 'parka',
  trainers: 'sneakers',
  cap: 'hat',
  handbag: 'bag',
  backpack: 'bag',
  tote: 'bag',
  necklace: 'jewelry',
  bracelet: 'jewelry',
  earrings: 'jewelry',
  ring: 'jewelry',
  jewellery: 'jewelry',
  necktie: 'tie',
};
const PATTERN_ALIASES: Readonly<Record<string, Pattern>> = {
  plain: 'solid',
  stripes: 'striped',
  stripe: 'striped',
  plaid: 'checked',
  check: 'checked',
  gingham: 'checked',
  tartan: 'checked',
  polkadot: 'dotted',
  dots: 'dotted',
  print: 'graphic',
  printed: 'graphic',
};
const MATERIAL_ALIASES: Readonly<Record<string, Material>> = {
  polyester: 'synthetic',
  nylon: 'synthetic',
  knitted: 'knit',
  cashmere: 'wool',
  merino: 'wool',
};
const FIT_ALIASES: Readonly<Record<string, Fit>> = {
  loose: 'relaxed',
  fitted: 'slim',
  tailored: 'slim',
  baggy: 'oversized',
};
const SEASON_ALIASES: Readonly<Record<string, Season>> = { fall: 'autumn' };

/** Field limits of the shared schemas, restated because zod schemas do not expose them as constants. */
const LIMITS = {
  garmentName: 80,
  note: 200,
  headline: 120,
  checkComment: 240,
  strength: 160,
  suggestion: 200,
  battleComment: 280,
  deciding: 200,
  summary: 500,
  reason: 200,
  reply: 6000,
  paletteColors: 16,
  avoidColors: 8,
  strengths: 4,
  suggestions: 4,
  reasons: 5,
  pairsWith: 12,
  duplicates: 6,
  chatOutfits: 4,
} as const;

/** Smallest side, as a fraction of the image, for a bounding box to be worth cropping to. */
const MIN_BOX_SIDE = 0.02;

/**
 * Garment attributes in contract form, or `null` when the garment cannot be salvaged (unknown
 * subcategory, no valid colour). The category always follows from the subcategory.
 */
export function normalizeAttributes(raw: unknown): GarmentAttributes | null {
  const record = asRecord(raw);
  if (record === null) return null;

  const subcategory = matchEnum(SUBCATEGORIES, record.subcategory, SUBCATEGORY_ALIASES);
  if (subcategory === null) return null;
  const info = SUBCATEGORY_INFO[subcategory];

  const colors = normalizeColors(record.colors, 3);
  const dominant = colors[0];
  if (dominant === undefined) return null;

  const seasons = SEASONS.filter((season) =>
    asArray(record.seasons).some((value) => matchEnum(SEASONS, value, SEASON_ALIASES) === season),
  );
  const name = singleLine(record.name, LIMITS.garmentName);

  return {
    // A missing name is rebuilt from the model's own attributes: "Navy jeans".
    name: name === '' ? `${dominant.name} ${info.label.toLowerCase()}` : name,
    category: info.category,
    subcategory,
    colors,
    // "other" exists in both vocabularies for exactly this case.
    pattern: matchEnum(PATTERNS, record.pattern, PATTERN_ALIASES) ?? 'other',
    material: matchEnum(MATERIALS, record.material, MATERIAL_ALIASES) ?? 'other',
    formality: toLevel(record.formality, info.defaultFormality),
    warmth: toLevel(record.warmth, info.defaultWarmth),
    // No usable season means "no restriction known".
    seasons: seasons.length > 0 ? seasons : [...SEASONS],
    waterproof: asBoolean(record.waterproof) ?? false,
    fit: matchEnum(FITS, record.fit, FIT_ALIASES) ?? 'regular',
  };
}

/**
 * A pixel box `{ left, top, right, bottom }` on an image of the given size, as the contract's
 * normalised box. `null` for a missing, malformed or degenerate box.
 */
export function normalizeBox(raw: unknown, imageWidth: number, imageHeight: number): BoundingBox | null {
  const record = asRecord(raw);
  if (record === null || imageWidth <= 0 || imageHeight <= 0) return null;
  const left = asNumber(record.left);
  const top = asNumber(record.top);
  const right = asNumber(record.right);
  const bottom = asNumber(record.bottom);
  if (left === null || top === null || right === null || bottom === null) return null;

  const unit = (value: number, size: number): number => Math.min(1, Math.max(0, value / size));
  const round = (value: number): number => Math.round(value * 10_000) / 10_000;
  const x0 = unit(Math.min(left, right), imageWidth);
  const x1 = unit(Math.max(left, right), imageWidth);
  const y0 = unit(Math.min(top, bottom), imageHeight);
  const y1 = unit(Math.max(top, bottom), imageHeight);
  if (x1 - x0 < MIN_BOX_SIDE || y1 - y0 < MIN_BOX_SIDE) return null;
  return { x: round(x0), y: round(y0), width: round(x1 - x0), height: round(y1 - y0) };
}

/** Garment analysis reply to response shape. `image` is the size of the photo the model saw. */
export function normalizeAnalysis(
  raw: unknown,
  image: { width: number; height: number },
): AnalyzeGarmentsResponse {
  const record = asRecord(raw) ?? {};
  const garments: DetectedGarment[] = [];
  for (const item of asArray(record.garments)) {
    if (garments.length === MAX_DETECTED_GARMENTS) break;
    const attributes = normalizeAttributes(item);
    if (attributes === null) continue;
    const fields = asRecord(item) ?? {};
    garments.push({
      attributes,
      box: normalizeBox(fields.box, image.width, image.height),
      confidence: toUnit(fields.confidence) ?? 0.5,
    });
  }
  const note = singleLine(record.note, LIMITS.note);
  return {
    garments,
    note:
      garments.length > 0
        ? note === ''
          ? null
          : note
        : note === ''
          ? 'No clothing was found in this photo.'
          : note,
  };
}

function outfitCandidates(raw: unknown): OutfitCandidate[] {
  return asArray(raw).flatMap((item) => {
    const record = asRecord(item);
    if (record === null) return [];
    return [
      {
        name: typeof record.name === 'string' ? record.name : '',
        itemIds: asArray(record.itemIds).filter((id): id is string => typeof id === 'string'),
        rationale: typeof record.rationale === 'string' ? record.rationale : '',
      },
    ];
  });
}

/** Outfit generation reply to response shape, with every request-bound rule applied. */
export function normalizeGeneratedOutfits(raw: unknown, request: GenerateOutfitsRequest): unknown {
  const record = asRecord(raw) ?? {};
  return {
    outfits: sanitizeOutfits(outfitCandidates(record.outfits), {
      garments: request.garments,
      mustIncludeIds: request.mustIncludeIds,
      avoidItemSets: request.avoidItemSets,
      limit: request.count,
    }),
  };
}

/** Whether the model flagged the photo as not showing what the task needs. */
export function isFlaggedUnusable(raw: unknown, flag: 'photoUsable' | 'photosUsable'): boolean {
  return asBoolean(asRecord(raw)?.[flag]) === false;
}

/** Outfit check reply to response shape. */
export function normalizeOutfitCheck(raw: unknown): unknown {
  const record = asRecord(raw) ?? {};
  const categories: { key: string; score: number; comment: string }[] = [];
  for (const item of asArray(record.categories)) {
    const fields = asRecord(item);
    if (fields === null) continue;
    const key = matchEnum(CHECK_CATEGORY_KEYS, fields.key, { colour: 'color' });
    const score = toScore(fields.score);
    const comment = singleLine(fields.comment, LIMITS.checkComment);
    // One entry per key; an entry without a usable score or comment says nothing.
    if (key === null || score === null || comment === '' || categories.some((entry) => entry.key === key))
      continue;
    categories.push({ key, score, comment });
  }
  return {
    score: toScore(record.score),
    verdict: matchEnum(['yes', 'almost', 'no'] as const, record.verdict),
    headline: singleLine(record.headline, LIMITS.headline),
    categories,
    strengths: lineList(record.strengths, LIMITS.strengths, LIMITS.strength),
    suggestions: lineList(record.suggestions, LIMITS.suggestions, LIMITS.suggestion),
  };
}

/** Outfit battle reply to response shape. */
export function normalizeOutfitBattle(raw: unknown): unknown {
  const record = asRecord(raw) ?? {};
  return {
    winner: matchEnum(['a', 'b', 'tie'] as const, record.winner),
    scoreA: toScore(record.scoreA),
    scoreB: toScore(record.scoreB),
    headline: singleLine(record.headline, LIMITS.headline),
    commentA: singleLine(record.commentA, LIMITS.battleComment),
    commentB: singleLine(record.commentB, LIMITS.battleComment),
    deciding: singleLine(record.deciding, LIMITS.deciding),
  };
}

/** Colour analysis reply to response shape. */
export function normalizeColorAnalysis(raw: unknown): unknown {
  const record = asRecord(raw) ?? {};
  return {
    season: matchEnum(COLOR_SEASONS, record.season),
    undertone: matchEnum(['cool', 'neutral', 'warm'] as const, record.undertone),
    depth: matchEnum(['light', 'medium', 'deep'] as const, record.depth),
    chroma: matchEnum(['soft', 'clear'] as const, record.chroma),
    palette: normalizeColors(record.palette, LIMITS.paletteColors),
    avoid: normalizeColors(record.avoid, LIMITS.avoidColors),
    summary: multiLine(record.summary, LIMITS.summary),
  };
}

const stringIds = (raw: unknown): string[] =>
  asArray(raw).filter((id): id is string => typeof id === 'string');

/** Purchase advice reply to response shape, with id lists reduced to ids from the request. */
export function normalizeShopAdvice(raw: unknown, request: Pick<ShopAdviceRequest, 'garments'>): unknown {
  const record = asRecord(raw) ?? {};
  const known = new Set(request.garments.map((garment) => garment.id));
  return {
    candidate: normalizeAttributes(record.candidate),
    verdict: matchEnum(['buy', 'consider', 'skip'] as const, record.verdict),
    headline: singleLine(record.headline, LIMITS.headline),
    reasons: lineList(record.reasons, LIMITS.reasons, LIMITS.reason),
    pairsWithIds: filterKnownIds(stringIds(record.pairsWithIds), known, LIMITS.pairsWith),
    duplicateIds: filterKnownIds(stringIds(record.duplicateIds), known, LIMITS.duplicates),
  };
}

/** Stylist chat reply to response shape. Outfit cards that break a rule are dropped; the reply stands. */
export function normalizeChat(raw: unknown, request: Pick<StylistChatRequest, 'garments'>): unknown {
  const record = asRecord(raw) ?? {};
  return {
    reply: multiLine(record.reply, LIMITS.reply),
    outfits: sanitizeOutfits(outfitCandidates(record.outfits), {
      garments: request.garments,
      limit: LIMITS.chatOutfits,
    }),
  };
}

/** Longest reply the chat contract allows, for the streaming path. */
export const CHAT_REPLY_MAX = LIMITS.reply;
