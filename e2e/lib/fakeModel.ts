/**
 * The model behind the stub AI server: deterministic answers built from the request, with no
 * network and no randomness.
 *
 * Each function here produces what one route's model call would return. Text answers are built
 * from what was sent (outfits use only ids from the request, chat replies quote the question);
 * photo answers come from reading the synthetic photo (`photoReader.ts`), so the photo a flow picks
 * decides the answer:
 *
 *   photo                     analyse garments        check / battle / colour / shop
 *   one garment, plain        that garment, boxed     shop: advice on it; others: unusable photo
 *   flat lay, plain           each piece, boxed       shop: advice on the first piece
 *   figure, plain             its top and trousers    a real answer for every route
 *   blank, plain              none, with a note       unusable photo (`unusable_input`)
 *   anything on a busy one    one piece, no box,      a real answer (the stub cannot tell what is
 *                             low confidence          in it, so it gives the benefit of the doubt)
 *
 * The functions are exported so a flow can work out what the stub will answer and compare it with
 * what the screen shows.
 */
import type {
  AiOutfit,
  AnalyzeGarmentsResponse,
  ColorAnalysisResponse,
  DetectedGarment,
  GarmentSummary,
  GenerateOutfitsRequest,
  GenerateOutfitsResponse,
  OutfitBattleResponse,
  OutfitCheckResponse,
  ShopAdviceResponse,
  StylistChatRequest,
  StylistChatResponse,
} from '@/shared/api';
import { CHECK_CATEGORY_KEYS } from '@/shared/api';
import type { GarmentAttributes, Weather } from '@/shared/domain';
import { NAMED_COLORS, SUBCATEGORY_INFO } from '@/shared/taxonomy';
import type { ColorSeason, Subcategory } from '@/shared/taxonomy';

import { isWearableTogether, itemSetKey } from '../../server/ai/outfits';
import { AiUnusableInputError } from '../../server/errors';
import type { NamedColor, PhotoReading, PhotoSubject } from './photoReader';

// ---------------------------------------------------------------------------------------------
// Outfits
// ---------------------------------------------------------------------------------------------

/** Names the stub gives its outfits, in order. An outfit with one of these names came from the stub. */
export const STUB_OUTFIT_NAMES = [
  'Harbour walk',
  'Quiet Tuesday',
  'Gallery hours',
  'Late train',
  'Corner table',
  'Open window',
] as const;

type Slot = 'top' | 'mid' | 'bottom' | 'onepiece' | 'outerwear' | 'shoes' | 'accessory';

function slotOf(garment: Pick<GarmentSummary, 'subcategory'>): Slot {
  const info = SUBCATEGORY_INFO[garment.subcategory];
  if (info.category === 'top') return info.layer === 'mid' ? 'mid' : 'top';
  return info.category;
}

const pick = <T>(items: readonly T[], index: number): T | undefined =>
  items.length === 0 ? undefined : items[index % items.length];

const isCold = (weather: Weather | null): boolean => weather !== null && weather.feelsLikeC < 12;
const isWet = (weather: Weather | null): boolean =>
  weather !== null &&
  (weather.precipitationProbability >= 50 ||
    ['drizzle', 'rain', 'snow', 'storm'].includes(weather.condition));

function rationaleFor(items: readonly GarmentSummary[], weather: Weather | null): string {
  const [first, second, third] = items;
  const base =
    first && second
      ? `The ${first.name.toLowerCase()} and the ${second.name.toLowerCase()} sit in one palette`
      : 'These pieces sit in one palette';
  const finish = third ? `, and the ${third.name.toLowerCase()} finishes it` : '';
  const forWeather = isWet(weather)
    ? ' It will cope with the rain.'
    : isCold(weather)
      ? ' Warm enough for the cold.'
      : '';
  return `${base}${finish}.${forWeather}`.slice(0, 400);
}

interface OutfitRequest {
  garments: readonly GarmentSummary[];
  weather: Weather | null;
  count: number;
  mustIncludeIds?: readonly string[];
  avoidItemSets?: readonly (readonly string[])[];
}

/**
 * Up to `count` wearable outfits made only of the garments given, each containing every required
 * piece and none repeating an avoided set. Fewer (or none) when the wardrobe cannot dress them.
 */
