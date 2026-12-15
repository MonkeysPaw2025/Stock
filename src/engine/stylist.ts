/**
 * The offline stylist: answers chat messages from rules and the wardrobe alone, for when no AI
 * server is configured or consent has not been given. It parses keywords, never free text, and
 * says so plainly when a question is beyond it.
 */
import type { DayKey, Garment, OutfitContext, StyleProfile, Weather, WearLog } from '@/shared/domain';
import { CATEGORY_LABELS, OCCASION_INFO, type Occasion } from '@/shared/taxonomy';

import { formatDayRelative, isDayKey, weekdayOf } from './dates';
import { diagnoseWardrobe } from './diagnose';
import { generateOutfits, type GeneratedOutfit } from './generate';
import { wardrobeInsights } from './insights';
import { isAvailable, slotOf, SLOT_ORDER, type Slot } from './slots';
import { buildPackingList, MAX_TRIP_DAYS } from './stylistPacking';
import {
  applyWeatherHint,
  detectIntent,
  findMentionedPieces,
  findUnownedKind,
  normalizeText,
  parseDay,
  parseKindQuestion,
  parseOccasion,
  parseTripDays,
  parseWeatherHint,
  UNWORN_QUESTION,
  type PieceMention,
  type StylistIntent,
} from './stylistParse';
import { countNoun, joinList, lowerFirst, occasionPhrase, truncate } from './text';
import { describeWeather, type Units } from './weather';

export type { StylistIntent } from './stylistParse';

/** Input to {@link localStylistReply}. */
export interface LocalStylistOptions {
  /** What the person typed. */
  message: string;
  garments: readonly Garment[];
  profile: StyleProfile | null;
  /** Today's forecast, or `null` when there is none. */
  weather: Weather | null;
  wearLogs: readonly WearLog[];
  today: DayKey;
  /** Seed for outfit variety. Defaults to the day and the message, so the same question gets the same answer that day. */
  seed?: string;
  /** Units for temperatures quoted in the reply. Defaults to metric. */
  units?: Units;
}

/** The offline stylist's answer. */
export interface LocalStylistReply {
  /** Plain text, possibly several lines. At most 6000 characters. */
  reply: string;
  /** Outfits to show as cards under the reply. At most three. */
  outfits: GeneratedOutfit[];
}

/** Example questions the offline stylist understands, for suggestion chips. */
export const LOCAL_STYLIST_PROMPTS: readonly string[] = [
  'What should I wear today?',
  'What should I wear to work tomorrow?',
  'How do I style my favourite jacket?',
  'Pack for 5 days',
  'What is my wardrobe missing?',
  'What do I wear most?',
];

const MAX_OUTFITS = 3;
/** Most pieces one message can ask to wear together (the generate request allows four). */
const MAX_NAMED_PIECES = 4;
const MAX_REPLY_LENGTH = 6000;
const DEFAULT_TRIP_DAYS = 3;

const CAPABILITIES =
  'I can pick outfits for an occasion, a day or the weather, build outfits around a piece or colour you name, write a packing list for a number of days, point out what your wardrobe is missing, and answer questions about your wardrobe stats.';

const SLOT_HEADINGS: Record<Slot, string> = {
  outerwear: 'Outerwear',
  midlayer: 'Layers',
  top: 'Tops',
  onepiece: 'One-pieces',
  bottom: 'Bottoms',
  shoes: 'Shoes',
  accessory: 'Extras',
};

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'] as const;

interface Request {
  options: LocalStylistOptions;
  normalized: string;
  seed: string;
  units: Units;
  names: Map<string, string>;
}

/** "a" or "an" for a garment word, or "any" for one that is already plural ("jeans", "gloves"). */
const article = (word: string): string => (word.endsWith('s') ? 'any' : /^[aeiou]/.test(word) ? 'an' : 'a');

/**
 * Whether a message that names a piece or a colour is asking for outfits. A named piece always is.
 * A colour alone is when it is all the message says ("blue") or it comes with a word that asks for
 * something to wear ("something blue", "an outfit with green", "in navy").
 */
