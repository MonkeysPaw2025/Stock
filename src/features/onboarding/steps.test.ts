import { describe, expect, it } from 'vitest';

import {
  isOnboardingStep,
  nextStage,
  ONBOARDING_STEP_COUNT,
  ONBOARDING_STEPS,
  previousStage,
  progressLabel,
  stepNumber,
} from './steps';
import type { OnboardingStage } from './steps';

describe('onboarding steps', () => {
  it('has at most five steps after the welcome', () => {
    expect(ONBOARDING_STEP_COUNT).toBe(ONBOARDING_STEPS.length);
    expect(ONBOARDING_STEP_COUNT).toBeLessThanOrEqual(5);
    expect(new Set(ONBOARDING_STEPS).size).toBe(ONBOARDING_STEPS.length);
  });

  it('numbers the welcome 0 and the steps from 1', () => {
    expect(stepNumber('welcome')).toBe(0);
    expect(ONBOARDING_STEPS.map(stepNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(isOnboardingStep('welcome')).toBe(false);
    expect(isOnboardingStep('week')).toBe(true);
  });

  it('walks forward from the welcome to the end', () => {
    const visited: OnboardingStage[] = ['welcome'];
    let stage: OnboardingStage | null = 'welcome';
    while (stage !== null) {
      stage = nextStage(stage);
      if (stage !== null) visited.push(stage);
    }
    expect(visited).toEqual(['welcome', ...ONBOARDING_STEPS]);
    expect(nextStage('wardrobe')).toBeNull();
  });

  it('walks back from the last step to the welcome and no further', () => {
    const visited: OnboardingStage[] = [];
    let stage: OnboardingStage | null = 'wardrobe';
    while (stage !== null) {
      visited.push(stage);
      stage = previousStage(stage);
    }
    expect(visited).toEqual([...ONBOARDING_STEPS].reverse().concat('welcome' as never));
    expect(previousStage('welcome')).toBeNull();
    expect(previousStage('presentation')).toBe('welcome');
  });

  it('going forward and then back returns to the same step', () => {
    for (const step of ONBOARDING_STEPS) {
      const next = nextStage(step);
      if (next !== null) expect(previousStage(next)).toBe(step);
    }
  });

  it('labels progress in words', () => {
    expect(progressLabel('presentation')).toBe('Step 1 of 5');
    expect(progressLabel('wardrobe')).toBe('Step 5 of 5');
  });
});
