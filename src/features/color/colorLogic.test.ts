import { describe, expect, it } from 'vitest';

import { analyzeColorQuiz, COLOR_QUIZ, paletteFit, paletteFor } from '@/engine';
import { makeAttributes, makeGarment } from '@/engine/testFixtures';
import { ColorProfileSchema } from '@/shared/domain';
import type { ColorAnalysis } from '@/shared/domain';

import {
  answerCurrent,
  currentAnswer,
  currentQuestion,
  EMPTY_QUIZ,
  isLastQuestion,
  isQuizComplete,
  nextQuestion,
  PALETTE_MATCH_FIT,
  previousQuestion,
  quizProgress,
  seasonMeaning,
  sourceLabel,
  toColorProfile,
  traitLabels,
  wardrobeAgainstPalette,
  wardrobeFitSentence,
} from './colorLogic';
import type { QuizState } from './colorLogic';

/** Answers every question with its first option and walks to the end. */
function completeQuiz(): QuizState {
  let state = EMPTY_QUIZ;
  COLOR_QUIZ.forEach((question, index) => {
    const first = question.options[0];
    if (!first) throw new Error(`Question ${question.id} has no options`);
    state = answerCurrent(state, first.id);
    if (index < COLOR_QUIZ.length - 1) state = nextQuestion(state);
  });
  return state;
}

describe('walking the quiz', () => {
  it('starts at the first question with nothing answered', () => {
    expect(currentQuestion(EMPTY_QUIZ)?.id).toBe(COLOR_QUIZ[0]?.id);
    expect(currentAnswer(EMPTY_QUIZ)).toBeNull();
    expect(quizProgress(EMPTY_QUIZ)).toEqual({
      step: 1,
      total: COLOR_QUIZ.length,
      answered: 0,
      label: `Question 1 of ${COLOR_QUIZ.length}`,
    });
  });

  it('does not move on from an unanswered question', () => {
    expect(nextQuestion(EMPTY_QUIZ)).toBe(EMPTY_QUIZ);
  });

  it('records an answer, ignores one the question does not have, and can change it', () => {
    const answered = answerCurrent(EMPTY_QUIZ, 'red');
    expect(currentAnswer(answered)).toBe('red');
    expect(answerCurrent(answered, 'not-an-option')).toBe(answered);
    expect(answerCurrent(answered, 'red')).toBe(answered);
    expect(currentAnswer(answerCurrent(answered, 'black'))).toBe('black');
    // The original state is untouched.
    expect(EMPTY_QUIZ.answers).toEqual({});
  });

  it('goes forward and back without losing answers', () => {
    const second = nextQuestion(answerCurrent(EMPTY_QUIZ, 'red'));
    expect(second.index).toBe(1);
    expect(currentAnswer(second)).toBeNull();
    const back = previousQuestion(second);
    expect(back.index).toBe(0);
    expect(currentAnswer(back)).toBe('red');
    expect(previousQuestion(back)).toBe(back);
  });

  it('stops at the last question, where the quiz is complete', () => {
    const end = completeQuiz();
    expect(isLastQuestion(end)).toBe(true);
    expect(isQuizComplete(end)).toBe(true);
    expect(nextQuestion(end)).toBe(end);
    expect(quizProgress(end)).toMatchObject({ step: COLOR_QUIZ.length, answered: COLOR_QUIZ.length });
  });

  it('is not complete while a question is unanswered or holds an unknown answer', () => {
    expect(isQuizComplete(EMPTY_QUIZ)).toBe(false);
    const end = completeQuiz();
    expect(isQuizComplete({ index: end.index, answers: { ...end.answers, hair: 'purple' } })).toBe(false);
    const { sun: _sun, ...withoutSun } = end.answers;
    expect(isQuizComplete({ index: end.index, answers: withoutSun })).toBe(false);
  });

  it('treats an index that is out of range as the nearest question', () => {
    expect(currentQuestion({ index: 99, answers: {} })?.id).toBe(COLOR_QUIZ[COLOR_QUIZ.length - 1]?.id);
    expect(currentQuestion({ index: -3, answers: {} })?.id).toBe(COLOR_QUIZ[0]?.id);
  });
});

describe('wording a result', () => {
  const quizResult = analyzeColorQuiz({
    hair: 'warm_brown',
    eyes: 'hazel',
    skin: 'medium',
    veins: 'green',
    jewelry: 'gold',
    sun: 'tans',
  });

  it('tags undertone, depth and contrast', () => {
    expect(traitLabels({ undertone: 'warm', depth: 'medium', chroma: 'soft' })).toEqual([
      'Warm undertone',
      'Medium depth',
      'Soft contrast',
    ]);
    expect(traitLabels({ undertone: 'cool', depth: 'deep', chroma: 'clear' })).toEqual([
      'Cool undertone',
      'Deep colouring',
      'Clear contrast',
    ]);
  });

  it('drops the season name and the list of readings from a quiz summary', () => {
    expect(quizResult.season).toBe('true_autumn');
    const meaning = seasonMeaning(quizResult);
    expect(meaning).toBe(paletteFor('true_autumn').summary);
    expect(meaning).not.toMatch(/True Autumn:/);
    expect(meaning).not.toMatch(/Your answers point to/);
  });

  it('leaves any other summary as it is', () => {
    const summary = 'Warm, muted colours suit you best.';
    expect(seasonMeaning({ season: 'soft_autumn', summary })).toBe(summary);
    expect(seasonMeaning({ season: 'soft_autumn', summary: `  ${summary}  ` })).toBe(summary);
  });

  it('says where a result came from', () => {
    expect(sourceLabel('quiz')).toMatch(/on this device/);
    expect(sourceLabel('ai')).toMatch(/photo/);
    expect(sourceLabel('quiz')).not.toMatch(/AI/);
  });

  it('builds a profile the schema accepts, with copies of the colour lists', () => {
    const stored = toColorProfile(quizResult, 'quiz', '2026-12-15T08:30:00.000Z');
    expect(ColorProfileSchema.safeParse(stored).success).toBe(true);
    expect(stored).toMatchObject({
      season: 'true_autumn',
      source: 'quiz',
      analyzedAt: '2026-12-15T08:30:00.000Z',
    });
    expect(stored.palette).toEqual(quizResult.palette);
    expect(stored.palette).not.toBe(quizResult.palette);
    expect(stored.avoid).not.toBe(quizResult.avoid);
  });
});

