/**
 * Types shared by the sub-score modules. Internal to the engine.
 */
import type { OutfitContext } from '@/shared/domain';
import type { OccasionInfo } from '@/shared/taxonomy';

import type { Conditions } from './weather';

/** The four sub-scores of an outfit. */
export type Dimension = 'color' | 'formality' | 'weather' | 'cohesion';

/** An observation before it is ranked and trimmed into `OutfitScore.notes`. */
export interface NoteDraft {
  dimension: Dimension;
  kind: 'praise' | 'problem';
  /** Importance. For problems this is roughly the points lost; for praise, 1 (minor) to 8. */
  weight: number;
  text: string;
  /**
   * What the note is about, when another module needs to know. `'warmth'` marks a weather problem
   * that says the outfit is too light or too warm for the day, so the rationale never claims the
   * opposite. `'unprotected'` marks a wet day with no waterproof outer layer, which the rationale
   * owes the reader too.
   */
  topic?: NoteTopic;
}

/** Subjects a note can be tagged with. */
export type NoteTopic = 'warmth' | 'unprotected';

/** Where sub-scores write their observations. `null` skips all sentence building. */
export type NoteSink = NoteDraft[] | null;

/** Records a note. The text is only built when someone is collecting notes. */
export function addNote(
  sink: NoteSink,
  dimension: Dimension,
  kind: NoteDraft['kind'],
  weight: number,
  text: () => string,
  topic?: NoteTopic,
): void {
  if (!sink) return;
  const draft: NoteDraft = { dimension, kind, weight, text: text() };
  if (topic) draft.topic = topic;
  sink.push(draft);
}

/** Everything about the day and the plan that scoring needs, derived once per call. */
export interface ScoringEnv {
  /** The context to score against. For an indoor occasion its weather is the indoor equivalent. */
  context: OutfitContext;
  conditions: Conditions;
  occasion: OccasionInfo;
  /** True when the occasion is spent indoors (lounge), so the forecast matters only loosely. */
  indoors: boolean;
}
