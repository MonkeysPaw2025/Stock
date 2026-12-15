/**
 * Colour analysis by questionnaire: the offline counterpart of the selfie analysis. Six questions
 * give an undertone, a depth and a chroma, which map onto the 12-season model.
 */
import type { ColorAnalysis, GarmentColor } from '@/shared/domain';
import { COLOR_SEASON_LABELS, type ColorSeason } from '@/shared/taxonomy';

import { colorDistance } from './color';

/** Ids of the quiz questions, in the order they are asked. */
export const COLOR_QUIZ_QUESTION_IDS = ['hair', 'eyes', 'skin', 'veins', 'jewelry', 'sun'] as const;
/** Id of one quiz question. */
export type ColorQuizQuestionId = (typeof COLOR_QUIZ_QUESTION_IDS)[number];

/** One selectable answer. `id` is what goes into {@link ColorQuizAnswers}. */
export interface ColorQuizOption {
  id: string;
  label: string;
}

/** One question of the colour quiz. */
export interface ColorQuizQuestion {
  id: ColorQuizQuestionId;
  prompt: string;
  /** Extra guidance shown under the prompt, or `null`. */
  help: string | null;
  options: readonly ColorQuizOption[];
}

/**
 * Answers keyed by question id, each value an option id of that question. Unanswered questions and
 * unknown option ids are ignored, so a partial quiz still produces a result.
 */
export type ColorQuizAnswers = Partial<Record<ColorQuizQuestionId, string>>;

/** What one answer contributes. Positive `warmth` is warm, positive `depth` is deep, positive `clarity` is clear. */
interface Signal {
  warmth: number;
  depth: number;
  clarity: number;
}

interface ScoredOption extends ColorQuizOption, Signal {}

const option = (id: string, label: string, warmth: number, depth: number, clarity: number): ScoredOption => ({
  id,
  label,
  warmth,
  depth,
  clarity,
});

const SCORED_QUIZ: Record<
  ColorQuizQuestionId,
  { prompt: string; help: string | null; options: ScoredOption[] }
> = {
  hair: {
    prompt: 'What is your natural hair colour?',
    help: 'Go by your natural colour as an adult, before any dye. If it has turned grey, choose grey.',
    options: [
      option('light_blonde', 'Light blonde or platinum', 0, -2, 0),
      option('golden_blonde', 'Golden or strawberry blonde', 1, -1.5, 0.5),
      option('ash_blonde', 'Ash blonde or light ash brown', -1, -1, -1),
      option('red', 'Red, copper or auburn', 2, 0, 0.5),
      option('warm_brown', 'Golden or chestnut brown', 1, 0.5, 0),
      option('cool_brown', 'Ash brown or cool dark brown', -1, 1, -0.5),
      option('black', 'Black or very dark brown', -0.5, 2, 1),
      option('grey', 'Grey, silver or white', -1, -1, -0.5),
    ],
  },
  eyes: {
    prompt: 'What colour are your eyes?',
    help: null,
    options: [
      option('light_blue_grey', 'Light blue or grey', -1, -1, -0.5),
      option('bright_blue_green', 'Bright blue, green or turquoise', 0, -0.5, 1.5),
      option('hazel', 'Hazel or olive green', 0.5, 0, -1),
      option('amber', 'Amber, golden or light brown', 1, 0, 0),
      option('brown', 'Medium to dark brown', 0, 1, 0),
      option('black_brown', 'Very dark brown or black', -0.5, 1.5, 1),
    ],
  },
  skin: {
    prompt: 'How deep is your skin tone?',
    help: 'Compare the inside of your forearm with the options, in daylight.',
    options: [
      option('very_light', 'Very light', 0, -2, 0),
      option('light', 'Light', 0, -1.5, 0),
      option('light_medium', 'Light to medium', 0, -0.5, 0),
      option('medium', 'Medium', 0, 0, 0),
      option('medium_deep', 'Medium to deep', 0, 1, 0),
      option('deep', 'Deep', 0, 2, 0),
    ],
  },
  veins: {
    prompt: 'What colour are the veins on the inside of your wrist?',
    help: 'Look in daylight. If they are hard to make out against your skin, choose the last option.',
    options: [
      option('blue_purple', 'Blue or purple', -2, 0, 0),
      option('green', 'Green or olive', 2, 0, 0),
      option('mixed', 'A mix of both', 0, 0, 0),
      option('unsure', 'Hard to tell', 0, 0, 0),
    ],
  },
  jewelry: {
    prompt: 'Which metal looks better against your skin?',
    help: null,
    options: [
      option('silver', 'Silver or platinum', -2, 0, 0),
      option('gold', 'Yellow gold', 2, 0, 0),
      option('both', 'Both look equally good', 0, 0, 0),
      option('unsure', 'Not sure', 0, 0, 0),
    ],
  },
  sun: {
    prompt: 'What usually happens to your skin after time in the sun without protection?',
    help: null,
    options: [
      option('burns', 'It burns or reddens easily and rarely tans', -0.5, -0.5, 0),
      option('burns_then_tans', 'It burns first, then tans', 0, 0, 0),
      option('tans', 'It tans easily and rarely burns', 0.5, 0.5, 0),
      option('deepens', 'It deepens in colour and almost never burns', 0, 1, 0),
    ],
  },
};

