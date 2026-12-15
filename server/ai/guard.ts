/**
 * The last check before an AI result leaves the server.
 *
 * One guard per AI route. Each validates the value against the strict shared schema, then applies
 * the rules that depend on the request (ids must come from the request, outfits must be wearable,
 * required garments present, seen sets not repeated). A value that fails is `ai_bad_output`.
 *
 * The guards are used twice on purpose: by the Anthropic adapter on normalised model output, and
 * by the HTTP layer on whatever a `StylistAi` returned. They are idempotent, so the second pass
 * changes nothing for a correct implementation, and no implementation (real, fake or future) can
 * hand the client an id it did not send or a shape the contract does not allow.
 */
import type { z } from 'zod';

import {
  AnalyzeGarmentsResponseSchema,
  ColorAnalysisResponseSchema,
  GenerateOutfitsResponseSchema,
  OutfitBattleResponseSchema,
  OutfitCheckResponseSchema,
  ShopAdviceResponseSchema,
  StylistChatResponseSchema,
  type AnalyzeGarmentsResponse,
  type ColorAnalysisResponse,
  type GenerateOutfitsRequest,
  type GenerateOutfitsResponse,
  type OutfitBattleResponse,
  type OutfitCheckResponse,
  type ShopAdviceRequest,
  type ShopAdviceResponse,
  type StylistChatRequest,
  type StylistChatResponse,
} from '../../src/shared/api';
import type { GarmentAttributes } from '../../src/shared/domain';
import { SEASONS, SUBCATEGORY_INFO } from '../../src/shared/taxonomy';
import { AiBadOutputError } from '../errors';
import { filterKnownIds, sanitizeOutfits } from './outfits';

function strict<Schema extends z.ZodType>(schema: Schema, value: unknown): z.output<Schema> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AiBadOutputError('invalid_shape');
  return parsed.data;
}

/** Attributes with the invariants the schema cannot express: category follows subcategory, seasons are unique and in calendar order. */
function canonicalAttributes(attributes: GarmentAttributes): GarmentAttributes {
  return {
    ...attributes,
    category: SUBCATEGORY_INFO[attributes.subcategory].category,
    seasons: SEASONS.filter((season) => attributes.seasons.includes(season)),
  };
}

/** Validate a garment analysis. An empty list is a valid answer ("no clothing in the photo"). */
export function guardAnalysis(value: unknown): AnalyzeGarmentsResponse {
  const response = strict(AnalyzeGarmentsResponseSchema, value);
  return {
    garments: response.garments.map((garment) => ({
      ...garment,
      attributes: canonicalAttributes(garment.attributes),
    })),
    note: response.note,
  };
}

/**
 * Validate generated outfits against the request. Throws `ai_bad_output` when no outfit survives:
 * an empty answer to "give me outfits" is not a usable result.
 */
export function guardGeneratedOutfits(
  value: unknown,
  request: GenerateOutfitsRequest,
): GenerateOutfitsResponse {
  const response = strict(GenerateOutfitsResponseSchema, value);
  const outfits = sanitizeOutfits(response.outfits, {
    garments: request.garments,
    mustIncludeIds: request.mustIncludeIds,
    avoidItemSets: request.avoidItemSets,
    limit: request.count,
  });
  if (outfits.length === 0) throw new AiBadOutputError('empty');
  return { outfits };
}

/** Validate an outfit check. */
export function guardOutfitCheck(value: unknown): OutfitCheckResponse {
  return strict(OutfitCheckResponseSchema, value);
}

/** Validate an outfit battle. */
export function guardOutfitBattle(value: unknown): OutfitBattleResponse {
  return strict(OutfitBattleResponseSchema, value);
}

/** Validate a colour analysis. Hex values come out upper-case. */
export function guardColorAnalysis(value: unknown): ColorAnalysisResponse {
  return strict(ColorAnalysisResponseSchema, value);
}

/** Validate purchase advice and reduce its id lists to ids from the request. */
export function guardShopAdvice(
  value: unknown,
  request: Pick<ShopAdviceRequest, 'garments'>,
): ShopAdviceResponse {
  const response = strict(ShopAdviceResponseSchema, value);
  const known = new Set(request.garments.map((garment) => garment.id));
  return {
    ...response,
    candidate: canonicalAttributes(response.candidate),
    pairsWithIds: filterKnownIds(response.pairsWithIds, known, response.pairsWithIds.length),
    duplicateIds: filterKnownIds(response.duplicateIds, known, response.duplicateIds.length),
  };
}

/** Validate a chat reply. Outfit cards that break a rule are dropped; the reply itself stands. */
export function guardChat(
  value: unknown,
  request: Pick<StylistChatRequest, 'garments'>,
): StylistChatResponse {
  const response = strict(StylistChatResponseSchema, value);
  return {
    reply: response.reply,
    outfits: sanitizeOutfits(response.outfits, {
      garments: request.garments,
      limit: response.outfits.length,
    }),
  };
}
