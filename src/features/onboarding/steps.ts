/**
 * The shape of onboarding: a welcome, then at most five quick steps. Pure.
 *
 * Every step has a usable default, so "Continue" is always enough, and every answer is stored
 * the moment it is given. This file only knows the order.
 */

/** The steps after the welcome, in order. */
export const ONBOARDING_STEPS = ['presentation', 'style', 'week', 'weather', 'wardrobe'] as const;

/** One of the five steps. */
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** Where the user is: on the welcome, or on a step. */
export type OnboardingStage = 'welcome' | OnboardingStep;

/** How many steps follow the welcome. */
export const ONBOARDING_STEP_COUNT = ONBOARDING_STEPS.length;

/** Whether a value is a step (and not the welcome). */
export function isOnboardingStep(stage: OnboardingStage): stage is OnboardingStep {
  return stage !== 'welcome';
}

/** 1 for the first step, 5 for the last. The welcome is 0. */
export function stepNumber(stage: OnboardingStage): number {
  return stage === 'welcome' ? 0 : ONBOARDING_STEPS.indexOf(stage) + 1;
}

/** The stage after this one, or `null` when this is the last step and onboarding ends. */
export function nextStage(stage: OnboardingStage): OnboardingStep | null {
  return ONBOARDING_STEPS[stepNumber(stage)] ?? null;
}

/** The stage before this one, or `null` on the welcome, where there is nothing to go back to. */
export function previousStage(stage: OnboardingStage): OnboardingStage | null {
  const number = stepNumber(stage);
  if (number === 0) return null;
  return number === 1 ? 'welcome' : (ONBOARDING_STEPS[number - 2] ?? 'welcome');
}

/** "Step 2 of 5", for the progress bar's label. */
export function progressLabel(step: OnboardingStep): string {
  return `Step ${stepNumber(step)} of ${ONBOARDING_STEP_COUNT}`;
}
