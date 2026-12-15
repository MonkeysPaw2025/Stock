import { describe, expect, it } from 'vitest';

import { ColorAnalysisSchema } from '@/shared/domain';
import { COLOR_SEASONS, type ColorSeason } from '@/shared/taxonomy';

import { colorDistance } from './color';
import {
  COLOR_QUIZ,
  COLOR_QUIZ_QUESTION_IDS,
  analyzeColorQuiz,
  isPaletteAvoid,
  paletteFit,
  paletteFor,
  type ColorQuizAnswers,
} from './colorQuiz';

const HEX = /^#[0-9A-F]{6}$/;

/** Every combination of answers, with "skipped" as an extra choice per question. */
function* everyPath(includeSkipped: boolean): Generator<ColorQuizAnswers> {
  const choices = COLOR_QUIZ.map((question) => [
    ...question.options.map((option) => option.id),
    ...(includeSkipped ? [undefined] : []),
  ]);
  const indexes = choices.map(() => 0);
  for (;;) {
    const answers: ColorQuizAnswers = {};
    COLOR_QUIZ.forEach((question, position) => {
      const value = choices[position]?.[indexes[position] ?? 0];
      if (value !== undefined) answers[question.id] = value;
    });
    yield answers;
    let position = 0;
    while (position < indexes.length) {
      indexes[position] = (indexes[position] ?? 0) + 1;
      if ((indexes[position] ?? 0) < (choices[position]?.length ?? 0)) break;
      indexes[position] = 0;
      position += 1;
    }
    if (position === indexes.length) return;
  }
}

describe('COLOR_QUIZ', () => {
  it('asks the six questions in order with unique option ids', () => {
    expect(COLOR_QUIZ.map((question) => question.id)).toEqual([
      'hair',
      'eyes',
      'skin',
      'veins',
      'jewelry',
      'sun',
    ]);
    expect(COLOR_QUIZ.map((question) => question.id)).toEqual([...COLOR_QUIZ_QUESTION_IDS]);
    for (const question of COLOR_QUIZ) {
      expect(question.prompt.endsWith('?')).toBe(true);
      expect(question.options.length).toBeGreaterThanOrEqual(4);
      expect(new Set(question.options.map((option) => option.id)).size).toBe(question.options.length);
      for (const option of question.options) expect(option.label.length).toBeGreaterThan(0);
    }
  });

  it('describes skin by depth only, with a way out when veins are hard to see', () => {
    const text = JSON.stringify(COLOR_QUIZ).toLowerCase();
    for (const loaded of [
      'normal',
      'pale',
      'fair',
      'dark skin',
      'white skin',
      'black skin',
      'ethnic',
      'race',
      'exotic',
      'flesh',
      'nude',
    ]) {
      expect(text.includes(loaded), loaded).toBe(false);
    }
    const veins = COLOR_QUIZ.find((question) => question.id === 'veins');
    expect(veins?.options.map((option) => option.id)).toContain('unsure');
    const skin = COLOR_QUIZ.find((question) => question.id === 'skin');
    expect(skin?.options.map((option) => option.label)).toEqual([
      'Very light',
      'Light',
      'Light to medium',
      'Medium',
      'Medium to deep',
      'Deep',
    ]);
  });
});

