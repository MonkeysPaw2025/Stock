/**
 * The start screens in a build where the AI features do not need Pro. A free user is then one
 * consent away from the AI stylist, and the paywall must not claim AI as something Pro adds.
 */
import {
  assert,
  check,
  defineFlow,
  expectCount,
  expectHidden,
  expectText,
  expectVisible,
  seed,
} from '../lib';

export default defineFlow({
  name: 'start-open-ai',
  description: 'Today and the paywall in a build where AI does not need Pro',
  build: 'open-ai',
  checks: [
    check('a free user is asked for consent, not for Pro', async (t) => {
      const app = await t.open({ seed: await seed('sample') });
      const page = app.page;
      await expectText(page.getByTestId('today-ai-caption'), 'You are asked before anything is sent');
      await expectText(page.getByTestId('today-ai-ask'), 'Ask');
      await page.getByTestId('today-ai-ask').click();
      const sheet = page.getByTestId('ai-consent-sheet');
      await expectVisible(sheet);
      await page.getByTestId('ai-consent-allow').click();
      await expectHidden(sheet);
      await expectVisible(page.getByTestId('today-ai-done'));
      await expectText(page.getByTestId('today-pick-0'), /from the ai stylist/i);
      assert.equal(t.stub.callsTo('generateOutfits').length, 1);
      assert.equal((await app.stored('profile'))?.isPro, false);
    }),

    check('onboarding offers the consent choice without mentioning Pro', async (t) => {
      const app = await t.open();
      const page = app.page;
      await page.getByTestId('onboarding-start').click();
      for (let step = 0; step < 4; step += 1) await page.getByTestId('onboarding-continue').click();
      await expectVisible(page.getByTestId('onboarding-consent-toggle'));
      await expectCount(page.getByTestId('onboarding-consent-pro'), 0);
    }),

    check('the paywall does not sell AI that is already free', async (t) => {
      const app = await t.open({ seed: await seed('sample'), path: '/paywall?reason=ai' });
      await expectText(app.page.getByTestId('paywall-header-title'), 'AI is already included');
      await expectVisible(app.page.getByTestId('paywall-benefit-unlimited'));
      await expectCount(app.page.getByTestId('paywall-benefit-stylist'), 0);
      await app.shot('paywall-open-ai');
    }),
  ],
});
