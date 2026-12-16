/**
 * The start screens in a build made without an AI server. Nothing may be offered that the build
 * cannot do: no consent question in onboarding, no AI panel on Today, no AI in what Pro adds.
 * The device's own picks are the whole answer, and no server is ever called.
 */
import { assert, check, defineFlow, expectCount, expectPath, expectText, expectVisible, seed } from '../lib';

export default defineFlow({
  name: 'start-no-server',
  description: 'Onboarding, Today and the paywall in a build without an AI server',
  build: 'no-server',
  checks: [
    check('onboarding asks for no consent when there is no server to send to', async (t) => {
      assert.equal(t.apiUrl, null);
      const app = await t.open();
      const page = app.page;
      await page.getByTestId('onboarding-start').click();
      for (const step of ['presentation', 'style', 'week', 'weather']) {
        await expectVisible(page.getByTestId(`onboarding-step-${step}`));
        await page.getByTestId('onboarding-continue').click();
      }
      await expectVisible(page.getByTestId('onboarding-step-wardrobe'));
      await expectCount(page.getByTestId('onboarding-consent'), 0);
      await expectCount(page.getByTestId('onboarding-consent-toggle'), 0);
      await app.shot('wardrobe-step');

      await page.getByTestId('onboarding-start-sample').click();
      await page.getByTestId('onboarding-finish').click();
      await expectPath(page, '/');
      await expectVisible(page.getByTestId('today-pick-0'));
      const stored = await app.waitForStored('profile', (value) => value.onboardingCompleted);
      assert.equal(stored.settings.aiConsent, false);
      assert.equal(t.stub.calls.length, 0);
    }),

    check('Today picks on the device and offers no AI, even to a Pro user who agreed', async (t) => {
      const app = await t.open({ seed: await seed('pro') });
      const page = app.page;
      await expectCount(page.getByTestId(/^today-pick-\d+$/), 3);
      await expectText(page.getByTestId('today-pick-0'), /picked on this device/i);
      await expectVisible(page.getByTestId('today-show-different'));
      await expectCount(page.getByTestId('today-ai'), 0);
      await expectCount(page.getByTestId('today-ai-ask'), 0);
      await expectCount(page.getByTestId('today-ai-notice'), 0);
      await page.getByTestId('today-show-different').scrollIntoViewIfNeeded();
      await app.shot('today-no-ai');
      assert.equal(t.stub.calls.length, 0, 'a build without a server calls no server');
    }),

    check('the paywall does not sell AI features this build cannot run', async (t) => {
      await t.step('arriving for AI: told plainly that there is none here', async () => {
        const app = await t.open({ seed: await seed('sample'), path: '/paywall?reason=ai' });
        await expectText(app.page.getByTestId('paywall-header-title'), 'No AI in this build');
        await expectText(app.page.getByTestId('paywall-header'), 'It still removes the piece limit');
        await expectVisible(app.page.getByTestId('paywall-benefit-unlimited'));
        await expectCount(app.page.getByTestId('paywall-benefit-stylist'), 0);
        await expectCount(app.page.getByTestId('paywall-benefit-photo'), 0);
        await expectCount(app.page.getByTestId('paywall-benefit-opinion'), 0);
        await app.shot('paywall-no-ai');
        await app.close();
      });

      await t.step('the piece limit is still what Pro lifts', async () => {
        const app = await t.open({ seed: await seed('atLimit'), path: '/paywall?reason=item_limit' });
        await expectText(app.page.getByTestId('paywall-header-title'), 'Your free wardrobe is full');
        await app.page.getByTestId('paywall-purchase').click();
        await app.waitForStored('profile', (value) => value.isPro === true);
        await app.goto('/paywall');
        await expectText(app.page.getByTestId('paywall-header'), 'Unlimited pieces are on for this device');
      });
      assert.equal(t.stub.calls.length, 0);
    }),
  ],
});