export function stubOutfits(request: OutfitRequest): AiOutfit[] {
  const bySlot = (slot: Slot): GarmentSummary[] =>
    request.garments.filter((garment) => slotOf(garment) === slot);
  const tops = bySlot('top');
  const mids = bySlot('mid');
  const bottoms = bySlot('bottom');
  const onePieces = bySlot('onepiece');
  const shoes = bySlot('shoes');
  const accessories = bySlot('accessory');
  const outerwear = bySlot('outerwear');
  const shells = isWet(request.weather) ? outerwear.filter((garment) => garment.waterproof) : [];
  const outer = shells.length > 0 ? shells : outerwear;
  const cold = isCold(request.weather);
  const wet = isWet(request.weather);

  const required = (request.mustIncludeIds ?? []).flatMap(
    (id) => request.garments.find((garment) => garment.id === id) ?? [],
  );
  const seen = new Set((request.avoidItemSets ?? []).map((ids) => itemSetKey(ids)));
  const outfits: AiOutfit[] = [];

  for (let attempt = 0; attempt < request.count * 8 && outfits.length < request.count; attempt += 1) {
    const baseTop = pick(tops, attempt) ?? pick(mids, attempt);
    // The bottom moves on once every top has had a turn, so combinations do not repeat early.
    const bottom = pick(bottoms, attempt + Math.floor(attempt / Math.max(tops.length, 1)));
    const useOnePiece = onePieces.length > 0 && (attempt % 4 === 3 || !baseTop || !bottom);
    const wanted: (GarmentSummary | undefined)[] = [
      ...(useOnePiece ? [pick(onePieces, attempt)] : [baseTop, bottom]),
      pick(shoes, attempt),
      cold ? pick(mids, attempt) : undefined,
      cold || wet || attempt % 3 === 2 ? pick(outer, attempt) : undefined,
      attempt % 2 === 1 ? pick(accessories, attempt) : undefined,
    ];

    const items: GarmentSummary[] = [...new Set(required)];
    for (const garment of wanted) {
      if (!garment || items.includes(garment)) continue;
      if (items.some((item) => slotOf(item) === slotOf(garment))) continue;
      if (isWearableTogether([...items, garment])) items.push(garment);
    }
    if (items.length < 2 || !isWearableTogether(items)) continue;
    const key = itemSetKey(items.map((item) => item.id));
    if (seen.has(key)) continue;
    seen.add(key);

    const position = outfits.length;
    const baseName = STUB_OUTFIT_NAMES[position % STUB_OUTFIT_NAMES.length] ?? 'Outfit';
    outfits.push({
      name:
        position < STUB_OUTFIT_NAMES.length
          ? baseName
          : `${baseName} ${Math.floor(position / STUB_OUTFIT_NAMES.length) + 1}`,
      itemIds: items.slice(0, 8).map((item) => item.id),
      rationale: rationaleFor(items, request.weather),
    });
  }
  return outfits;
}

