/**
 * The Stylist tab and its tools in a build with no AI server. Everything the device can do must
 * work: the on-device stylist, scoring from the wardrobe, the saved battle, and purchase advice
 * from the form. Each place the AI would have been says that this build has none, once.
 */
import {
  assert,
  check,
  defineFlow,
  expectCount,
  expectHidden,
  expectPath,
  expectText,
  expectVisible,
  seed,
} from '../lib';
import type { AppHandle, Locator, Page } from '../lib';

const replies = (page: Page): Locator => page.getByTestId('stylist-reply');
const inLastReply = (page: Page, part: string): Locator =>
  replies(page).last().getByTestId(`stylist-reply-${part}`);

function expectNoWarnings(app: AppHandle): void {
  assert.deepEqual(app.diagnostics.consoleWarnings, [], 'the console has warnings');
}

export default defineFlow({
  name: 'stylist-no-server',
  description: 'The stylist chat and its tools in a build without an AI server',
  build: 'no-server',
  checks: [
    check('the on-device stylist answers, and the note says this build has no AI server', async (t) => {
      assert.equal(t.apiUrl, null, 'this build has no server');
      // Pro and consent change nothing when there is no server to call.
      const app = await t.open({ seed: await seed('pro'), path: '/stylist' });
      const { page } = app;
      await expectCount(page.getByTestId('stylist-notice'), 1);
      await expectText(page.getByTestId('stylist-notice-text'), 'no AI server');
      await app.shot('empty');

      await page.getByTestId('stylist-input').fill('What should I wear to work tomorrow?');
      await page.getByTestId('stylist-input').press('Enter');
      await expectText(inLastReply(page, 'source'), /on this device/i);
      await expectVisible(inLastReply(page, 'outfit-0'));
      await expectHidden(inLastReply(page, 'ending'));

      await page.getByTestId('stylist-followup-0').click();
      await expectCount(replies(page), 2);
      await expectText(inLastReply(page, 'source'), /on this device/i);
      await app.shot('conversation');

      await t.step('the note leads to the settings that explain it', async () => {
        await page.getByTestId('stylist-notice-fix').click();
        await expectPath(page, /\/settings/);
      });
      expectNoWarnings(app);
    }),

    check('outfit check scores from the wardrobe, and the photo side says what is missing', async (t) => {
      const sample = await seed('pro');
      const app = await t.open({ seed: sample, path: '/check' });
      const { page } = app;
      // The way that works is the one that opens.
      await expectVisible(page.getByTestId('check-wardrobe-section'));
      await page.getByTestId('check-choose-outfit').click();
      await page.getByTestId(`check-outfits-${sample.outfit('Cold morning').id}-open`).click();
      await expectText(page.getByTestId('check-selection'), 'Cold morning');
      await expectText(page.getByTestId('check-engine-source'), /scored on this device/i);
      await expectVisible(page.getByTestId('check-score-ring'));

      await page.getByTestId('check-mode-photo').click();
      await expectVisible(page.getByTestId('check-photo-lead'));
      await expectText(page.getByTestId('check-ai-notice-title'), 'AI is not part of this build');
      await expectHidden(page.getByTestId('check-photo'));
      await expectHidden(page.getByTestId('check-run'));
      await app.shot('photo-side');
      await page.getByTestId('check-use-wardrobe').click();
      await expectText(page.getByTestId('check-selection'), 'Cold morning');
      expectNoWarnings(app);
    }),

    check('the saved battle works, and the photo side says what is missing', async (t) => {
      const sample = await seed('sample');
      const app = await t.open({
        seed: sample,
        path: `/battle?a=${sample.outfit('Office blue').id}&b=${sample.outfit('Dinner out').id}`,
      });
      const { page } = app;
      await expectVisible(page.getByTestId('battle-result'));
      await expectText(page.getByTestId('battle-result-source'), /compared on this device/i);
      await expectText(page.getByTestId('battle-headline'), /takes it|Too close to call/);

      await page.getByTestId('battle-mode-photos').click();
      await expectText(page.getByTestId('battle-ai-notice-title'), 'AI is not part of this build');
      await expectHidden(page.getByTestId('battle-photo-a'));
      await app.shot('photo-side');
      await page.getByTestId('battle-use-saved').click();
      await expectVisible(page.getByTestId('battle-result'));
      expectNoWarnings(app);
    }),

    check(
      'a described piece is judged and can be added, and the photo side says what is missing',
      async (t) => {
        const sample = await seed('sample');
        const app = await t.open({ seed: sample, path: '/shop' });
        const { page } = app;
        await expectVisible(page.getByTestId('shop-form'));
        await page.getByTestId('shop-piece-category-top').click();
        await page.getByTestId('shop-piece-type-sweater').click();
        await page.getByTestId('shop-piece-color-picker-6d1a2d').click();
        await page.getByTestId('shop-judge').click();
        await expectText(page.getByTestId('shop-advice-source'), /judged on this device/i);
        await expectText(page.getByTestId('shop-advice-verdict'), /^(Buy it|Think it over|Skip it)$/);
        await page.getByTestId('shop-add').click();
        await expectText(page.getByTestId('toast'), 'Burgundy sweater added to your wardrobe');
        const wardrobe = await app.stored('wardrobe');
        assert.equal(wardrobe?.garments.length, sample.wardrobe.garments.length + 1);

        await page.getByTestId('shop-mode-photo').click();
        await expectText(page.getByTestId('shop-ai-notice-title'), 'AI is not part of this build');
        await expectHidden(page.getByTestId('shop-photo'));
        await app.shot('photo-side');
        await page.getByTestId('shop-use-form').click();
        await expectVisible(page.getByTestId('shop-advice'));
        expectNoWarnings(app);
      },
    ),
  ],
});
