/**
 * The paywall in a build without billing: it still says what Pro is, but purchasing is switched
 * off and explained, and nothing on the screen can turn Pro on.
 */
import {
  assert,
  check,
  defineFlow,
  expectCount,
  expectDisabled,
  expectPath,
  expectText,
  expectVisible,
  seed,
} from '../lib';

export default defineFlow({
  name: 'start-no-billing',
  description: 'The paywall in a build where purchases are not available',
  build: 'no-billing',
  checks: [
    check('purchasing is disabled and explained', async (t) => {
      const app = await t.open({ seed: await seed('sample'), path: '/paywall?reason=ai' });
      const page = app.page;
      await expectText(page.getByTestId('paywall-header-title'), 'The AI features are part of Pro');
      await expectVisible(page.getByTestId('paywall-benefit-unlimited'));

      await expectText(
        page.getByTestId('paywall-billing-note'),
        'Purchases are not available in this build.',
      );
      await expectText(
        page.getByTestId('paywall-billing-note'),
        'Everything on the free plan keeps working.',
      );
      await expectDisabled(page.getByTestId('paywall-purchase'));
      await expectCount(page.getByTestId('paywall-restore'), 0);

      await t.step('the plans are listed but cannot be chosen', async () => {
        await expectVisible(page.getByTestId('paywall-plan-pro_yearly'));
        await expectDisabled(page.getByTestId('paywall-plan-pro_yearly'));
        await expectDisabled(page.getByTestId('paywall-plan-pro_monthly'));
        assert.equal(await page.getByTestId('paywall-plan-pro_yearly').getAttribute('aria-checked'), 'false');
      });
      await app.shot('paywall-no-billing');

      await t.step('pressing the button anyway changes nothing', async () => {
        await page.getByTestId('paywall-purchase').click({ force: true });
        await expectPath(page, '/paywall');
        assert.equal((await app.stored('profile'))?.isPro, false);
        await expectCount(page.getByTestId('paywall-error'), 0);
      });
    }),

    check('a user who already has Pro is not offered a way to switch it off', async (t) => {
      const app = await t.open({ seed: await seed('pro'), path: '/paywall' });
      await expectText(app.page.getByTestId('paywall-header-title'), 'You have Pro');
      await expectCount(app.page.getByTestId('paywall-switch-free'), 0);
      await expectVisible(app.page.getByTestId('paywall-done'));
      await app.page.getByTestId('paywall-done').click();
      await expectPath(app.page, '/profile');
    }),

    check('the free limit still sends a full wardrobe to the paywall', async (t) => {
      const app = await t.open({ seed: await seed('atLimit') });
      await app.page.getByTestId('today-add').click();
      await expectPath(app.page, '/paywall?reason=item_limit');
      await expectText(app.page.getByTestId('paywall-header-title'), 'Your free wardrobe is full');
      await expectDisabled(app.page.getByTestId('paywall-purchase'));
    }),
  ],
});