function asksAboutMention(normalized: string, mention: PieceMention): boolean {
  if (mention.by === 'piece') return true;
  if (mention.by !== 'color') return false;
  return normalized.split(' ').length <= 2 || /\b(something|anything|with|in|more)\b/.test(normalized);
}

/** A list of names that may be cut short: "a, b and c" or "a, b, c and 4 more". */
const listWithMore = (shown: readonly string[], more: number): string =>
  more > 0 ? `${shown.join(', ')} and ${more} more` : joinList(shown);

const finish = (reply: string, outfits: GeneratedOutfit[] = []): LocalStylistReply => ({
  reply: truncate(reply.trim(), MAX_REPLY_LENGTH),
  outfits: outfits.slice(0, MAX_OUTFITS),
});

const listOutfit = (outfit: GeneratedOutfit, index: number, names: ReadonlyMap<string, string>): string => {
  const pieces = outfit.itemIds
    .map((id) => names.get(id))
    .filter((name): name is string => name !== undefined);
  return `${index + 1}. ${outfit.name}: ${pieces.join(', ')}.`;
};

function greetingReply(request: Request): LocalStylistReply {
  const name = request.options.profile?.displayName?.trim();
  const hello = name ? `Hi ${name}.` : 'Hi.';
  return finish(
    `${hello} I'm the offline stylist: a set of rules working from your wardrobe, not an AI model. ${CAPABILITIES}`,
  );
}

function helpReply(): LocalStylistReply {
  return finish(
    `I'm the offline stylist. I work from rules and your wardrobe, not an AI model, so I only understand a few kinds of question. ${CAPABILITIES}`,
  );
}

function unknownReply(): LocalStylistReply {
  return finish(`I can't answer that offline. ${CAPABILITIES}`);
}

/** Occasions tried, in this order, when a piece is being styled and no occasion was named. */
const PIECE_OCCASIONS: readonly Occasion[] = ['everyday', 'smart_casual', 'work', 'formal', 'lounge'];