/**
 * The colour quiz, in asking order: natural hair colour, eye colour, skin depth, vein colour at
 * the wrist, which metal flatters, and how skin reacts to sun. Every question can be skipped.
 */
export const COLOR_QUIZ: readonly ColorQuizQuestion[] = COLOR_QUIZ_QUESTION_IDS.map((id) => ({
  id,
  prompt: SCORED_QUIZ[id].prompt,
  help: SCORED_QUIZ[id].help,
  options: SCORED_QUIZ[id].options.map(({ id: optionId, label }) => ({ id: optionId, label })),
}));

/** Undertone is called warm or cool once the warm/cool signals differ by at least this much. */
const UNDERTONE_THRESHOLD = 1.5;
/** Depth is called light or deep once the summed depth signals pass this, either way. */
const DEPTH_THRESHOLD = 2.5;
/** Chroma is clear from this clarity score up, soft below it. */
const CLARITY_THRESHOLD = 1;

const color = (name: string, hex: string): GarmentColor => ({ name, hex });

interface SeasonPalette {
  palette: GarmentColor[];
  avoid: GarmentColor[];
  summary: string;
}

const BLACK = color('Black', '#111111');
const PURE_WHITE = color('Pure white', '#FFFFFF');

const PALETTES: Record<ColorSeason, SeasonPalette> = {
  light_spring: {
    summary:
      'Light, warm and fresh. Clear pastels with a touch of yellow suit you best: peach, coral pink, light aqua and warm ivory. Keep heavy darks away from your face.',
    palette: [
      color('Ivory', '#FFF6E3'),
      color('Peach', '#FFCBA4'),
      color('Coral pink', '#F88379'),
      color('Warm pink', '#F7A1B0'),
      color('Butter yellow', '#FBE08A'),
      color('Spring green', '#A9D69B'),
      color('Light aqua', '#8FDCCF'),
      color('Soft turquoise', '#4FC4BE'),
      color('Periwinkle', '#9FB4EA'),
      color('Light camel', '#D6AD7B'),
      color('Warm stone', '#CFC3B0'),
      color('Soft navy', '#44598A'),
    ],
    avoid: [
      BLACK,
      color('Charcoal', '#36383D'),
      color('Burgundy', '#6D1A2D'),
      color('Deep purple', '#46295E'),
      color('Dark brown', '#3E2A1E'),
    ],
  },
  true_spring: {
    summary:
      'Warm and clear. Sunny, lively colours with a golden base are yours: coral, tomato red, golden yellow, leaf green and turquoise. Swap black for warm brown or navy.',
    palette: [
      color('Cream', '#FFF2D6'),
      color('Golden yellow', '#F7C331'),
      color('Coral', '#FF6F59'),
      color('Tomato red', '#E5432D'),
      color('Apricot', '#FFA869'),
      color('Leaf green', '#5DB446'),
      color('Yellow green', '#A8CF3A'),
      color('Turquoise', '#17B3A6'),
      color('Clear blue', '#2F6FD0'),
      color('Camel', '#C99A5B'),
      color('Golden brown', '#9A672C'),
      color('Warm violet', '#8A56C2'),
    ],
    avoid: [
      BLACK,
      color('Cool grey', '#8A8D91'),
      color('Burgundy', '#6D1A2D'),
      color('Dusty mauve', '#A8839A'),
      color('Icy pink', '#F6D6E8'),
    ],
  },
  bright_spring: {
    summary:
      'Bright and warm-leaning. Saturated colour and contrast work in your favour: hot coral, poppy red, bright green, turquoise and bright blue. Dusty, greyed shades wash you out.',
    palette: [
      color('Soft white', '#FDFBF2'),
      color('Hot coral', '#FF5A4F'),
      color('Poppy red', '#E3242B'),
      color('Bright pink', '#FF4D8D'),
      color('Sunshine yellow', '#FFD829'),
      color('Lime', '#9FD61B'),
      color('Bright green', '#00A86B'),
      color('Bright turquoise', '#00B5C8'),
      color('Bright blue', '#1E6BE6'),
      color('Violet', '#7B3FE4'),
      color('Bright navy', '#1E3A8A'),
      color('Light warm grey', '#BDB7AB'),
    ],
    avoid: [
      color('Dusty rose', '#C9A0A0'),
      color('Muted olive', '#8A8A5C'),
      color('Taupe', '#8B7E74'),
      color('Greyed mauve', '#9E8AA0'),
      color('Dull mustard', '#B8902F'),
    ],
  },
  light_summer: {
    summary:
      'Light, cool and soft. Airy pastels with a blue base flatter you most: powder blue, lavender, rose pink and soft white. Skip black and strong warm colours near your face.',
    palette: [
      color('Soft white', '#F4F4EF'),
      color('Powder blue', '#B5D3EA'),
      color('Sky blue', '#8DB9E4'),
      color('Lavender', '#C3B4E2'),
      color('Rose pink', '#F0A9BF'),
      color('Soft raspberry', '#D4628A'),
      color('Cool aqua', '#9BD8D3'),
      color('Periwinkle', '#A3ADE6'),
      color('Dove grey', '#B7BCC6'),
      color('Soft denim', '#5C7299'),
      color('Pale lemon', '#F5EFA8'),
      color('Rose beige', '#CDB3AA'),
    ],
    avoid: [
      BLACK,
      color('Orange', '#E8792B'),
      color('Mustard', '#D4A017'),
      color('Rust', '#B4532A'),
      color('Dark brown', '#3E2A1E'),
    ],
  },
  true_summer: {
    summary:
      'Cool and gently muted. Blue-based, slightly greyed colours are your home ground: dusty blue, raspberry, soft navy, rose and cool grey. Orange and golden shades fight your colouring.',
    palette: [
      color('Soft white', '#F1F2F4'),
      color('Rose', '#D9788F'),
      color('Raspberry', '#B03A6A'),
      color('Dusty blue', '#6E90B8'),
      color('Denim blue', '#4F74B3'),
      color('Slate blue', '#56677F'),
      color('Soft navy', '#2C3B5E'),
      color('Cool lavender', '#A99BCD'),
      color('Soft plum', '#8A5682'),
      color('Jade', '#5BA596'),
      color('Cool teal', '#2B7C78'),
      color('Cool grey', '#8C929B'),
    ],
    avoid: [
      color('Orange', '#E8792B'),
      color('Mustard', '#D4A017'),
      color('Rust', '#B4532A'),
      color('Tomato red', '#E5432D'),
      color('Yellow green', '#A8CF3A'),
    ],
  },
  soft_summer: {
    summary:
      'Soft and cool-leaning. Low-contrast, smoky colours look most natural on you: dusty rose, mauve, grey blue, sage and smoky navy. Very bright or very dark colours overpower you.',
    palette: [
      color('Soft white', '#EEEBE5'),
      color('Dusty rose', '#C9979F'),
      color('Mauve', '#A7829A'),
      color('Rose taupe', '#9A847F'),
      color('Grey blue', '#7B8EA4'),
      color('Slate', '#5D6A7A'),
      color('Smoky navy', '#39455F'),
      color('Cool sage', '#93A79A'),
      color('Smoky teal', '#5E8985'),
      color('Dusty lavender', '#A59BBF'),
      color('Soft burgundy', '#7B4A5F'),
      color('Stone', '#BCB4A9'),
    ],
    avoid: [
      color('Bright orange', '#FF7A1A'),
      color('Bright yellow', '#FFD829'),
      BLACK,
      color('Hot pink', '#FF2E93'),
      color('Lime', '#9FD61B'),
    ],
  },
  soft_autumn: {
    summary:
      'Soft and warm-leaning. Gentle, earthy colours suit you: cream, camel, sage, moss, soft terracotta and muted teal. Stark black, pure white and neon shades are too harsh.',
    palette: [
      color('Cream', '#F3E8D0'),
      color('Oatmeal', '#DAC6A6'),
      color('Camel', '#C19A6B'),
      color('Soft terracotta', '#CD8A6C'),
      color('Salmon', '#DFA08A'),
      color('Moss', '#84874C'),
      color('Warm sage', '#A5B38B'),
      color('Khaki', '#B6A671'),
      color('Soft teal', '#5C8B82'),
      color('Warm taupe', '#A18C76'),
      color('Soft gold', '#CBA24A'),
      color('Coffee', '#7A5943'),
    ],
    avoid: [
      BLACK,
      color('Hot pink', '#FF2E93'),
      color('Royal blue', '#1F4FBF'),
      PURE_WHITE,
      color('Icy blue', '#CDE6F5'),
    ],
  },
  true_autumn: {
    summary:
      'Warm and rich. Earthy, golden colours are your best: mustard, rust, terracotta, olive, warm teal and chocolate brown. Icy pastels and blue-based pinks drain you.',
    palette: [
      color('Warm cream', '#F5E5C4'),
      color('Mustard', '#D4A017'),
      color('Pumpkin', '#D9731A'),
      color('Rust', '#B4532A'),
      color('Terracotta', '#C8643C'),
      color('Brick red', '#A33B2B'),
      color('Olive', '#6B6B2D'),
      color('Moss green', '#4F6B37'),
      color('Warm teal', '#1F7A7A'),
      color('Camel', '#C19A6B'),
      color('Chocolate', '#5A3820'),
      color('Bronze', '#9A6A2B'),
    ],
    avoid: [
      BLACK,
      color('Icy blue', '#CDE6F5'),
      color('Fuchsia', '#D81B78'),
      color('Cool pink', '#F0A9BF'),
      color('Lavender', '#C3B4E2'),
    ],
  },
  deep_autumn: {
    summary:
      'Deep and warm. Strong, dark, earthy colours hold their own against your colouring: oxblood, burnt orange, forest green, deep teal and dark chocolate. Pale pastels look faded on you.',
    palette: [
      color('Cream', '#F1E3C6'),
      color('Deep rust', '#9C4221'),
      color('Burnt orange', '#C05A15'),
      color('Deep tomato', '#BA2D25'),
      color('Oxblood', '#6B1F1F'),
      color('Dark olive', '#4B5320'),
      color('Forest green', '#1F4D3A'),
      color('Deep teal', '#0F5E5E'),
      color('Dark chocolate', '#3E2A1E'),
      color('Antique gold', '#C4931A'),
      color('Aubergine', '#4A2545'),
      color('Marine navy', '#1F2D4A'),
    ],
    avoid: [
      color('Pastel pink', '#F6C9D6'),
      color('Icy blue', '#CDE6F5'),
      color('Lavender', '#C3B4E2'),
      color('Light grey', '#C9CBCE'),
      color('Baby blue', '#A9C8E8'),
    ],
  },
  deep_winter: {
    summary:
      'Deep and cool. Dark, saturated colours with sharp contrast suit you: black, deep navy, wine, emerald, deep purple and pure white. Warm, muted earth tones look muddy on you.',
    palette: [
      BLACK,
      PURE_WHITE,
      color('Charcoal', '#36383D'),
      color('Deep navy', '#14213D'),
      color('Wine', '#6D1A2D'),
      color('Cool red', '#B3122A'),
      color('Emerald', '#046A4E'),
      color('Deep teal', '#0E5C63'),
      color('Deep purple', '#4B1E6B'),
      color('Royal blue', '#1F3FA8'),
      color('Deep raspberry', '#A31261'),
      color('Icy pink', '#F4DDE8'),
    ],
    avoid: [
      color('Peach', '#FFCBA4'),
      color('Camel', '#C19A6B'),
      color('Mustard', '#D4A017'),
      color('Rust', '#B4532A'),
      color('Warm beige', '#D8C3A5'),
    ],
  },
  true_winter: {
    summary:
      'Cool and clear. Pure, vivid, blue-based colours and strong contrast are your territory: true red, fuchsia, royal blue, emerald, black and white. Warm earthy shades dull you.',
    palette: [
      BLACK,
      PURE_WHITE,
      color('True red', '#C8102E'),
      color('Fuchsia', '#D81B78'),
      color('Royal blue', '#1F4FBF'),
      color('Navy', '#172554'),
      color('Emerald', '#00875A'),
      color('Icy blue', '#CDE6F5'),
      color('Icy pink', '#F6D6E8'),
      color('Cool grey', '#8A8D91'),
      color('Royal purple', '#5B2A9E'),
      color('Icy lemon', '#F6F08A'),
    ],
    avoid: [
      color('Orange', '#E8792B'),
      color('Mustard', '#D4A017'),
      color('Rust', '#B4532A'),
      color('Camel', '#C19A6B'),
      color('Olive', '#6B6B2D'),
      color('Peach', '#FFCBA4'),
    ],
  },
  bright_winter: {
    summary:
      'Bright and cool-leaning. You carry the most vivid colours of all: magenta, electric blue, bright emerald and violet, with black and white for contrast. Muted, dusty shades flatten you.',
    palette: [
      BLACK,
      PURE_WHITE,
      color('Magenta', '#E6007E'),
      color('Bright red', '#E0162B'),
      color('Electric blue', '#0A4BD6'),
      color('Bright emerald', '#00B37A'),
      color('Bright lemon', '#F7EA48'),
      color('Violet', '#6F2DBD'),
      color('Cool turquoise', '#00B2CA'),
      color('Icy lilac', '#DCD0F2'),
      color('Silver grey', '#C0C4CC'),
      color('Bright navy', '#1B2F7A'),
    ],
    avoid: [
      color('Dusty rose', '#C9A0A0'),
      color('Muted olive', '#8A8A5C'),
      color('Ochre', '#B8902F'),
      color('Taupe', '#8B7E74'),
      color('Terracotta', '#C8643C'),
    ],
  },
};

