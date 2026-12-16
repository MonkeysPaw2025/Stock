/**
 * Outfit suggestions as one type, whatever produced them. Pure.
 *
 * The engine and the server both propose outfits. A screen should not care which: it shows an
 * `OutfitSuggestion`, whose score always comes from the on-device engine (so 82 means the same
 * thing everywhere) and whose `source` says where the idea came from.
 *
 * Server outfits are checked against the wardrobe before anything is shown. One that names a
 * garment the wardrobe does not have, or that is left with fewer than two pieces, is dropped
 * whole. Nothing is patched up: a repaired outfit would be the app's invention presented as the
 * stylist's.
 */
import { generateOutfits, outfitKey, scoreOutfit, toGarmentSummaries, toProfileSummary } from '@/engine';
import type { GeneratedOutfit } from '@/engine';
import type { AiOutfit, GenerateOutfitsRequest } from '@/shared/api';
import type { DayKey, Garment, OutfitContext, OutfitScore, StyleProfile, WearLog } from '@/shared/domain';

import { contextForRequest, suggestionSeed } from './context';

/** Fewest pieces a saved outfit, and an outfit card from the server, can have. */
export const MIN_SAVED_OUTFIT_ITEMS = 2;

/** Where a suggestion came from. A subset of the domain's `OutfitSource`, so it can be saved as it is. */
export type SuggestionSource = 'engine' | 'ai';

/** One outfit idea, ready to show, score, save, wear or plan. */
export interface OutfitSuggestion {
  /** Identity of the set of pieces: `outfitKey(itemIds)`. Stable as a React key. */
  key: string;
  /** Garment ids, every one of them in the wardrobe it was validated against. No duplicates. */
  itemIds: string[];
  name: string;
  rationale: string;
  /** The on-device engine's score for the context it was suggested for. */
  score: OutfitScore;
  source: SuggestionSource;
}

/** An engine outfit as a suggestion. The engine already scored it. */
export function suggestionFromGenerated(outfit: GeneratedOutfit): OutfitSuggestion {
  return {
    key: outfit.key,
    itemIds: [...outfit.itemIds],
    name: outfit.name,
    rationale: outfit.rationale,
    score: outfit.score,
    source: 'engine',
  };
}

/** Why an outfit card was not turned into a suggestion. */
export type DroppedOutfitReason = 'unknown_garment' | 'too_few_pieces' | 'duplicate';

/** What {@link toSuggestions} returns. */
export interface SuggestionResult {
  suggestions: OutfitSuggestion[];
  /** Cards that were left out, in input order, with the reason. */
  dropped: { name: string; reason: DroppedOutfitReason }[];
}

/** What {@link toSuggestions} validates and scores against. */
export interface SuggestionOptions {
  /** The wardrobe. An outfit may only use these garments. */
  garments: readonly Garment[];
  context: OutfitContext;
  profile?: StyleProfile | null;
  source: SuggestionSource;
  /** Keys that must not come back (already on screen), so the result has no repeats of them. */
  excludeKeys?: readonly string[];
}

/**
 * Turns outfit cards (`{ name, itemIds, rationale }`, from the server or from a stored chat
 * message) into suggestions: validates each against the wardrobe, scores it with the engine and
 * drops what cannot be shown honestly.
 *
 * Dropped, never repaired:
 * - a card naming an id that is not in `garments` (`unknown_garment`);
 * - a card with fewer than two distinct pieces (`too_few_pieces`);
 * - a card whose set of pieces repeats an earlier card or an excluded key (`duplicate`).
 *
 * Order is kept. A repeated id inside one card counts once.
 */
export function toSuggestions(
  outfits: readonly Pick<AiOutfit, 'name' | 'itemIds' | 'rationale'>[],
  options: SuggestionOptions,
): SuggestionResult {
  const index = new Map(options.garments.map((garment) => [garment.id, garment]));
  const seen = new Set(options.excludeKeys ?? []);
  const suggestions: OutfitSuggestion[] = [];
  const dropped: SuggestionResult['dropped'] = [];

  for (const outfit of outfits) {
    const itemIds = [...new Set(outfit.itemIds)];
    const items: Garment[] = [];
    let unknown = false;
    for (const id of itemIds) {
      const garment = index.get(id);
      if (garment) items.push(garment);
      else unknown = true;
    }
    if (unknown) {
      dropped.push({ name: outfit.name, reason: 'unknown_garment' });
      continue;
    }
    if (itemIds.length < MIN_SAVED_OUTFIT_ITEMS) {
      dropped.push({ name: outfit.name, reason: 'too_few_pieces' });
      continue;
    }
    const key = outfitKey(itemIds);
    if (seen.has(key)) {
      dropped.push({ name: outfit.name, reason: 'duplicate' });
      continue;
    }
    seen.add(key);
    suggestions.push({
      key,
      itemIds,
      name: outfit.name,
      rationale: outfit.rationale,
      score: scoreOutfit(items, options.context, options.profile ?? null),
      source: options.source,
    });
  }
  return { suggestions, dropped };
}

/** Whether a set of pieces can be saved as an outfit (at least two distinct pieces). */
export function canSaveOutfit(itemIds: readonly string[]): boolean {
  return new Set(itemIds).size >= MIN_SAVED_OUTFIT_ITEMS;
}

// ---------------------------------------------------------------------------------------------
// Asking the server
// ---------------------------------------------------------------------------------------------

/** Limits of `GenerateOutfitsRequest`, from the wire contract. */
const MAX_REQUEST_COUNT = 6;
const MAX_MUST_INCLUDE = 4;
const MAX_AVOID_SETS = 20;
const MAX_AVOID_SET_SIZE = 10;
/** The server refuses to style fewer garments than this. */
export const MIN_GARMENTS_FOR_SERVER = 2;

