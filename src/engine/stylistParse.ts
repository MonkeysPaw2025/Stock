/**
 * Keyword parsing for the offline stylist: what is being asked, for which day and occasion, with
 * what weather in mind, and about which pieces. Internal to the engine.
 */
import type { DayKey, Garment, Weather } from '@/shared/domain';
import { NAMED_COLORS, SUBCATEGORIES, type Occasion, type Subcategory } from '@/shared/taxonomy';

import { colorName } from './color';
import { addDays, weekdayOf } from './dates';
import { colorWord, countOfKind, kindWord } from './text';

/** What an offline message is asking for. */
export type StylistIntent = 'greeting' | 'help' | 'outfit' | 'packing' | 'gaps' | 'stats' | 'unknown';

/** Multi-word garment terms folded into single tokens before matching. */
const PHRASE_REWRITES: readonly (readonly [RegExp, string])[] = [
  [/\bt[- ]?shirts?\b/g, 'tshirt'],
  [/\btees?\b/g, 'tshirt'],
  [/\blong[- ]sleeved?s?\b/g, 'longsleeve'],
  [/\broll[- ]?necks?\b/g, 'turtleneck'],
  [/\bturtle[- ]necks?\b/g, 'turtleneck'],
  [/\brain[- ](?:jacket|coat|shell)s?\b/g, 'raincoat'],
  [/\bdress[- ]shoes\b/g, 'oxfords'],
  [/\bsmart[- ]casual\b/g, 'smartcasual'],
  [/\bnight[- ]out\b/g, 'nightout'],
  [/\bblack[- ]tie\b/g, 'blacktie'],
  [/\broad[- ]trip\b/g, 'roadtrip'],
  [/\bgr[ae]y\b/g, 'grey'],
  [/\bjewell?ery\b/g, 'jewelry'],
];

/** Words people use for each kind of garment, already singular. */
const KIND_WORDS: Record<Subcategory, readonly string[]> = {
  tshirt: ['tshirt'],
  longsleeve: ['longsleeve'],
  polo: ['polo'],
  shirt: ['shirt', 'button-down'],
  blouse: ['blouse'],
  tank: ['tank', 'singlet'],
  turtleneck: ['turtleneck'],
  sweater: ['sweater', 'jumper', 'pullover', 'knit'],
  cardigan: ['cardigan'],
  hoodie: ['hoodie', 'hoody'],
  sweatshirt: ['sweatshirt', 'crewneck'],
  jeans: ['jean', 'denim'],
  trousers: ['trouser', 'pant', 'slack'],
  chinos: ['chino', 'khaki'],
  shorts: ['short'],
  skirt: ['skirt'],
  leggings: ['legging'],
  joggers: ['jogger', 'sweatpant', 'trackpant'],
  dress: ['dress'],
  jumpsuit: ['jumpsuit'],
  blazer: ['blazer', 'sportcoat'],
  jacket: ['jacket'],
  overshirt: ['overshirt', 'shacket'],
  vest: ['vest', 'gilet', 'waistcoat'],
  coat: ['coat', 'overcoat'],
  parka: ['parka', 'puffer'],
  raincoat: ['raincoat', 'shell'],
  sneakers: ['sneaker', 'trainer'],
  boots: ['boot'],
  loafers: ['loafer'],
  dress_shoes: ['oxford', 'brogue', 'derby'],
  sandals: ['sandal'],
  heels: ['heel'],
  flats: ['flat'],
  bag: ['bag', 'backpack', 'tote'],
  belt: ['belt'],
  hat: ['hat', 'cap'],
  beanie: ['beanie'],
  scarf: ['scarf'],
  gloves: ['glove'],
  watch: ['watch'],
  jewelry: ['jewelry', 'necklace', 'bracelet', 'earring'],
  sunglasses: ['sunglass', 'shade'],
  tie: ['tie'],
};