/**
 * The palette for one of the 12 colour seasons: 12 flattering colours, the colours to keep away
 * from the face, and a short description. Returns fresh arrays that are safe to mutate.
 */
export function paletteFor(season: ColorSeason): {
  palette: GarmentColor[];
  avoid: GarmentColor[];
  summary: string;
} {
  const entry = PALETTES[season];
  return {
    palette: entry.palette.map((item) => ({ ...item })),
    avoid: entry.avoid.map((item) => ({ ...item })),
    summary: entry.summary,
  };
}

type Undertone = ColorAnalysis['undertone'];
type Depth = ColorAnalysis['depth'];
type Chroma = ColorAnalysis['chroma'];

function seasonFrom(undertone: Undertone, depth: Depth, chroma: Chroma, leansWarm: boolean): ColorSeason {
  if (depth === 'light') {
    if (undertone === 'warm') return 'light_spring';
    if (undertone === 'cool') return 'light_summer';
    return leansWarm ? 'light_spring' : 'light_summer';
  }
  if (depth === 'deep') {
    if (undertone === 'warm') return 'deep_autumn';
    if (undertone === 'cool') return 'deep_winter';
    return leansWarm ? 'deep_autumn' : 'deep_winter';
  }
  if (undertone === 'warm') return chroma === 'clear' ? 'true_spring' : 'true_autumn';
  if (undertone === 'cool') return chroma === 'clear' ? 'true_winter' : 'true_summer';
  if (chroma === 'clear') return leansWarm ? 'bright_spring' : 'bright_winter';
  return leansWarm ? 'soft_autumn' : 'soft_summer';
}