/** What {@link buildGenerateRequest} needs. */
export interface GenerateRequestOptions {
  garments: readonly Garment[];
  wearLogs: readonly WearLog[];
  profile: StyleProfile | null;
  context: OutfitContext;
  /** The day the request is made, for "days since last worn". */
  today: DayKey;
  /** How many outfits to ask for. Clamped to 1..6. */
  count: number;
  mustIncludeIds?: readonly string[];
  /** Sets of pieces already shown to the user. The most recent 20 are sent. */
  shownItemSets?: readonly (readonly string[])[];
}

/**
 * Builds the request for `api.generateOutfits`, inside every limit the contract and the server
 * set, or returns `null` when there is nothing worth sending (fewer than two available pieces).
 *
 * Only available garments are sent (not archived, not in the laundry), as summaries: no photos,
 * prices, brands or notes. Required pieces that are not among them are left out, because the
 * server rejects an id it was not given. The forecast goes without the name of the place.
 */
export function buildGenerateRequest(options: GenerateRequestOptions): GenerateOutfitsRequest | null {
  const garments = toGarmentSummaries(options.garments, options.wearLogs, options.today);
  if (garments.length < MIN_GARMENTS_FOR_SERVER) return null;
  const sent = new Set(garments.map((garment) => garment.id));
  const count = Number.isFinite(options.count) ? Math.round(options.count) : 1;

  return {
    garments,
    context: contextForRequest(options.context),
    profile: options.profile ? toProfileSummary(options.profile) : null,
    count: Math.min(MAX_REQUEST_COUNT, Math.max(1, count)),
    mustIncludeIds: [...new Set(options.mustIncludeIds ?? [])]
      .filter((id) => sent.has(id))
      .slice(0, MAX_MUST_INCLUDE),
    avoidItemSets: (options.shownItemSets ?? [])
      .filter((set) => set.length > 0 && set.length <= MAX_AVOID_SET_SIZE)
      .slice(-MAX_AVOID_SETS)
      .map((set) => [...set]),
  };
}

/** Required pieces the server would not receive (in the laundry, archived or gone), by id. */
export function unavailableMustIncludeIds(
  mustIncludeIds: readonly string[],
  request: Pick<GenerateOutfitsRequest, 'mustIncludeIds'>,
): string[] {
  const kept = new Set(request.mustIncludeIds);
  return [...new Set(mustIncludeIds)].filter((id) => !kept.has(id));
}

// ---------------------------------------------------------------------------------------------
// Pages of engine suggestions ("show me different ones")
// ---------------------------------------------------------------------------------------------

/** Everything a page of engine suggestions is computed from. */
export interface SuggestionPageInput {
  garments: readonly Garment[];
  context: OutfitContext;
  profile: StyleProfile | null;
  wearLogs: readonly WearLog[];
  /** Outfits per page. */
  count: number;
  mustIncludeIds: readonly string[];
  /** 0 for the day's first suggestions, one more for each "show me different ones". */
  round: number;
  /** Sets of pieces shown on earlier pages. They do not come back. */
  shownItemSets: readonly (readonly string[])[];
}

/**
 * One page of suggestions from the on-device engine. Deterministic: the same input gives the
 * same page, and round 0 with nothing shown is what every screen gets for that day and occasion.
 */
export function engineSuggestionPage(input: SuggestionPageInput): OutfitSuggestion[] {
  return generateOutfits({
    garments: input.garments,
    context: input.context,
    profile: input.profile,
    wearLogs: input.wearLogs,
    count: input.count,
    seed: suggestionSeed(input.context, input.round),
    mustIncludeIds: input.mustIncludeIds,
    excludeKeys: input.shownItemSets.map((set) => outfitKey(set)),
  }).map(suggestionFromGenerated);
}

/**
 * What asking for different outfits led to:
 * - `different`: a new page of outfits that were not shown before.
 * - `started_over`: every combination has been shown; the first page is back.
 * - `nothing_else`: the outfits on screen are all there is for this day and occasion.
 */
export type ShowDifferentResult = 'different' | 'started_over' | 'nothing_else';

/** Words for a toast after "show me different ones", or `null` when the new outfits speak for themselves. */
export const SHOW_DIFFERENT_MESSAGES: Record<ShowDifferentResult, string | null> = {
  different: null,
  started_over: 'That was every combination. Back to the first ones.',
  nothing_else: 'These are all the outfits your wardrobe makes for this.',
};

/** Where paging goes next. */
export interface NextSuggestionPage {
  result: ShowDifferentResult;
  round: number;
  shownItemSets: string[][];
}

/**
 * Works out the page after the one on screen. The outfits on screen (`current`, from the engine
 * or the server) join the shown sets. When the engine has nothing new left, paging starts over
 * from round 0, unless the screen is already showing the first engine page, in which case
 * there is nothing else to show.
 */
export function nextSuggestionPage(
  input: SuggestionPageInput,
  current: readonly Pick<OutfitSuggestion, 'itemIds' | 'source'>[],
): NextSuggestionPage {
  const shownItemSets = [
    ...input.shownItemSets.map((set) => [...set]),
    ...current.map((entry) => [...entry.itemIds]),
  ];
  const round = input.round + 1;
  if (engineSuggestionPage({ ...input, round, shownItemSets }).length > 0) {
    return { result: 'different', round, shownItemSets };
  }
  const onFirstEnginePage =
    input.round === 0 &&
    input.shownItemSets.length === 0 &&
    current.every((entry) => entry.source === 'engine');
  return { result: onFirstEnginePage ? 'nothing_else' : 'started_over', round: 0, shownItemSets: [] };
}