/** The stub's answer to `POST /v1/outfits/generate`. */
export function stubGenerateOutfits(request: GenerateOutfitsRequest): GenerateOutfitsResponse {
  return {
    outfits: stubOutfits({
      garments: request.garments,
      weather: request.context.weather,
      count: request.count,
      mustIncludeIds: request.mustIncludeIds,
      avoidItemSets: request.avoidItemSets,
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------------------------

const OUTFIT_QUESTION =
  /\b(wear|outfit|outfits|dress|look|tomorrow|today|tonight|work|date|party|pack|style)\b/i;

function weatherRemark(weather: Weather | null): string {
  if (weather === null) return '';
  if (weather.condition === 'snow') return 'There is snow about, so dress for it. ';
  if (isWet(weather)) return 'Rain is likely, so plan for it. ';
  if (weather.feelsLikeC >= 27) return 'It is hot out, so keep it light. ';
  if (weather.feelsLikeC < 9) return 'It is cold out, so layer up. ';
  return 'The weather is easy today. ';
}

/**
 * The stub's answer to `POST /v1/stylist/chat`. A question about what to wear gets up to two
 * outfit cards; anything else gets text only.
 */
export function stubChatReply(request: StylistChatRequest): StylistChatResponse {
  const question = request.messages[request.messages.length - 1]?.text.trim() ?? '';
  const quoted = question.length > 80 ? `${question.slice(0, 77)}...` : question;

  if (request.garments.length === 0) {
    return {
      reply: `You asked: "${quoted}". Your wardrobe is empty, so there is nothing for me to pick from yet. Add a few pieces and ask again.`,
      outfits: [],
    };
  }
  if (!OUTFIT_QUESTION.test(question)) {
    return {
      reply: `You asked: "${quoted}". Start from the piece you like most and keep the rest plain. With ${request.garments.length} pieces to work with, there is room to try that a few ways.`,
      outfits: [],
    };
  }
  const outfits = stubOutfits({ garments: request.garments, weather: request.weather, count: 2 });
  const [first] = outfits;
  if (!first) {
    return {
      reply: `You asked: "${quoted}". ${weatherRemark(request.weather)}I could not put a full outfit together from what is here. A top, a bottom and shoes would give me something to work with.`,
      outfits: [],
    };
  }
  return {
    reply: `${weatherRemark(request.weather)}Here is what I would wear. ${first.name} is the safe choice: ${first.rationale}${outfits.length > 1 ? ' The second one is there if you want a change.' : ''}`,
    outfits,
  };
}

/** The pieces a reply is streamed in: three words at a time. Joined together they are the reply. */
export function replyDeltas(reply: string): string[] {
  const words = reply.split(/(?<=\s)/);
  const deltas: string[] = [];
  for (let index = 0; index < words.length; index += 3) deltas.push(words.slice(index, index + 3).join(''));
  return deltas;
}

// ---------------------------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------------------------

const SUBCATEGORY_FOR_KIND: Readonly<Record<Exclude<PhotoSubject['kind'], 'figure'>, Subcategory>> = {
  tee: 'tshirt',
  trousers: 'trousers',
  dress: 'dress',
  shoes: 'sneakers',
};

function attributesFor(subcategory: Subcategory, color: NamedColor): GarmentAttributes {
  const info = SUBCATEGORY_INFO[subcategory];
  return {
    name: `${color.name} ${info.label.toLowerCase()}`,
    category: info.category,
    subcategory,
    colors: [color],
    pattern: 'solid',
    material: info.category === 'shoes' ? 'leather' : 'cotton',
    formality: info.defaultFormality,
    warmth: info.defaultWarmth,
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    waterproof: false,
    fit: 'regular',
  };
}

/** The garments the stub "sees" in a photo, in reading order. */
function detect(reading: PhotoReading): DetectedGarment[] {
  if (reading.backdrop === 'busy') {
    return [{ attributes: attributesFor('tshirt', reading.center), box: null, confidence: 0.55 }];
  }
  return reading.subjects.flatMap((subject): DetectedGarment[] => {
    if (subject.kind !== 'figure' || subject.figure === null) {
      const kind = subject.kind === 'figure' ? 'tee' : subject.kind;
      return [
        {
          attributes: attributesFor(SUBCATEGORY_FOR_KIND[kind], subject.color),
          box: subject.box,
          confidence: 0.92,
        },
      ];
    }
    // Someone wearing clothes: the top and the trousers, each with its part of the figure's box.
    const { box, figure } = subject;
    return [
      {
        attributes: attributesFor('tshirt', figure.top),
        box: { x: box.x, y: box.y + box.height * 0.17, width: box.width, height: box.height * 0.37 },
        confidence: 0.84,
      },
      {
        attributes: attributesFor('trousers', figure.bottom),
        box: { x: box.x, y: box.y + box.height * 0.52, width: box.width, height: box.height * 0.43 },
        confidence: 0.81,
      },
    ];
  });
}

/** The stub's answer to `POST /v1/garments/analyze`. A blank photo gives no garments and a note. */
export function stubAnalysis(reading: PhotoReading): AnalyzeGarmentsResponse {
  const garments = detect(reading);
  return garments.length === 0
    ? { garments: [], note: 'No clothing is visible in this photo.' }
    : { garments, note: null };
}

/** The outfit a photo shows, or `null` when the photo shows none (plain backdrop without a figure). */
function wornOutfit(reading: PhotoReading): { top: NamedColor; bottom: NamedColor } | null {
  if (reading.backdrop === 'busy') return { top: reading.center, bottom: reading.center };
  const figure = reading.subjects.find((subject) => subject.figure !== null)?.figure;
  return figure ? { top: figure.top, bottom: figure.bottom } : null;
}

const hexSum = (hex: string): number =>
  Number.parseInt(hex.slice(1, 3), 16) +
  Number.parseInt(hex.slice(3, 5), 16) +
  Number.parseInt(hex.slice(5, 7), 16);

/** 58 to 92, fixed by the two colours. */
function outfitScore(outfit: { top: NamedColor; bottom: NamedColor }): number {
  return 58 + ((hexSum(outfit.top.hex) * 7 + hexSum(outfit.bottom.hex) * 3) % 35);
}

/** How far each category's score sits from the total, in `CHECK_CATEGORY_KEYS` order. */
const CHECK_OFFSETS = [4, -6, 2, -9, 0] as const;

const CHECK_COMMENTS = {
  color: (top: string, bottom: string): string =>
    `The ${top} top and the ${bottom} trousers read as one palette.`,
  fit: (): string => 'The top sits cleanly at the shoulder and the hem is where it should be.',
  proportion: (): string => 'The line from shoulder to hem is balanced.',
  texture: (): string => 'Two matte fabrics: calm, if a little flat.',
  occasion: (): string => 'Right for an ordinary day. For anything smarter, change the shoes.',
} as const;

/**
 * The stub's answer to `POST /v1/outfits/check`.
 *
 * @throws AiUnusableInputError `no_outfit` when the photo shows no figure.
 */
export function stubOutfitCheck(reading: PhotoReading): OutfitCheckResponse {
  const outfit = wornOutfit(reading);
  if (outfit === null) throw new AiUnusableInputError('no_outfit');
  const score = outfitScore(outfit);
  const top = outfit.top.name.toLowerCase();
  const bottom = outfit.bottom.name.toLowerCase();
  return {
    score,
    verdict: score >= 80 ? 'yes' : score >= 66 ? 'almost' : 'no',
    headline: score >= 80 ? 'This works' : score >= 66 ? 'Nearly there' : 'Not quite yet',
    categories: CHECK_CATEGORY_KEYS.map((key, index) => ({
      key,
      score: Math.max(0, Math.min(100, score + (CHECK_OFFSETS[index] ?? 0))),
      comment: CHECK_COMMENTS[key](top, bottom),
    })),
    strengths: [`The ${top} top carries the outfit.`, 'Nothing here fights for attention.'],
    suggestions:
      score >= 80
        ? ['A watch or a belt would finish it.']
        : [`Try a darker shoe with the ${bottom} trousers.`, 'Add one layer for depth.'],
  };
}

/**
 * The stub's answer to `POST /v1/outfits/battle`. The higher score wins; within two points it is a tie.
 *
 * @throws AiUnusableInputError `no_outfit_pair` when either photo shows no figure.
 */
export function stubOutfitBattle(readingA: PhotoReading, readingB: PhotoReading): OutfitBattleResponse {
  const a = wornOutfit(readingA);
  const b = wornOutfit(readingB);
  if (a === null || b === null) throw new AiUnusableInputError('no_outfit_pair');
  const scoreA = outfitScore(a);
  const scoreB = outfitScore(b);
  const winner = Math.abs(scoreA - scoreB) <= 2 ? 'tie' : scoreA > scoreB ? 'a' : 'b';
  const describe = (outfit: { top: NamedColor; bottom: NamedColor }): string =>
    `${outfit.top.name} over ${outfit.bottom.name.toLowerCase()}: clear and easy to read.`;
  return {
    winner,
    scoreA,
    scoreB,
    headline:
      winner === 'tie'
        ? 'Too close to call'
        : winner === 'a'
          ? 'The first one takes it'
          : 'The second one takes it',
    commentA: describe(a),
    commentB: describe(b),
    deciding:
      winner === 'tie'
        ? 'Both palettes hold together equally well.'
        : `The ${(winner === 'a' ? a : b).top.name.toLowerCase()} top sits better against its trousers.`,
  };
}

const COOL_PALETTE = [
  'Navy',
  'White',
  'Burgundy',
  'Forest',
  'Charcoal',
  'Teal',
  'Purple',
  'Light grey',
] as const;
const WARM_PALETTE = ['Cream', 'Camel', 'Rust', 'Olive', 'Forest', 'Mustard', 'Brown', 'Teal'] as const;
const SOFT_PALETTE = [
  'Sage',
  'Denim',
  'Blush',
  'Grey',
  'Lavender',
  'Beige',
  'Light blue',
  'Burgundy',
] as const;

const namedColor = (name: string): NamedColor => {
  const found = NAMED_COLORS.find((color) => color.name === name) ?? { name: 'Navy', hex: '#1B2A49' };
  return { hex: found.hex, name: found.name };
};

const SEASONS_BY_TONE: Readonly<
  Record<'warm' | 'cool' | 'neutral', Readonly<Record<'light' | 'medium' | 'deep', ColorSeason>>>
> = {
  warm: { light: 'light_spring', medium: 'true_autumn', deep: 'deep_autumn' },
  cool: { light: 'light_summer', medium: 'true_summer', deep: 'true_winter' },
  neutral: { light: 'soft_summer', medium: 'soft_autumn', deep: 'deep_winter' },
};

/**
 * The stub's answer to `POST /v1/color/analyze`, read from the colour of the figure's head: its
 * warmth gives the undertone and its lightness the depth.
 *
 * @throws AiUnusableInputError `no_person` when the photo shows no figure.
 */
export function stubColorAnalysis(reading: PhotoReading): ColorAnalysisResponse {
  const head =
    reading.backdrop === 'busy'
      ? ([200, 149, 109] as const)
      : reading.subjects.find((subject) => subject.figure !== null)?.figure?.head;
  if (!head) throw new AiUnusableInputError('no_person');
  const [red, green, blue] = head;
  const warmth = red - blue;
  const undertone = warmth > 60 ? 'warm' : warmth < 35 ? 'cool' : 'neutral';
  const lightness = 0.3 * red + 0.59 * green + 0.11 * blue;
  const depth = lightness > 185 ? 'light' : lightness > 110 ? 'medium' : 'deep';
  const palette = undertone === 'warm' ? WARM_PALETTE : undertone === 'cool' ? COOL_PALETTE : SOFT_PALETTE;
  const avoid = undertone === 'warm' ? ['Pink', 'Lavender'] : ['Mustard', 'Orange'];
  return {
    season: SEASONS_BY_TONE[undertone][depth],
    undertone,
    depth,
    chroma: undertone === 'neutral' ? 'soft' : 'clear',
    palette: palette.map(namedColor),
    avoid: avoid.map(namedColor),
    summary:
      undertone === 'warm'
        ? 'Warm, earthy colours suit you best. Keep cool pastels away from your face.'
        : undertone === 'cool'
          ? 'Cool, clear colours suit you best. Yellow-based shades tend to wash you out.'
          : 'Soft, muted colours suit you best. Very bright shades can overpower you.',
  };
}

/**
 * The stub's answer to `POST /v1/shop/advise`: `skip` when the wardrobe already has that kind of
 * piece in that colour, `buy` when at least three pieces would go with it, otherwise `consider`.
 *
 * @throws AiUnusableInputError `no_garment` when the photo shows nothing.
 */
export function stubShopAdvice(
  reading: PhotoReading,
  garments: readonly GarmentSummary[],
): ShopAdviceResponse {
  const [candidateGarment] = detect(reading);
  if (!candidateGarment) throw new AiUnusableInputError('no_garment');
  const candidate = candidateGarment.attributes;
  const color = candidate.colors[0]?.name;
  const duplicates = garments.filter(
    (garment) => garment.subcategory === candidate.subcategory && garment.colors[0]?.name === color,
  );
  const pairs = garments
    .filter((garment) => garment.category !== candidate.category && !duplicates.includes(garment))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite))
    .slice(0, 6);
  const verdict = duplicates.length > 0 ? 'skip' : pairs.length >= 3 ? 'buy' : 'consider';
  const thing = candidate.name.toLowerCase();
  return {
    candidate,
    verdict,
    headline:
      verdict === 'skip' ? 'You already own this' : verdict === 'buy' ? 'It fills a gap' : 'It could work',
    reasons:
      verdict === 'skip'
        ? [
            `Your ${duplicates[0]?.name.toLowerCase() ?? 'wardrobe'} already does this job.`,
            'A second one would add no new outfits.',
          ]
        : verdict === 'buy'
          ? [`Nothing you own is a ${thing}.`, `It goes with ${pairs.length} pieces you already have.`]
          : [`Nothing you own is a ${thing}.`, 'There is not much in your wardrobe to wear it with yet.'],
    pairsWithIds: pairs.map((garment) => garment.id),
    duplicateIds: duplicates.slice(0, 6).map((garment) => garment.id),
  };
}