const UNDERTONE_WORDS: Record<Undertone, string> = {
  warm: 'a warm undertone',
  cool: 'a cool undertone',
  neutral: 'a neutral undertone',
};
const DEPTH_WORDS: Record<Depth, string> = {
  light: 'light overall colouring',
  medium: 'medium depth',
  deep: 'deep overall colouring',
};
const CHROMA_WORDS: Record<Chroma, string> = {
  soft: 'soft, blended contrast',
  clear: 'clear, high contrast',
};

/**
 * Turns quiz answers into a colour analysis.
 *
 * - Undertone: warm and cool signals from veins, metal, hair, eyes and sun reaction are summed;
 *   a lead of 1.5 or more either way is warm or cool, anything closer is neutral.
 * - Depth: skin depth, hair depth, eye depth and sun reaction are summed; -2.5 or lower is light,
 *   2.5 or higher is deep, otherwise medium.
 * - Chroma: clear eyes and hair, plus strong contrast between hair and skin, read as clear;
 *   blended, low-contrast colouring reads as soft.
 * - Season: light and deep colouring pick the Light or Deep season on the warmer or cooler side;
 *   medium depth picks True Spring/Autumn (warm), True Winter/Summer (cool), or the Bright and
 *   Soft seasons for a neutral undertone.
 *
 * Skipped questions contribute nothing; with no answers at all the result is Soft Autumn, the
 * most forgiving middle of the model.
 */