/** Words that often sit next to a garment name without identifying it. */
const FILLER_WORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'the',
  'my',
  'your',
  'our',
  'and',
  'or',
  'of',
  'in',
  'on',
  'to',
  'for',
  'with',
  'i',
  'me',
  'do',
  'does',
  'how',
  'what',
  'which',
  'should',
  'can',
  'could',
  'would',
  'is',
  'are',
  'it',
  'this',
  'that',
  'some',
  'something',
]);

/** Reduces a plural to its singular closely enough for matching: "dresses", "watches", "scarves", "jeans". */
function stem(word: string): string {
  if (word.length <= 3) return word;
  if (word === 'scarves') return 'scarf';
  if (/(ss|sh|ch|x)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** Lower-cases, folds known phrases and strips punctuation, keeping hyphens and digits. */
export function normalizeText(text: string): string {
  let result = text.toLowerCase().replace(/[‘’]/g, "'");
  for (const [pattern, replacement] of PHRASE_REWRITES) result = result.replace(pattern, replacement);
  return result
    .replace(/[^a-z0-9'\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Word tokens of already normalised text, as written (not stemmed). */
function words(normalized: string): string[] {
  return normalized
    .split(' ')
    .map((token) => token.replace(/^['-]+|['-]+$/g, ''))
    .filter((token) => token.length > 0);
}

/** Stemmed word tokens of already normalised text. */
export function tokenize(normalized: string): string[] {
  return words(normalized).map(stem);
}

/**
 * Garment words whose singular is an everyday word: only the plural names the garment. "Shorts"
 * are shorts; "short on time" and "a flat white" are not.
 */
const PLURAL_ONLY_WORDS: ReadonlySet<string> = new Set(['short', 'flat']);

/**
 * Garment words used as verbs or in set phrases, which do not name a piece: "how should I dress
 * for work", "dress me", "watch out", "tie it together".
 */
const NOT_A_PIECE: readonly RegExp[] = [
  /\b(?:to|i|we|you|should|shall|can|could|would|do|must|might|gonna|wanna) dress\b/g,
  /\bdress (?:me|myself|up|down|code|well|better|like|smart|smartly|casually|warm|warmly|appropriately)\b/g,
  /\b(?:to|i|we|you|should|can|could|will) watch\b/g,
  /\bwatch (?:out|me|over)\b/g,
  /\b(?:to|i|we|you|should|can|could) tie\b/g,
  /\btie (?:it|this|that|them|everything|things|up|together)\b/g,
  /\bhead over heels\b/g,
];

/** The words of a message that can name a garment: stemmed, with verb uses and set phrases removed. */
function pieceTokens(normalized: string): Set<string> {
  let text = normalized;
  for (const pattern of NOT_A_PIECE) text = text.replace(pattern, ' ');
  const tokens = new Set<string>();
  for (const word of words(text)) {
    const stemmed = stem(word);
    if (PLURAL_ONLY_WORDS.has(stemmed) && word === stemmed) continue;
    tokens.add(stemmed);
  }
  return tokens;
}

const has = (text: string, pattern: RegExp): boolean => pattern.test(text);

const PACKING = /\b(pack|packing|suitcase|luggage|carry-on|trip|holiday|vacation|getaway|roadtrip)\b/;
const GAPS =
  /\b(missing|gaps?|lacking|buy|shop for|shopping list|purchase|invest in|add to my wardrobe|need more)\b/;
/** Questions about pieces that are not getting worn. */
export const UNWORN_QUESTION =
  /\b(least worn|unworn|(wear|worn) (the )?least|(never|not|haven't|havent|have not|don't|dont|do not|rarely|hardly) (i |we )?(ever )?(worn|wear|wore))\b/;
const STATS =
  /\b(how many|how much|most worn|(wear|worn) (the )?most|cost per wear|worth|value|stats|statistics|insights|numbers|colou?rs? do i)\b/;
const IDENTITY =
  /\b(what can you do|what do you do|how do you work|who are you|what are you|are you (an? )?(ai|bot|robot|human|real|person)|your name)\b/;
const OUTFIT =
  /\b(wear|wearing|outfit|outfits|dress|dressed|look|looks|style|styling|suggest|suggestion|recommend|pick|choose|put on|put together|goes with|go with|match|pair|combine|ideas?|options?)\b/;
const GREETING = /^(hi|hello|hey|hiya|yo|howdy|good (morning|afternoon|evening))\b/;
const HELP = /\b(help|instructions|guide)\b/;

/** Classifies a message that was already normalised. Occasion, day or weather words alone also count as an outfit request. */
export function detectIntent(
  normalized: string,
  hasContextCue: boolean,
  mentionsPiece: boolean,
): StylistIntent {
  if (normalized.length === 0) return 'help';
  if (has(normalized, PACKING)) return 'packing';
  if (has(normalized, STATS) || has(normalized, UNWORN_QUESTION)) return 'stats';
  if (has(normalized, GAPS)) return 'gaps';
  if (has(normalized, IDENTITY)) return 'help';
  if (has(normalized, OUTFIT) || mentionsPiece) return 'outfit';
  if (has(normalized, GREETING) && normalized.split(' ').length <= 4) return 'greeting';
  if (hasContextCue) return 'outfit';
  if (has(normalized, HELP)) return 'help';
  if (has(normalized, GREETING)) return 'greeting';
  return 'unknown';
}

/** Occasion keywords, most specific first: the first match wins. */
const OCCASION_PATTERNS: readonly (readonly [RegExp, Occasion])[] = [
  [/\b(wedding|formal|ceremony|blacktie|funeral|gala|graduation|christening)\b/, 'formal'],
  [/\b(interview|office|meeting|client|presentation|conference|business)\b/, 'work'],
  [/\b(errands?|coffee|school|class|uni|university|groceries)\b/, 'everyday'],
  [
    /\b(gym|run|running|jog|jogging|hike|hiking|workout|training|yoga|sport|sports|cycling|tennis)\b/,
    'active',
  ],
  [/\b(date|anniversary|romantic)\b/, 'date'],
  [/\b(party|nightout|club|clubbing|birthday|bar|concert|gig)\b/, 'party'],
  [/\b(flight|airport|plane|train|travel|travell?ing|roadtrip|journey)\b/, 'travel'],
  [/\b(home|lounge|lounging|sofa|couch|lazy|cosy|cozy|pyjamas?)\b/, 'lounge'],
  [/\b(dinner|restaurant|brunch|lunch|drinks|smartcasual|theatre|theater|gallery)\b/, 'smart_casual'],
  [/\b(work|working)\b/, 'work'],
  [/\b(casual|everyday|weekend|relaxed)\b/, 'everyday'],
];

/** The occasion a message names, or `null` when it names none. */
export function parseOccasion(normalized: string): Occasion | null {
  for (const [pattern, occasion] of OCCASION_PATTERNS) {
    if (pattern.test(normalized)) return occasion;
  }
  return null;
}

/**
 * Weekdays, index 0 = Sunday. A full name always counts. An abbreviation only counts after a word
 * that points at a day ("on sat", "this fri", "next tues"), because "sun", "sat" and "wed" are
 * also ordinary words: "in the sun" is not Sunday.
 */
const DAY_CUE = '(?:on|this|next|by|until|till|til|coming)';
const weekdayPattern = (full: string, abbreviation: string): RegExp =>
  new RegExp(`\\b${full}s?\\b|\\b${DAY_CUE} ${abbreviation}\\b`);
const WEEKDAY_PATTERNS: readonly RegExp[] = [
  weekdayPattern('sunday', 'sun'),
  weekdayPattern('monday', 'mon'),
  weekdayPattern('tuesday', 'tues?'),
  weekdayPattern('wednesday', 'weds?'),
  weekdayPattern('thursday', 'thur?s?'),
  weekdayPattern('friday', 'fri'),
  weekdayPattern('saturday', 'sat'),
];

/** The day a message refers to and whether it said so explicitly. Defaults to today. */
export function parseDay(
  normalized: string,
  today: DayKey,
): { date: DayKey; offset: number; explicit: boolean } {
  if (/\bday after tomorrow\b/.test(normalized))
    return { date: addDays(today, 2), offset: 2, explicit: true };
  if (/\b(tomorrow|tmrw)\b/.test(normalized)) return { date: addDays(today, 1), offset: 1, explicit: true };
  if (/\b(today|tonight|this (morning|afternoon|evening)|now)\b/.test(normalized))
    return { date: today, offset: 0, explicit: true };
  const todayWeekday = weekdayOf(today);
  for (let weekday = 0; weekday < WEEKDAY_PATTERNS.length; weekday += 1) {
    const pattern = WEEKDAY_PATTERNS[weekday];
    if (!pattern || !pattern.test(normalized)) continue;
    // A named weekday means its next occurrence; naming today's weekday means a week from now.
    const offset = (weekday - todayWeekday + 7) % 7 || 7;
    return { date: addDays(today, offset), offset, explicit: true };
  }
  if (/\bweekend\b/.test(normalized)) {
    const offset = todayWeekday === 6 || todayWeekday === 0 ? 0 : 6 - todayWeekday;
    return { date: addDays(today, offset), offset, explicit: true };
  }
  return { date: today, offset: 0, explicit: false };
}

/** Weather a message describes in words, as changes to apply on top of a forecast. */
export interface WeatherHint {
  feelsLikeC: number | null;
  condition: Weather['condition'] | null;
  /** The words to echo back, for example "cold and rainy". */
  words: string[];
}

/** Reads weather words from a message. Returns `null` when it has none. */
export function parseWeatherHint(normalized: string): WeatherHint | null {
  const hint: WeatherHint = { feelsLikeC: null, condition: null, words: [] };
  const temperature: readonly (readonly [RegExp, number, string])[] = [
    [/\b(freezing|icy|frosty|frost|sub-zero)\b/, -3, 'freezing'],
    [/\b(cold|chilly|wintry)\b/, 4, 'cold'],
    [/\b(cool|fresh|brisk|crisp)\b/, 12, 'cool'],
    [/\bmild\b/, 17, 'mild'],
    [/\b(hot|heatwave|boiling|scorching|sweltering|humid)\b/, 30, 'hot'],
    [/\bwarm\b/, 24, 'warm'],
  ];
  for (const [pattern, value, word] of temperature) {
    if (pattern.test(normalized)) {
      hint.feelsLikeC = value;
      hint.words.push(word);
      break;
    }
  }
  if (/\b(snow|snowing|snowy|sleet)\b/.test(normalized)) {
    hint.condition = 'snow';
    hint.feelsLikeC ??= -1;
    hint.words.push('snowy');
  } else if (/\b(storm|stormy|thunder|thunderstorm)\b/.test(normalized)) {
    hint.condition = 'storm';
    hint.words.push('stormy');
  } else if (/\b(rain|raining|rainy|wet|showers?|pouring|drizzle|drizzly)\b/.test(normalized)) {
    hint.condition = 'rain';
    hint.words.push('rainy');
  } else if (/\b(sunny|sunshine|sun|clear skies)\b/.test(normalized)) {
    hint.condition = 'clear';
    hint.words.push('sunny');
  }
  return hint.words.length > 0 ? hint : null;
}

/** Builds the weather to plan for from a forecast (possibly absent) and what the message said. */
export function applyWeatherHint(base: Weather | null, hint: WeatherHint, date: DayKey): Weather {
  const feelsLikeC = hint.feelsLikeC ?? base?.feelsLikeC ?? 17;
  const condition = hint.condition ?? base?.condition ?? 'partly_cloudy';
  const wet =
    condition === 'rain' || condition === 'snow' || condition === 'storm' || condition === 'drizzle';
  const keepRain = hint.condition === null && base !== null;
  return {
    temperatureC: hint.feelsLikeC ?? base?.temperatureC ?? feelsLikeC,
    feelsLikeC,
    highC: hint.feelsLikeC !== null ? feelsLikeC + 2 : (base?.highC ?? feelsLikeC + 2),
    lowC: hint.feelsLikeC !== null ? feelsLikeC - 3 : (base?.lowC ?? feelsLikeC - 3),
    precipitationProbability: keepRain ? (base?.precipitationProbability ?? 5) : wet ? 85 : 5,
    precipitationMm: keepRain ? (base?.precipitationMm ?? 0) : wet ? 5 : 0,
    windKph: base?.windKph ?? 8,
    condition,
    isDay: base?.isDay ?? true,
    locationName: base?.locationName ?? null,
    fetchedAt: base?.fetchedAt ?? `${date}T12:00:00.000Z`,
  };
}

/** How many days a trip lasts, read from phrases such as "5 days", "3 nights", "a week", "long weekend". */
export function parseTripDays(normalized: string): number | null {
  const words: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    twelve: 12,
    fourteen: 14,
  };
  const numeric = /\b(\d{1,2})[- ]?(day|days|night|nights|week|weeks)\b/.exec(normalized);
  if (numeric) {
    const count = Number(numeric[1]);
    const unit = numeric[2] ?? 'day';
    if (unit.startsWith('week')) return count * 7;
    return unit.startsWith('night') ? count + 1 : count;
  }
  const worded =
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen)[- ](day|days|night|nights|week|weeks)\b/.exec(
      normalized,
    );
  if (worded) {
    const count = words[worded[1] ?? ''] ?? 1;
    const unit = worded[2] ?? 'day';
    if (unit.startsWith('week')) return count * 7;
    return unit.startsWith('night') ? count + 1 : count;
  }
  if (/\bfortnight\b/.test(normalized)) return 14;
  if (/\blong weekend\b/.test(normalized)) return 3;
  if (/\bweekend\b/.test(normalized)) return 2;
  if (/\b(a|one|the) week\b/.test(normalized)) return 7;
  if (/\bovernight\b/.test(normalized)) return 2;
  return null;
}

/** Garments a message refers to. */
export interface PieceMention {
  /** The garments that match best, all equally well. Empty when the message names no piece. */
  garments: Garment[];
  /** How the match was made: by naming a kind of garment, or only a colour. */
  by: 'piece' | 'color' | null;
  /** Words to echo back, for example "olive field jacket" or "blue". */
  label: string | null;
}

const COLOR_TOKENS: ReadonlySet<string> = new Set(
  NAMED_COLORS.flatMap((entry) => entry.name.toLowerCase().split(' ')).filter((word) => word !== 'light'),
);

/**
 * Finds the garments a message is about.
 *
 * A garment is named when the message contains a word for its kind ("jacket", "trainers") and that
 * garment scores best on kind, name and colour words together: "my olive jacket" picks the olive
 * field jacket over the black leather one. Two words of its name are also enough ("penny
 * loafers"). When no garment is named but a colour is, every piece in that colour matches.
 */
export function findMentionedPieces(normalized: string, garments: readonly Garment[]): PieceMention {
  const tokens = pieceTokens(normalized);
  let bestScore = 0;
  let best: Garment[] = [];
  for (const garment of garments) {
    const nameTokens = tokenize(normalizeText(garment.name)).filter((token) => !FILLER_WORDS.has(token));
    const kindTokens = new Set([
      ...KIND_WORDS[garment.subcategory],
      ...tokenize(normalizeText(kindWord(garment))),
    ]);
    const colorTokens = tokenize(normalizeText(colorWord(garment)));
    let nameHits = 0;
    for (const token of new Set(nameTokens)) if (tokens.has(token)) nameHits += 1;
    let kindHit = false;
    for (const token of kindTokens) if (tokens.has(token)) kindHit = true;
    const colorHit = colorTokens.length > 0 && colorTokens.every((token) => tokens.has(token));
    if (!kindHit && nameHits < 2) continue;
    const score = nameHits * 2 + (kindHit ? 2 : 0) + (colorHit ? 1 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = [garment];
    } else if (score === bestScore) {
      best.push(garment);
    }
  }
  if (best.length > 0) {
    const [first] = best;
    const label = best.length === 1 && first ? first.name.toLowerCase() : first ? kindWord(first) : null;
    return { garments: best, by: 'piece', label };
  }

  const colors = [...tokens].filter((token) => COLOR_TOKENS.has(token));
  if (colors.length > 0) {
    const matches = garments.filter((garment) => {
      const hex = garment.colors[0]?.hex;
      const words = new Set([
        ...tokenize(normalizeText(colorWord(garment))),
        ...(hex ? tokenize(normalizeText(colorName(hex))) : []),
      ]);
      return colors.some((color) => words.has(color));
    });
    if (matches.length > 0) return { garments: matches, by: 'color', label: colors.join(' and ') };
  }
  return { garments: [], by: null, label: null };
}

/**
 * A kind of garment the message asks about by name ("my tie", "a dress", "with a blazer") that
 * matches nothing in the wardrobe, as a word for a sentence ("tie", "dress"), or `null`. Only a
 * kind introduced by "my", "a" or "an" counts, so passing uses of the same words are left alone.
 */
export function findUnownedKind(normalized: string, garments: readonly Garment[]): string | null {
  let text = normalized;
  for (const pattern of NOT_A_PIECE) text = text.replace(pattern, ' ');
  const raw = words(text);
  const owned = new Set(garments.map((garment) => garment.subcategory));
  for (let index = 1; index < raw.length; index += 1) {
    const word = raw[index] ?? '';
    const stemmed = stem(word);
    if (PLURAL_ONLY_WORDS.has(stemmed) && word === stemmed) continue;
    const introduced = raw
      .slice(Math.max(0, index - 3), index)
      .some((before) => before === 'my' || before === 'a' || before === 'an');
    if (!introduced) continue;
    const kinds = SUBCATEGORIES.filter((subcategory) => KIND_WORDS[subcategory].includes(stemmed));
    if (kinds.length === 0 || kinds.some((subcategory) => owned.has(subcategory))) continue;
    const [kind] = kinds;
    if (kind) return kindWord({ subcategory: kind });
  }
  return null;
}

/** A kind of garment a question is about: how to say a count of it, and which garments belong to it. */
export interface KindQuestion {
  /** `"5 pairs of shoes"`, `"1 sweater"`, `"no tops"`. */
  describe: (count: number) => string;
  matches: (garment: Garment) => boolean;
}

/** The kind of garment a question such as "how many shoes do I have" is about, or `null`. */
export function parseKindQuestion(normalized: string): KindQuestion | null {
  const tokens = new Set(tokenize(normalized));
  const categories: readonly (readonly [readonly string[], string, string, Garment['category']])[] = [
    [['top'], 'top', 'tops', 'top'],
    [['bottom'], 'bottom', 'bottoms', 'bottom'],
    [['shoe', 'footwear'], 'pair of shoes', 'pairs of shoes', 'shoes'],
    [['outerwear', 'jacket', 'coat'], 'outer layer', 'outer layers', 'outerwear'],
    [['accessory', 'accessorie'], 'accessory', 'accessories', 'accessory'],
    [['one-piece', 'onepiece'], 'one-piece', 'one-pieces', 'onepiece'],
  ];
  for (const subcategory of SUBCATEGORIES) {
    // "Jackets" and "coats" are used loosely for all outerwear, so they are counted as a category.
    if (subcategory === 'jacket' || subcategory === 'coat') continue;
    if (!KIND_WORDS[subcategory].some((word) => tokens.has(word))) continue;
    const sample = { subcategory, name: '', colors: [] };
    return {
      describe: (count) =>
        count === 0 ? `no ${countOfKind(2, sample).replace(/^2 /, '')}` : countOfKind(count, sample),
      matches: (garment) => garment.subcategory === subcategory,
    };
  }
  for (const [words, singular, plural, category] of categories) {
    if (!words.some((word) => tokens.has(word))) continue;
    return {
      describe: (count) => (count === 0 ? `no ${plural}` : `${count} ${count === 1 ? singular : plural}`),
      matches: (garment) => garment.category === category,
    };
  }
  return null;
}
