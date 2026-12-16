/**
 * The outfit screens and the planner in a build with no AI server at all. Everything they do is
 * done on the device, and the one thing that is not (the AI stylist's outfits) says so.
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
  shiftDay,
} from '../lib';
import type { AppHandle } from '../lib';

const TODAY = '2026-12-15';
const NOW = `${TODAY}T09:30:00`;

interface StoredWardrobe {
  outfits: { id: string; source: string }[];
  wearLogs: { date: string }[];
  plans: { date: string; outfitId: string }[];
}

const waitForWardrobe = async (
  app: AppHandle,
  accept: (wardrobe: StoredWardrobe) => boolean,
): Promise<StoredWardrobe> =>
  (await app.waitForStored(
    'wardrobe',
    (state) => state !== null && accept(state as unknown as StoredWardrobe),
  )) as unknown as StoredWardrobe;

export default defineFlow({
  name: 'outfits-no-server',
  description: 'The generator, the builder and the planner in a build without an AI server',
  build: 'no-server',
  checks: [
    check(
      'ideas are picked on the device, and the screen says the AI stylist is not part of this build',
      async (t) => {
        assert.equal(t.apiUrl, null, 'this build has no server address');
        // Pro and consent given: the only thing missing is the server itself.
        const app = await t.open({
          now: NOW,
          seed: await seed('pro', { today: TODAY }),
          path: '/outfit/generate?occasion=work',
        });
        const { page } = app;
        const cards = page.locator('[data-testid^="generate-outfit-"][data-testid$="-open"]');
        await expectCount(cards, 3);
        await expectText(page.getByTestId('generate-outfit-0'), /picked on this device/i);
        await expectText(page.getByTestId('generate-ai-notice-title'), 'AI is not part of this build');
        await expectHidden(page.getByTestId('generate-ai-ask'));
        await app.shot('ideas');

        await t.step('every action on an idea works without a server', async () => {
          await page.getByTestId('generate-show-different').click();
          await expectCount(cards, 3);
          await page.getByTestId('generate-outfit-0-actions-save').click();
          await page.getByTestId('generate-outfit-0-actions-wear').click();
          const wardrobe = await waitForWardrobe(
            app,
            (state) => state.outfits.length === 5 && state.wearLogs.some((log) => log.date === TODAY),
          );
          assert.equal(wardrobe.outfits[4]?.source, 'engine');
          await page.getByTestId('generate-outfit-1-swap').click();
          await page.locator('[data-testid^="generate-swap-piece-"]').first().click();
          await expectVisible(page.getByTestId('generate-swap-options'));
          await page.getByTestId('generate-swap-option-0').click();
          await expectText(page.getByTestId('generate-outfit-1'), /adjusted by you/i);
        });

        await t.step('the notice leads to the settings, where the build is explained', async () => {
          await page.getByTestId('generate-ai-notice-fix').click();
          await expectPath(page, '/settings');
        });
      },
    ),

    check('the builder scores and saves, and the planner fills the week, all on the device', async (t) => {
      const app = await t.open({
        now: NOW,
        seed: await seed('sample', { today: TODAY }),
        path: '/outfit/builder',
      });
      const { page } = app;

      await t.step('build and save', async () => {
        await page.getByTestId('builder-row-top-open').click();
        await page.getByTestId('builder-picker-item-g-olive-polo').click();
        await page.getByTestId('builder-picker-confirm').click();
        await page.getByTestId('builder-row-bottom-open').click();
        await page.getByTestId('builder-picker-item-g-beige-chinos').click();
        await expectVisible(page.getByTestId('builder-breakdown-ring'));
        await page.getByTestId('builder-save').click();
        await expectVisible(page.getByTestId('outfit-screen'));
        await expectVisible(page.getByTestId('outfit-score-ring'));
        await waitForWardrobe(app, (state) => state.outfits.length === 5);
      });

      await t.step('plan my week', async () => {
        await app.goto('/planner');
        await page.getByTestId('planner-plan-week').click();
        await expectText(page.getByTestId('planner-week-plan-intro'), 'Picked on this device');
        await expectText(page.getByTestId('planner-week-plan-accept'), 'Plan 4 days');
        await page.getByTestId('planner-week-plan-accept').click();
        const wardrobe = await waitForWardrobe(app, (state) => state.plans.length === 7);
        const week = wardrobe.plans.filter((plan) => plan.date >= TODAY && plan.date <= shiftDay(TODAY, 6));
        assert.equal(new Set(week.map((plan) => plan.outfitId)).size, 7, 'seven days, seven outfits');
        await app.shot('week-planned');
      });
    }),
  ],
});
