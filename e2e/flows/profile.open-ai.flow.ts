/**
 * The profile screens in a build where Pro does not gate the AI server. A free user who has
 * agreed can use the photo path, nothing on these screens sends them to the paywall for AI, and
 * Pro is not described as the way to it.
 */
import {
  PHOTO_COLORS,
  assert,
  check,
  chooseFiles,
  defineFlow,
  expectCount,
  expectHidden,
  expectText,
  expectVisible,
  personPhoto,
  seed,
} from '../lib';

const MORNING = '2026-12-15T08:30:00';
const TODAY = '2026-12-15';

export default defineFlow({
  name: 'profile-open-ai',
  description: 'Colour analysis and settings when the AI server is open to the free plan',
  build: 'open-ai',
  checks: [
    check('a free user who has agreed gets their colours from a photo', async (t) => {
      const app = await t.open({
        seed: await seed('sample', { today: TODAY, aiConsent: true }),
        path: '/color-analysis',
        now: MORNING,
      });
      const { page } = app;
      // Ready: the selfie card carries no "not available" line.
      await expectCount(page.getByTestId('color-start-photo-status'), 0);
      await page.getByTestId('color-start-photo').click();
      await expectHidden(page.getByTestId('color-ai-notice'));
      await expectVisible(page.getByTestId('color-photo-privacy'));
      await page.getByTestId('color-photo-add').click();
      await chooseFiles(
        page,
        () => page.getByTestId('color-photo-source-library').click(),
        await personPhoto({ top: PHOTO_COLORS.navy, bottom: PHOTO_COLORS.camel, skin: '#E6D3D8' }),
      );
      await page.getByTestId('color-photo-send').click();
      // The answer follows the photo: this skin tone reads as Light Summer.
      await expectText(page.getByTestId('color-result-season'), 'Light Summer');
      await expectText(page.getByTestId('color-result-source'), 'Read from your photo by the AI stylist');
      await app.shot('color-photo-free-plan');
      const stored = await app.stored('profile');
      assert.equal(stored?.isPro ?? false, false);
      assert.deepEqual(app.diagnostics.consoleWarnings, []);
    }),

    check('a free user who has not agreed is asked for that, not for Pro', async (t) => {
      const app = await t.open({
        seed: await seed('sample', { today: TODAY }),
        path: '/color-analysis?mode=photo',
        now: MORNING,
      });
      const { page } = app;
      await expectText(page.getByTestId('color-ai-notice-title'), 'AI needs your go-ahead');
      await app.goto('/settings?section=ai');
      await expectCount(page.getByTestId('settings-ai-plan'), 0);
      await expectVisible(page.getByTestId('settings-consent-toggle'));
      await app.shot('settings-ai-open');
      assert.equal(t.stub.callsTo('colorAnalysis').length, 0);
    }),
  ],
});
