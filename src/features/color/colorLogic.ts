/**
 * The logic of the colour analysis screen: walking the quiz, wording a result, and setting the
 * user's own wardrobe against a palette. Pure: no React, no stores, no clock.
 */
import { COLOR_QUIZ, dayKey, formatDaysAgo, isPaletteAvoid, paletteFit } from '@/engine';
import type { ColorQuizAnswers, ColorQuizQuestion } from '@/engine';
import type { ColorAnalysis, ColorProfile, DayKey, Garment } from '@/shared/domain';
import { COLOR_SEASON_LABELS } from '@/shared/taxonomy';

// ---------------------------------------------------------------------------------------------
// The quiz
// ---------------------------------------------------------------------------------------------

/** Where the user is in the quiz, and what they have answered so far. */
export interface QuizState {
  /** Index of the question on screen. */
  index: number;
  answers: ColorQuizAnswers;
}

/** A quiz at its first question with nothing answered. */
export const EMPTY_QUIZ: QuizState = { index: 0, answers: {} };

const clampIndex = (index: number, questions: readonly ColorQuizQuestion[]): number =>
  Math.min(Math.max(0, Math.trunc(Number.isFinite(index) ? index : 0)), Math.max(0, questions.length - 1));

/** The question on screen. */
export function currentQuestion(
  state: QuizState,
  questions: readonly ColorQuizQuestion[] = COLOR_QUIZ,
): ColorQuizQuestion | null {
  return questions[clampIndex(state.index, questions)] ?? null;
}

/** The option chosen for the question on screen, or `null`. */
export function currentAnswer(
  state: QuizState,
  questions: readonly ColorQuizQuestion[] = COLOR_QUIZ,
): string | null {
  const question = currentQuestion(state, questions);
  if (question === null) return null;
  const answer = state.answers[question.id];
  return answer !== undefined && question.options.some((option) => option.id === answer) ? answer : null;
}

/** Records an answer to the question on screen. An option the question does not have is ignored. */
export function answerCurrent(
  state: QuizState,
  optionId: string,
  questions: readonly ColorQuizQuestion[] = COLOR_QUIZ,
): QuizState {
  const question = currentQuestion(state, questions);
  if (question === null || !question.options.some((option) => option.id === optionId)) return state;
  if (state.answers[question.id] === optionId) return state;
  return { index: state.index, answers: { ...state.answers, [question.id]: optionId } };
}

/** True on the last question: the next step is the result. */
export function isLastQuestion(
  state: QuizState,
  questions: readonly ColorQuizQuestion[] = COLOR_QUIZ,
): boolean {
  return clampIndex(state.index, questions) >= questions.length - 1;
}

/** Moves on one question. Stays put on the last one, and while the current one is unanswered. */
export function nextQuestion(
  state: QuizState,
  questions: readonly ColorQuizQuestion[] = COLOR_QUIZ,
): QuizState {
  if (currentAnswer(state, questions) === null || isLastQuestion(state, questions)) return state;
  return { index: clampIndex(state.index, questions) + 1, answers: state.answers };
}

/** Moves back one question, keeping every answer. Stays put on the first. */
export function previousQuestion(
  state: QuizState,
  questions: readonly ColorQuizQuestion[] = COLOR_QUIZ,
): QuizState {
  const index = clampIndex(state.index, questions);
  return index === 0 ? state : { index: index - 1, answers: state.answers };
}

/** Whether every question has an answer the quiz knows. */
export function isQuizComplete(
  state: QuizState,
  questions: readonly ColorQuizQuestion[] = COLOR_QUIZ,
): boolean {
  return questions.every((question) => {
    const answer = state.answers[question.id];
    return answer !== undefined && question.options.some((option) => option.id === answer);
  });
}

/** Progress through the quiz, for the bar and its label. */
export interface QuizProgress {
  /** 1-based number of the question on screen. */
  step: number;
  total: number;
  /** Questions answered so far. */
  answered: number;
  label: string;
}

/** `"Question 2 of 6"` and the numbers behind it. */
export function quizProgress(
  state: QuizState,
  questions: readonly ColorQuizQuestion[] = COLOR_QUIZ,
): QuizProgress {
  const step = clampIndex(state.index, questions) + 1;
  const answered = questions.filter((question) => state.answers[question.id] !== undefined).length;
  return { step, total: questions.length, answered, label: `Question ${step} of ${questions.length}` };
}

// ---------------------------------------------------------------------------------------------
// Wording a result
// ---------------------------------------------------------------------------------------------

const UNDERTONE_LABELS: Record<ColorAnalysis['undertone'], string> = {
  warm: 'Warm undertone',
  cool: 'Cool undertone',
  neutral: 'Neutral undertone',
};
const DEPTH_LABELS: Record<ColorAnalysis['depth'], string> = {
  light: 'Light colouring',
  medium: 'Medium depth',
  deep: 'Deep colouring',
};
const CHROMA_LABELS: Record<ColorAnalysis['chroma'], string> = {
  soft: 'Soft contrast',
  clear: 'Clear contrast',
};

/** The three readings behind a season, as short tags: undertone, depth, contrast. */
export function traitLabels(analysis: Pick<ColorAnalysis, 'undertone' | 'depth' | 'chroma'>): string[] {
  return [UNDERTONE_LABELS[analysis.undertone], DEPTH_LABELS[analysis.depth], CHROMA_LABELS[analysis.chroma]];
}