/** The occasion that suits a piece's formality: the day's plan when the piece fits it, else the closest match. */
function occasionForPiece(piece: Garment, planned: Occasion): Occasion {
  const fits = (occasion: Occasion): boolean => {
    const { min, max } = OCCASION_INFO[occasion].formality;
    return piece.formality >= min && piece.formality <= max;
  };
  if (fits(planned)) return planned;
  let best: Occasion = planned;
  let bestGap = Number.POSITIVE_INFINITY;
  for (const occasion of PIECE_OCCASIONS) {
    const gap = Math.abs(OCCASION_INFO[occasion].formality.ideal - piece.formality);
    if (fits(occasion) && gap < bestGap) {
      best = occasion;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * Works out the day, occasion and weather a message is about, with any caveats to pass on. When
 * the message is about a piece and names no occasion, the occasion follows the piece.
 */
function resolveContext(
  request: Request,
  piece: Garment | null,
): { context: OutfitContext; caveats: string[]; dayLabel: string } {
  const { options, normalized } = request;
  const { today, profile } = options;
  const day = parseDay(normalized, today);
  const named = parseOccasion(normalized);
  const planned: Occasion = profile?.weekdayOccasions[weekdayOf(day.date)] ?? 'everyday';
  const occasion: Occasion = named ?? (piece ? occasionForPiece(piece, planned) : planned);
  const caveats: string[] = [];

  let weather: Weather | null = options.weather;
  const hint = parseWeatherHint(normalized);
  if (day.offset >= 2) {
    weather = null;
    if (!hint) caveats.push('I have no forecast for that day, so this ignores the weather.');
  } else if (day.offset === 1 && weather && !hint) {
    caveats.push("I only have today's forecast, so I assumed tomorrow is similar.");
  }
  if (hint) {
    weather = applyWeatherHint(weather, hint, day.date);
    caveats.push(`Going by what you said: ${joinList(hint.words)}.`);
  }

  const relative = formatDayRelative(day.date, today);
  const dayLabel = day.offset >= -1 && day.offset <= 1 ? relative.toLowerCase() : `on ${relative}`;
  return { context: { occasion, weather, date: day.date }, caveats, dayLabel };
}

function cannotBuildReply(garments: readonly Garment[], context: OutfitContext): LocalStylistReply {
  const diagnosis = diagnoseWardrobe(garments, context);
  const reasons =
    diagnosis.missing.length > 0
      ? diagnosis.missing
      : ['Nothing in your wardrobe combines into a complete outfit for this'];
  return finish(`I can't build an outfit yet. ${reasons.join('. ')}.`);
}

function outfitReply(request: Request, mention: PieceMention): LocalStylistReply {
  const { options, normalized, seed, units, names } = request;
  const { garments, profile, wearLogs } = options;
  const { context, caveats, dayLabel } = resolveContext(request, mention.garments[0] ?? null);
  const base = { garments, context, profile, wearLogs };

  let outfits: GeneratedOutfit[] = [];
  let about: string | null = null;
  if (mention.garments.length === 1 && mention.garments[0]) {
    const piece = mention.garments[0];
    about = `your ${lowerFirst(piece.name)}`;
    outfits = generateOutfits({ ...base, seed, count: MAX_OUTFITS, mustIncludeIds: [piece.id] });
  } else if (mention.garments.length > 1) {
    const named = mention.garments.slice(0, MAX_NAMED_PIECES);
    const kinds = new Set(mention.garments.map((garment) => garment.subcategory));
    // Different kinds of piece named together ("my black tee and my navy blazer") are meant to be
    // worn together, so every outfit has to contain all of them.
    if (mention.by === 'piece' && kinds.size > 1) {
      const ids = named.map((garment) => garment.id);
      const together = generateOutfits({ ...base, seed, count: MAX_OUTFITS, mustIncludeIds: ids });
      if (together.length > 0 && together.every((outfit) => ids.every((id) => outfit.itemIds.includes(id)))) {
        outfits = together;
        about = `your ${joinList(named.map((garment) => lowerFirst(garment.name)))}`;
      }
    }
    if (outfits.length === 0) {
      // Several pieces fit the description, or the named ones cannot be worn together: build one
      // outfit around each of the first few.
      if (mention.by === 'color') about = mention.label ?? 'that colour';
      else if (kinds.size > 1)
        about = `your ${named.map((garment) => lowerFirst(garment.name)).join(' or ')}`;
      else about = `your ${mention.label ?? 'pieces'}`;
      const keys: string[] = [];
      for (const piece of mention.garments.filter(isAvailable).slice(0, MAX_OUTFITS)) {
        const [outfit] = generateOutfits({
          ...base,
          seed,
          count: 1,
          mustIncludeIds: [piece.id],
          excludeKeys: keys,
        });
        if (!outfit) continue;
        keys.push(outfit.key);
        outfits.push(outfit);
      }
      outfits.sort((a, b) => b.score.total - a.score.total);
    }
  } else {
    outfits = generateOutfits({ ...base, seed, count: MAX_OUTFITS });
    // The message asked about a kind of piece that is not in the wardrobe: say so, rather than
    // answer as if it had not been mentioned.
    const unowned = findUnownedKind(
      normalized,
      garments.filter((garment) => !garment.archived),
    );
    if (unowned)
      caveats.push(
        `I could not find ${article(unowned)} ${unowned} in your wardrobe, so these are general picks.`,
      );
  }
  if (outfits.length === 0) return cannotBuildReply(garments, context);

  const count = NUMBER_WORDS[outfits.length] ?? String(outfits.length);
  const occasion = occasionPhrase(context.occasion);
  const noun = outfits.length === 1 ? 'option' : 'options';
  const opening = about
    ? `${count} ${outfits.length === 1 ? 'way' : 'ways'} to wear ${about} for ${occasion} ${dayLabel}.`
    : `${count} ${noun} for ${occasion} ${dayLabel}.`;
  const lines = [context.weather ? `${opening} ${describeWeather(context.weather, units)}` : opening];
  outfits.forEach((outfit, index) => lines.push(listOutfit(outfit, index, names)));
  const [first] = outfits;
  if (first)
    // The rationale is honest about weak points, so the lead-in must not promise that it "works".
    lines.push(outfits.length > 1 ? `About the first: ${lowerFirst(first.rationale)}` : first.rationale);
  const hints = diagnoseWardrobe(garments, context).hints;
  if (hints[0]) caveats.push(`${hints[0]}.`);
  if (caveats.length > 0) lines.push(caveats.join(' '));
  return finish(lines.join('\n'), outfits);
}

function packingReply(request: Request): LocalStylistReply {
  const { options, normalized, seed, units } = request;
  const { garments, profile, wearLogs, today } = options;
  const parsedDays = parseTripDays(normalized);
  const days = Math.min(MAX_TRIP_DAYS, Math.max(1, parsedDays ?? DEFAULT_TRIP_DAYS));
  const hint = parseWeatherHint(normalized);
  const weather = hint ? applyWeatherHint(options.weather, hint, today) : options.weather;
  const occasion = parseOccasion(normalized.replace(/\b(trip|holiday|vacation)\b/g, ' ')) ?? 'travel';
  const context: OutfitContext = { occasion, weather, date: today };

  const list = buildPackingList({ days, garments, context, profile, wearLogs, seed });
  if (list.garments.length === 0) return cannotBuildReply(garments, context);

  const lines: string[] = [];
  const length = countNoun(days, 'day');
  const weatherNote = weather
    ? hint
      ? ` Going by what you said: ${joinList(hint.words)}.`
      : ` I packed for weather like today's: ${lowerFirst(describeWeather(weather, units))}`
    : ' I had no forecast, so this assumes mild weather.';
  lines.push(
    `Packing list for ${length}: ${countNoun(list.garments.length, 'piece')} that mix and match.${weatherNote}`,
  );
  for (const slot of SLOT_ORDER) {
    const inSlot = list.garments.filter((garment) => slotOf(garment) === slot);
    if (inSlot.length > 0)
      lines.push(`${SLOT_HEADINGS[slot]}: ${inSlot.map((garment) => garment.name).join(', ')}.`);
  }
  lines.push(`Add underwear and socks for ${length}.`);
  if (parsedDays === null)
    lines.push(`I assumed ${length}. Tell me the number of days for a different length.`);
  else if (parsedDays > MAX_TRIP_DAYS)
    lines.push(
      `I size lists for up to ${MAX_TRIP_DAYS} days. For a longer trip, pack this and plan to do laundry along the way.`,
    );
  if (list.outfits.length > 0)
    lines.push(
      `${NUMBER_WORDS[list.outfits.length] ?? list.outfits.length} outfits from this list are shown below.`,
    );
  return finish(lines.join('\n'), list.outfits);
}

function gapsReply(request: Request): LocalStylistReply {
  const { garments, wearLogs, today } = request.options;
  const insights = wardrobeInsights(garments, wearLogs, today);
  if (insights.activeItems === 0) {
    return finish(
      'Your wardrobe is empty, so everything is missing. Add what you own and I can point out the gaps.',
    );
  }
  if (insights.gaps.length === 0) {
    const summary = insights.byCategory
      .filter((entry) => entry.count > 0)
      .map(
        (entry) =>
          `${entry.count} ${CATEGORY_LABELS[entry.category][entry.count === 1 ? 'singular' : 'plural'].toLowerCase()}`,
      );
    return finish(`No obvious gaps. You have ${joinList(summary)}, which covers the basics for most days.`);
  }
  const top = insights.gaps.slice(0, 4);
  const lines = [
    top.length === 1
      ? 'One thing stands out:'
      : `${NUMBER_WORDS[top.length] ?? top.length} things stand out, most useful first:`,
  ];
  top.forEach((gap, index) => lines.push(`${index + 1}. ${gap}.`));
  lines.push('This is based on what is in your wardrobe, not on trends.');
  return finish(lines.join('\n'));
}

function statsReply(request: Request): LocalStylistReply {
  const { options, normalized, names } = request;
  const { garments, wearLogs, today } = options;
  const insights = wardrobeInsights(garments, wearLogs, today);
  if (insights.activeItems === 0)
    return finish('Your wardrobe is empty, so there are no numbers yet. Add a few pieces first.');
  const nameOf = (id: string): string => names.get(id) ?? 'a removed piece';
  const active = garments.filter((garment) => !garment.archived);

  if (/\b(most worn|wear (the )?most|worn (the )?most)\b/.test(normalized)) {
    if (insights.mostWorn.length === 0)
      return finish('Nothing is logged as worn yet. Log what you wear and I can tell you.');
    const top = insights.mostWorn
      .slice(0, 3)
      .map((entry) => `${nameOf(entry.itemId)} (${countNoun(entry.count, 'wear')})`);
    return finish(`Your most worn: ${joinList(top)}.`);
  }
  if (UNWORN_QUESTION.test(normalized)) {
    if (insights.mostWorn.length === 0)
      return finish(
        'Nothing is logged as worn yet, so every piece counts as unworn. Log what you wear and I can tell you.',
      );
    const parts: string[] = [];
    if (insights.neverWorn.length > 0) {
      const shown = insights.neverWorn.slice(0, 5).map(nameOf);
      const more = insights.neverWorn.length - shown.length;
      parts.push(`Never worn (${insights.neverWorn.length}): ${listWithMore(shown, more)}.`);
    }
    const idle = insights.dormant.filter((entry) => !insights.neverWorn.includes(entry.itemId)).slice(0, 3);
    if (idle.length > 0)
      parts.push(
        `Not worn in a while: ${joinList(idle.map((entry) => `${nameOf(entry.itemId)} (${entry.daysSince} days)`))}.`,
      );
    return finish(
      parts.length > 0 ? parts.join('\n') : 'Everything in your wardrobe has been worn recently.',
    );
  }
  if (/\b(cost per wear|worth|value|how much)\b/.test(normalized)) {
    if (insights.totalValue === null)
      return finish(
        'No prices are saved on your pieces, so I cannot work out value or cost per wear. Add a price to a piece to start.',
      );
    const parts = [`Your priced pieces add up to ${insights.totalValue.toFixed(2)}.`];
    const best = insights.costPerWear
      .slice(0, 3)
      .map((entry) => `${nameOf(entry.itemId)} (${entry.value.toFixed(2)} per wear)`);
    if (best.length > 0) parts.push(`Best value so far: ${joinList(best)}.`);
    else parts.push('None of the priced pieces has a wear logged yet, so there is no cost per wear.');
    return finish(parts.join(' '));
  }
  if (/\bcolou?rs?\b/.test(normalized)) {
    const top = insights.colors.slice(0, 4).map((entry) => `${entry.name.toLowerCase()} (${entry.count})`);
    return finish(
      `Your main colours: ${joinList(top)}. ${Math.round(insights.neutralShare * 100)}% of your pieces are neutrals.`,
    );
  }
  if (/\bhow many\b/.test(normalized)) {
    const kind = parseKindQuestion(normalized);
    if (kind) {
      const matching = active.filter(kind.matches);
      if (matching.length === 0) return finish(`You have ${kind.describe(0)} in your wardrobe.`);
      const shown = matching.slice(0, 6).map((garment) => garment.name);
      const more = matching.length - shown.length;
      return finish(`You have ${kind.describe(matching.length)}: ${listWithMore(shown, more)}.`);
    }
  }

  const categories = insights.byCategory
    .filter((entry) => entry.count > 0)
    .map(
      (entry) =>
        `${entry.count} ${CATEGORY_LABELS[entry.category][entry.count === 1 ? 'singular' : 'plural'].toLowerCase()}`,
    );
  const parts = [`You have ${countNoun(insights.activeItems, 'piece')}: ${joinList(categories)}.`];
  const [favourite] = insights.mostWorn;
  if (favourite)
    parts.push(`Most worn: ${nameOf(favourite.itemId)} (${countNoun(favourite.count, 'wear')}).`);
  parts.push(`${countNoun(insights.wearsLast30Days, 'outfit')} logged in the last 30 days.`);
  if (insights.neverWorn.length > 0 && insights.mostWorn.length > 0)
    parts.push(`${countNoun(insights.neverWorn.length, 'piece')} never worn.`);
  return finish(parts.join(' '));
}

/**
 * Which kind of question the offline stylist takes a message to be. Useful for tests and for
 * deciding whether a message is worth sending to the server instead.
 */
export function detectStylistIntent(message: string, garments: readonly Garment[] = []): StylistIntent {
  const normalized = normalizeText(message);
  const mention = findMentionedPieces(
    normalized,
    garments.filter((garment) => !garment.archived),
  );
  const cue =
    parseOccasion(normalized) !== null ||
    parseWeatherHint(normalized) !== null ||
    /\b(today|tonight|tomorrow)\b/.test(normalized);
  return detectIntent(normalized, cue, asksAboutMention(normalized, mention));
}

/**
 * Answers a chat message without any server, from keyword rules and the wardrobe.
 *
 * Understood, in order of precedence:
 * - packing: "pack for 5 days", "what do I take for a long weekend" (3 days when no length is given);
 * - stats: "how many shoes do I have", "what do I wear most", "what have I never worn", "cost per
 *   wear", "what colours do I own";
 * - gaps: "what am I missing", "what should I buy next";
 * - outfits: "what should I wear", optionally with an occasion ("to work", "for a wedding"), a day
 *   ("tomorrow", "on Friday") or weather words ("it's cold and raining"), and outfits around a
 *   named piece or colour ("how do I style my olive jacket", "something with blue"). Pieces of
 *   different kinds named together ("my black tee and my navy blazer") are worn together; a kind
 *   of piece that is not in the wardrobe is pointed out;
 * - greeting and help.
 *
 * Anything else gets a short, honest reply listing what it can do. Replies are concise, name real
 * pieces, state their assumptions (no forecast for a future day, weather taken from the message),
 * and never claim to come from an AI model. When no occasion is named, the profile's plan for
 * that weekday is used.
 *
 * Deterministic: the same options give the same reply. Throws RangeError if `today` is not a real
 * `YYYY-MM-DD` day.
 */
export function localStylistReply(options: LocalStylistOptions): LocalStylistReply {
  if (!isDayKey(options.today)) throw new RangeError(`Invalid day key: ${JSON.stringify(options.today)}`);
  const normalized = normalizeText(options.message);
  const request: Request = {
    options,
    normalized,
    seed: options.seed ?? `${options.today}|${normalized}`,
    units: options.units ?? 'metric',
    names: new Map(options.garments.map((garment) => [garment.id, garment.name])),
  };

  const wearable = options.garments.filter((garment) => !garment.archived);
  const mention = findMentionedPieces(normalized, wearable);
  const cue =
    parseOccasion(normalized) !== null ||
    parseWeatherHint(normalized) !== null ||
    /\b(today|tonight|tomorrow)\b/.test(normalized);
  const intent = detectIntent(normalized, cue, asksAboutMention(normalized, mention));

  switch (intent) {
    case 'greeting':
      return greetingReply(request);
    case 'help':
      return helpReply();
    case 'packing':
      return packingReply(request);
    case 'gaps':
      return gapsReply(request);
    case 'stats':
      return statsReply(request);
    case 'outfit':
      return outfitReply(request, mention);
    case 'unknown':
      return unknownReply();
  }
}