describe('the wardrobe against a palette', () => {
  const palette: Pick<ColorAnalysis, 'palette' | 'avoid'> = paletteFor('true_autumn');
  const piece = (id: string, name: string, hex: string, archived = false) =>
    makeGarment(id, makeAttributes(name, 'sweater', hex, name), { archived });

  const rust = piece('g1', 'Rust sweater', '#B4532A');
  const olive = piece('g2', 'Olive sweater', '#6B6B2D');
  const black = piece('g3', 'Black sweater', '#111111');
  const lavender = piece('g4', 'Lavender sweater', '#C3B4E2');
  const blue = piece('g5', 'Blue sweater', '#2F5DA8');
  const archivedRust = piece('g6', 'Old rust sweater', '#B4532A', true);

  it('sorts pieces into matches, clashes and neither', () => {
    const fit = wardrobeAgainstPalette([rust, olive, black, lavender, blue, archivedRust], palette);
    expect(fit.total).toBe(5);
    expect(fit.matches.map((entry) => entry.garment.id).sort()).toEqual(['g1', 'g2']);
    expect(fit.clashes.map((entry) => entry.garment.id).sort()).toEqual(['g3', 'g4']);
    expect(fit.matchCount).toBe(2);
    expect(fit.clashCount).toBe(2);
    for (const entry of fit.matches) expect(entry.fit).toBeGreaterThanOrEqual(PALETTE_MATCH_FIT);
  });

  it('leaves archived pieces out altogether', () => {
    const fit = wardrobeAgainstPalette([archivedRust], palette);
    expect(fit).toMatchObject({ total: 0, matchCount: 0, clashCount: 0, matches: [], clashes: [] });
  });

  it('never lists a piece as both a match and a clash', () => {
    const fit = wardrobeAgainstPalette([rust, olive, black, lavender, blue], palette, 10);
    const matched = new Set(fit.matches.map((entry) => entry.garment.id));
    expect(fit.clashes.some((entry) => matched.has(entry.garment.id))).toBe(false);
  });

  it('keeps the counts when the lists are cut to the limit', () => {
    const many = Array.from({ length: 9 }, (_, index) => piece(`r${index}`, `Rust ${index}`, '#B4532A'));
    const fit = wardrobeAgainstPalette(many, palette, 4);
    expect(fit.matchCount).toBe(9);
    expect(fit.matches).toHaveLength(4);
    // Equal fits fall back to the name, so the order is stable.
    expect(fit.matches.map((entry) => entry.garment.name)).toEqual(['Rust 0', 'Rust 1', 'Rust 2', 'Rust 3']);
  });

  it('puts the best match first', () => {
    const shades = ['#A0623A', '#C06A45', '#B4532A', '#96684E', '#A86040'].map((hex, index) =>
      piece(`s${index}`, `Shade ${index}`, hex),
    );
    const fit = wardrobeAgainstPalette(shades, palette, 10);
    const fits = fit.matches.map((entry) => entry.fit);
    expect(fits.length).toBeGreaterThan(1);
    expect(fits).toEqual([...fits].sort((a, b) => b - a));
    // Rust itself is in the palette: nothing can beat it.
    expect(fit.matches[0]?.fit).toBe(1);
    for (const entry of fit.matches) {
      expect(entry.fit).toBe(paletteFit(entry.garment.colors[0]?.hex ?? '', palette));
    }
  });

  it('words the share of the wardrobe that sits in the palette', () => {
    expect(wardrobeFitSentence({ total: 0, matchCount: 0 })).toBe('No pieces to compare yet.');
    expect(wardrobeFitSentence({ total: 32, matchCount: 9 })).toBe(
      '9 of your 32 pieces sit in this palette.',
    );
    expect(wardrobeFitSentence({ total: 32, matchCount: 1 })).toBe(
      '1 of your 32 pieces sits in this palette.',
    );
    expect(wardrobeFitSentence({ total: 5, matchCount: 0 })).toBe(
      'None of your 5 pieces sit in this palette yet.',
    );
    expect(wardrobeFitSentence({ total: 4, matchCount: 4 })).toBe(
      'All 4 of your pieces sit in this palette.',
    );
    expect(wardrobeFitSentence({ total: 1, matchCount: 1 })).toBe('Your one piece sits in this palette.');
    expect(wardrobeFitSentence({ total: 1, matchCount: 0 })).toBe('Your one piece is outside this palette.');
  });
});
