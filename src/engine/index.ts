/**
 * The outfit engine: colour maths, scoring, generation, insights, the colour quiz, purchase advice
 * and the offline stylist. Pure TypeScript with no clock and no randomness: callers pass the date
 * and a seed, and the same inputs always give the same output.
 *
 * Import from `@/engine` only. Files next to this one that are not re-exported here are internal.
 *
 * Days are `DayKey` strings (`YYYY-MM-DD`, local): get today's with `dayKey(new Date())` at the
 * call site and pass it in. Colours are hex strings. Functions that take `OutfitContext` accept
 * `weather: null` and then assume a mild, dry day.
 */

// Colour
export {
  SWATCH_TEXT_DARK,
  SWATCH_TEXT_LIGHT,
  chromaOf,
  colorDistance,
  colorName,
  contrastRatio,
  deltaE2000,
  hexToHsl,
  hexToLab,
  hexToRgb,
  hueDifference,
  isHexColor,
  isNeutral,
  lightnessOf,
  nearestNamedColor,
  normalizeHex,
  pairHarmony,
  readableTextOn,
  relativeLuminance,
  rgbToHex,
} from './color';
export type { Hsl, Lab, Rgb } from './color';

// Dates
export {
  MONTH_NAMES,
  MONTH_SHORT_NAMES,
  WEEKDAY_NAMES,
  WEEKDAY_SHORT_NAMES,
  addDays,
  dayKey,
  daysBetween,
  formatDayLong,
  formatDayRelative,
  formatDayShort,
  formatDaysAgo,
  formatMonthTitle,
  isDayKey,
  monthGrid,
  monthIndexOf,
  parseDayKey,
  seasonFor,
  startOfWeek,
  weekOf,
  weekdayLabels,
  weekdayOf,
  yearOf,
} from './dates';
export type { Weekday } from './dates';

// Weather
export {
  TEMPERATURE_BANDS,
  TEMPERATURE_BAND_MIN_C,
  cToF,
  conditionsFor,
  describeWeather,
  formatTemperature,
  needsRainProtection,
  temperatureBand,
  weatherPhrase,
} from './weather';
export type { Conditions, TemperatureBand, Units } from './weather';

// Slots and availability
export {
  SLOT_LABELS,
  SLOT_ORDER,
  canDoubleLayer,
  canWearShirtOver,
  groupBySlot,
  isAvailable,
  outfitKey,
  slotOf,
  sortBySlot,
} from './slots';
export type { Slot } from './slots';

// Scoring
export {
  INCOMPLETE_OUTFIT_CAP,
  INDOOR_TEMPERATURE_RANGE_C,
  NEUTRAL_WEATHER_SCORE,
  SCORE_WEIGHTS,
  VERDICT_THRESHOLDS,
  WEAKEST_LINK_SHARE,
  scoreOutfit,
  verdictFor,
} from './score';

// Generation
export { generateOutfits } from './generate';
export type { GenerateOutfitsOptions, GeneratedOutfit } from './generate';
export { diagnoseWardrobe } from './diagnose';
export type { WardrobeDiagnosis } from './diagnose';
export { suggestSwaps } from './swaps';
export type { SuggestSwapsOptions, SwapSuggestion } from './swaps';
export { describeOutfit } from './describe';
export { COMPARE_TIE_MARGIN, compareOutfits } from './compare';
export type { OutfitComparison } from './compare';
// Engine outfits as the `AiOutfit` cards chat messages store and the AI routes return
export { toAiOutfits } from './outfitCards';

// History and summaries
export { daysSince, lastWornOn, toGarmentSummaries, toProfileSummary, wearCounts } from './history';

// Insights
export { DORMANT_AFTER_DAYS, findWardrobeGaps, wardrobeInsights } from './insights';
export type { WardrobeGap, WardrobeGapId, WardrobeInsights } from './insights';

// Colour analysis quiz
export {
  COLOR_QUIZ,
  COLOR_QUIZ_QUESTION_IDS,
  analyzeColorQuiz,
  isPaletteAvoid,
  paletteFit,
  paletteFor,
} from './colorQuiz';
export type { ColorQuizAnswers, ColorQuizOption, ColorQuizQuestion, ColorQuizQuestionId } from './colorQuiz';

// Purchase advice
export { evaluatePurchase } from './purchase';
export type { EvaluatePurchaseOptions, PurchaseEvaluation } from './purchase';

// Offline stylist
export { LOCAL_STYLIST_PROMPTS, detectStylistIntent, localStylistReply } from './stylist';
export type { LocalStylistOptions, LocalStylistReply, StylistIntent } from './stylist';