describe('analyzeColorQuiz', () => {
  it('yields a schema-valid analysis for every complete path, reaching all twelve seasons', () => {
    const seen = new Set<ColorSeason>();
    let paths = 0;
    for (const answers of everyPath(false)) {
      const analysis = analyzeColorQuiz(answers);
      paths += 1;
      seen.add(analysis.season);
      const parsed = ColorAnalysisSchema.safeParse(analysis);
      if (!parsed.success)
        throw new Error(`Invalid analysis for ${JSON.stringify(answers)}: ${parsed.error.message}`);
      // Parsing changes nothing: hex values are already upper-case and nothing is stripped.
      if (paths % 500 === 0) expect(parsed.data).toEqual(analysis);
    }
    expect(paths).toBe(COLOR_QUIZ.reduce((product, question) => product * question.options.length, 1));
    expect([...seen].sort()).toEqual([...COLOR_SEASONS].sort());
  });

  it('copes with skipped questions and unknown answers', () => {
    let paths = 0;
    for (const answers of everyPath(true)) {
      paths += 1;
      // Sample the much larger space that includes skipped questions.
      if (paths % 53 !== 0) continue;
      const analysis = analyzeColorQuiz(answers);
      expect(ColorAnalysisSchema.parse(analysis)).toEqual(analysis);
    }
    const empty = analyzeColorQuiz({});
    expect(empty).toMatchObject({
      season: 'soft_autumn',
      undertone: 'neutral',
      depth: 'medium',
      chroma: 'soft',
    });
    expect(analyzeColorQuiz({ hair: 'not-an-option', veins: 'green', jewelry: 'gold' })).toMatchObject({
      undertone: 'warm',
    });
  });

  it('derives undertone, depth and chroma from the answers', () => {
    const deepWarm = analyzeColorQuiz({
      hair: 'black',
      eyes: 'black_brown',
      skin: 'deep',
      veins: 'green',
      jewelry: 'gold',
      sun: 'deepens',
    });
    expect(deepWarm).toMatchObject({ season: 'deep_autumn', undertone: 'warm', depth: 'deep' });

    const deepCool = analyzeColorQuiz({
      hair: 'black',
      eyes: 'black_brown',
      skin: 'deep',
      veins: 'blue_purple',
      jewelry: 'silver',
      sun: 'deepens',
    });
    expect(deepCool).toMatchObject({ season: 'deep_winter', undertone: 'cool', depth: 'deep' });

    const lightCool = analyzeColorQuiz({
      hair: 'ash_blonde',
      eyes: 'light_blue_grey',
      skin: 'very_light',
      veins: 'blue_purple',
      jewelry: 'silver',
      sun: 'burns',
    });
    expect(lightCool).toMatchObject({
      season: 'light_summer',
      undertone: 'cool',
      depth: 'light',
      chroma: 'soft',
    });

    const lightWarm = analyzeColorQuiz({
      hair: 'golden_blonde',
      eyes: 'bright_blue_green',
      skin: 'light',
      veins: 'green',
      jewelry: 'gold',
      sun: 'burns_then_tans',
    });
    expect(lightWarm).toMatchObject({ season: 'light_spring', undertone: 'warm', depth: 'light' });

    // Dark hair against light skin is high contrast: clear and cool reads as True Winter.
    const contrast = analyzeColorQuiz({
      hair: 'black',
      eyes: 'bright_blue_green',
      skin: 'light',
      veins: 'blue_purple',
      jewelry: 'silver',
      sun: 'burns',
    });
    expect(contrast).toMatchObject({
      season: 'true_winter',
      undertone: 'cool',
      depth: 'medium',
      chroma: 'clear',
    });

    const warmSoft = analyzeColorQuiz({
      hair: 'warm_brown',
      eyes: 'hazel',
      skin: 'medium',
      veins: 'green',
      jewelry: 'gold',
      sun: 'tans',
    });
    expect(warmSoft).toMatchObject({
      season: 'true_autumn',
      undertone: 'warm',
      depth: 'medium',
      chroma: 'soft',
    });
  });

  it('writes a summary that names the season and the traits', () => {
    const analysis = analyzeColorQuiz({
      hair: 'warm_brown',
      eyes: 'hazel',
      skin: 'medium',
      veins: 'green',
      jewelry: 'gold',
      sun: 'tans',
    });
    expect(analysis.summary).toMatch(/^True Autumn: /);
    expect(analysis.summary).toMatch(/a warm undertone, medium depth and soft, blended contrast\.$/);
    expect(analysis.palette).toEqual(paletteFor('true_autumn').palette);
    expect(analysis.avoid).toEqual(paletteFor('true_autumn').avoid);
  });
});

