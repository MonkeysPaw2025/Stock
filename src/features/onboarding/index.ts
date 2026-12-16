/**
 * Onboarding: the welcome and the five quick steps a new profile goes through.
 *
 * The route file renders `OnboardingScreen`. The Today screen calls `takeAfterOnboarding()` once
 * it opens, to finish what "add my first piece" started.
 */
export { OnboardingScreen } from './OnboardingScreen';
export { setAfterOnboarding, takeAfterOnboarding } from './afterOnboarding';
export type { AfterOnboarding } from './afterOnboarding';