export function analyzeColorQuiz(answers: ColorQuizAnswers): ColorAnalysis {
  let warmth = 0;
  let depthScore = 0;
  let clarity = 0;
  const chosen: Partial<Record<ColorQuizQuestionId, ScoredOption>> = {};
  for (const id of COLOR_QUIZ_QUESTION_IDS) {
    const answer = answers[id];
    if (answer === undefined) continue;
    const picked = SCORED_QUIZ[id].options.find((candidate) => candidate.id === answer);
    if (!picked) continue;
    chosen[id] = picked;
    warmth += picked.warmth;
    depthScore += picked.depth;
    clarity += picked.clarity;
  }

  // Contrast between hair and skin: far apart reads as clear, close together as soft.
  if (chosen.hair && chosen.skin) {
    const contrast = Math.abs(chosen.hair.depth - chosen.skin.depth);
    if (contrast >= 2.5) clarity += 1.5;
    else if (contrast <= 1) clarity -= 1;
  }

  const undertone: Undertone =
    warmth >= UNDERTONE_THRESHOLD ? 'warm' : warmth <= -UNDERTONE_THRESHOLD ? 'cool' : 'neutral';
  const depth: Depth =
    depthScore <= -DEPTH_THRESHOLD ? 'light' : depthScore >= DEPTH_THRESHOLD ? 'deep' : 'medium';
  const chroma: Chroma = clarity >= CLARITY_THRESHOLD ? 'clear' : 'soft';
  const season = seasonFrom(undertone, depth, chroma, warmth >= 0);
  const { palette, avoid, summary } = paletteFor(season);

  return {
    season,
    undertone,
    depth,
    chroma,
    palette,
    avoid,
    summary: `${COLOR_SEASON_LABELS[season]}: ${summary} Your answers point to ${UNDERTONE_WORDS[undertone]}, ${DEPTH_WORDS[depth]} and ${CHROMA_WORDS[chroma]}.`,
  };
}