describe('paletteFor', () => {
  it('gives every season ten to twelve distinct, valid, upper-case colours', () => {
    for (const season of COLOR_SEASONS) {
      const { palette, avoid, summary } = paletteFor(season);
      expect(palette.length, season).toBeGreaterThanOrEqual(10);
      expect(palette.length, season).toBeLessThanOrEqual(12);
      expect(avoid.length, season).toBeGreaterThanOrEqual(4);
      expect(avoid.length, season).toBeLessThanOrEqual(8);
      expect(summary.length, season).toBeGreaterThan(40);
      expect(summary, season).not.toContain('!');
      for (const entry of [...palette, ...avoid]) {
        expect(entry.hex, `${season} ${entry.name}`).toMatch(HEX);
        expect(entry.name.length).toBeGreaterThan(0);
        expect(entry.name.length).toBeLessThanOrEqual(32);
      }
      expect(new Set(palette.map((entry) => entry.hex)).size, season).toBe(palette.length);
      expect(new Set(palette.map((entry) => entry.name)).size, season).toBe(palette.length);
      // Colours in a palette are visibly different from each other.
      for (let i = 0; i < palette.length; i += 1) {
        for (let j = i + 1; j < palette.length; j += 1) {
          const a = palette[i];
          const b = palette[j];
          if (a && b)
            expect(colorDistance(a.hex, b.hex), `${season}: ${a.name} / ${b.name}`).toBeGreaterThan(4);
        }
      }
      // Nothing is both recommended and warned against.
      for (const bad of avoid) {
        for (const good of palette)
          expect(colorDistance(bad.hex, good.hex), `${season}: ${bad.name} / ${good.name}`).toBeGreaterThan(
            6,
          );
      }
    }
  });

  it('gives each season its own palette', () => {
    const signatures = new Set(
      COLOR_SEASONS.map((season) =>
        paletteFor(season)
          .palette.map((entry) => entry.hex)
          .sort()
          .join(','),
      ),
    );
    expect(signatures.size).toBe(COLOR_SEASONS.length);
    for (const a of COLOR_SEASONS) {
      for (const b of COLOR_SEASONS) {
        if (a >= b) continue;
        const first = new Set(paletteFor(a).palette.map((entry) => entry.hex));
        const shared = paletteFor(b).palette.filter((entry) => first.has(entry.hex)).length;
        expect(shared, `${a} / ${b}`).toBeLessThanOrEqual(4);
      }
    }
  });

  it('returns copies that are safe to mutate', () => {
    const first = paletteFor('true_winter');
    first.palette.length = 0;
    first.avoid.push({ name: 'Extra', hex: '#123456' });
    expect(paletteFor('true_winter').palette).toHaveLength(12);
    expect(paletteFor('true_winter').avoid).toHaveLength(6);
  });
});

describe('paletteFit', () => {
  const trueAutumn = paletteFor('true_autumn');

  it('is 1 for palette colours and falls with distance', () => {
    for (const entry of trueAutumn.palette) expect(paletteFit(entry.hex, trueAutumn)).toBe(1);
    const near = paletteFit('#C9A015', trueAutumn);
    const far = paletteFit('#8FBCE6', trueAutumn);
    expect(near).toBeGreaterThan(0.9);
    expect(far).toBeLessThan(near);
    expect(paletteFit('#00E5FF', trueAutumn)).toBeLessThan(0.3);
    for (const hex of ['#000000', '#FFFFFF', '#FF00FF', '#123456']) {
      const fit = paletteFit(hex, trueAutumn);
      expect(fit).toBeGreaterThanOrEqual(0);
      expect(fit).toBeLessThanOrEqual(1);
    }
  });

  it('caps colours that sit on the avoid list', () => {
    for (const entry of trueAutumn.avoid) {
      expect(paletteFit(entry.hex, trueAutumn)).toBeLessThanOrEqual(0.2);
      expect(isPaletteAvoid(entry.hex, trueAutumn)).toBe(true);
    }
    // Cream belongs to Soft Autumn even though pure white, close by, is on its avoid list.
    const softAutumn = paletteFor('soft_autumn');
    expect(isPaletteAvoid('#F1E9D8', softAutumn)).toBe(false);
    expect(paletteFit('#F1E9D8', softAutumn)).toBeGreaterThan(0.9);
    expect(isPaletteAvoid('#FFFFFF', softAutumn)).toBe(true);
  });

  it('returns 0 for an empty palette', () => {
    expect(paletteFit('#C62828', { palette: [], avoid: [] })).toBe(0);
  });
});