/**
 * What a season means, in the sentence or two the result leads with. The quiz writes its summary
 * as "True Autumn: ... Your answers point to ...": the season is already the title and the
 * readings are shown as tags, so both ends are trimmed. Any other summary is shown as it is.
 */
export function seasonMeaning(analysis: Pick<ColorAnalysis, 'season' | 'summary'>): string {
  let text = analysis.summary.trim();
  const prefix = `${COLOR_SEASON_LABELS[analysis.season]}:`;
  if (text.toLowerCase().startsWith(prefix.toLowerCase())) text = text.slice(prefix.length).trim();
  const tail = text.search(/\s*Your answers point to\b/);
  if (tail > 0) text = text.slice(0, tail).trim();
  return text;
}

/** Where a result came from, in words that never pass one source off as the other. */
export function sourceLabel(source: ColorProfile['source']): string {
  return source === 'ai'
    ? 'Read from your photo by the AI stylist'
    : 'Worked out on this device from your answers';
}

/** A result as it is stored on the profile. `analyzedAt` is passed in: this file has no clock. */
export function toColorProfile(
  analysis: ColorAnalysis,
  source: ColorProfile['source'],
  analyzedAt: string,
): ColorProfile {
  return {
    season: analysis.season,
    undertone: analysis.undertone,
    depth: analysis.depth,
    chroma: analysis.chroma,
    palette: analysis.palette.map((color) => ({ ...color })),
    avoid: analysis.avoid.map((color) => ({ ...color })),
    summary: analysis.summary,
    source,
    analyzedAt,
  };
}

// ---------------------------------------------------------------------------------------------
// The wardrobe against a palette
// ---------------------------------------------------------------------------------------------

/** A piece counts as sitting in the palette from this fit up (see `paletteFit`). */
export const PALETTE_MATCH_FIT = 0.7;

/** One piece set against a palette. */
export interface PaletteReading<G> {
  garment: G;
  /** `paletteFit` of its main colour, 0 to 1. */
  fit: number;
}

/** How a wardrobe sits against a palette. */
export interface WardrobeFit<G> {
  /** Pieces that were looked at: everything that is not archived. */
  total: number;
  /** Pieces whose main colour sits in the palette. */
  matchCount: number;
  /** Pieces whose main colour is one of the colours to avoid. */
  clashCount: number;
  /** The closest matches, best first, at most `limit`. */
  matches: PaletteReading<G>[];
  /** The clashes, at most `limit`. */
  clashes: PaletteReading<G>[];
}

type PaletteGarment = Pick<Garment, 'id' | 'name' | 'colors' | 'archived'>;

/**
 * Sets every piece that is not archived against a palette by its main colour: which sit in the
 * palette (the best matches) and which sit on a colour to keep away from the face (the likely
 * clashes). A piece is one or the other or neither, never both.
 */
export function wardrobeAgainstPalette<G extends PaletteGarment>(
  garments: readonly G[],
  palette: Pick<ColorAnalysis, 'palette' | 'avoid'>,
  limit = 6,
): WardrobeFit<G> {
  const matches: PaletteReading<G>[] = [];
  const clashes: PaletteReading<G>[] = [];
  let total = 0;
  for (const garment of garments) {
    if (garment.archived) continue;
    const hex = garment.colors[0]?.hex;
    if (hex === undefined) continue;
    total += 1;
    const fit = paletteFit(hex, palette);
    if (isPaletteAvoid(hex, palette)) clashes.push({ garment, fit });
    else if (fit >= PALETTE_MATCH_FIT) matches.push({ garment, fit });
  }
  const byName = (a: PaletteReading<G>, b: PaletteReading<G>): number =>
    a.garment.name.localeCompare(b.garment.name) || a.garment.id.localeCompare(b.garment.id);
  matches.sort((a, b) => b.fit - a.fit || byName(a, b));
  clashes.sort((a, b) => a.fit - b.fit || byName(a, b));
  const most = Math.max(0, Math.trunc(limit));
  return {
    total,
    matchCount: matches.length,
    clashCount: clashes.length,
    matches: matches.slice(0, most),
    clashes: clashes.slice(0, most),
  };
}

/** The headline of the wardrobe section: `"9 of your 32 pieces sit in this palette."` */
export function wardrobeFitSentence(fit: Pick<WardrobeFit<unknown>, 'total' | 'matchCount'>): string {
  if (fit.total === 0) return 'No pieces to compare yet.';
  if (fit.matchCount === 0) {
    return fit.total === 1
      ? 'Your one piece is outside this palette.'
      : `None of your ${fit.total} pieces sit in this palette yet.`;
  }
  if (fit.matchCount === fit.total) {
    return fit.total === 1
      ? 'Your one piece sits in this palette.'
      : `All ${fit.total} of your pieces sit in this palette.`;
  }
  return `${fit.matchCount} of your ${fit.total} pieces ${fit.matchCount === 1 ? 'sits' : 'sit'} in this palette.`;
}

/** When a stored analysis was done, as "3 days ago". `null` when its timestamp cannot be read. */
export function analyzedAgo(colorProfile: Pick<ColorProfile, 'analyzedAt'>, today: DayKey): string | null {
  const when = new Date(colorProfile.analyzedAt);
  if (Number.isNaN(when.getTime())) return null;
  try {
    return formatDaysAgo(dayKey(when), today);
  } catch {
    return null;
  }
}