/** Distance at or under which a colour counts as being in the palette. */
const PALETTE_MATCH_DISTANCE = 6;
/** Distance at or beyond which a colour has nothing to do with the palette. */
const PALETTE_MISS_DISTANCE = 34;
/** Distance within which a colour can count as one of the "avoid" colours. */
const PALETTE_AVOID_DISTANCE = 12;

/**
 * How close a colour is to a person's palette, 0 to 1. 1 means it matches a palette colour
 * (CIEDE2000 distance of 6 or less), falling linearly to 0 at a distance of 34. A colour that sits
 * within 12 of an "avoid" colour, and closer to it than to anything in the palette, is capped at
 * 0.2.
 */
export function paletteFit(hex: string, colorProfile: Pick<ColorAnalysis, 'palette' | 'avoid'>): number {
  const nearest = nearestDistance(hex, colorProfile.palette);
  if (!Number.isFinite(nearest)) return 0;
  const span = PALETTE_MISS_DISTANCE - PALETTE_MATCH_DISTANCE;
  const fit = Math.min(1, Math.max(0, 1 - (nearest - PALETTE_MATCH_DISTANCE) / span));
  return isPaletteAvoid(hex, colorProfile) ? Math.min(fit, 0.2) : fit;
}

function nearestDistance(hex: string, colors: readonly GarmentColor[]): number {
  let nearest = Number.POSITIVE_INFINITY;
  for (const entry of colors) nearest = Math.min(nearest, colorDistance(hex, entry.hex));
  return nearest;
}

/**
 * Whether a colour counts as one of a person's "avoid" colours: within a distance of 12 of one,
 * and closer to it than to anything in the palette. Cream is not "pure white" for someone whose
 * palette contains cream, even though the two are close.
 */
export function isPaletteAvoid(hex: string, colorProfile: Pick<ColorAnalysis, 'palette' | 'avoid'>): boolean {
  const nearestAvoid = nearestDistance(hex, colorProfile.avoid);
  return nearestAvoid <= PALETTE_AVOID_DISTANCE && nearestAvoid < nearestDistance(hex, colorProfile.palette);
}
