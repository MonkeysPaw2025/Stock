/**
 * The wardrobe, adding pieces and the piece page in a build with no AI server at all. Everything
 * here runs on the device: the add flow is filled in by hand, and nothing is ever sent.
 */
import {
  PHOTO_COLORS,
  assert,
  check,
  chooseFiles,
  defineFlow,
  expectHidden,
  expectPath,
  expectText,
  expectValue,
  expectVisible,
  garmentPhoto,
  seed,
} from '../lib';

export default defineFlow({
  name: 'wardrobe-no-server',
  description: 'The wardrobe screens in a build without an AI server',
  build: 'no-server',
  checks: [
    check('adding from a photo works by hand, and says what a server would add', async (t) => {
      assert.equal(t.apiUrl, null, 'this build has no server address');
      // Pro and consent given: the only thing missing is the server itself.
      const app = await t.open({ seed: await seed('pro'), path: '/wardrobe' });
      const { page } = app;
      await page.getByTestId('wardrobe-add').click();
      await expectPath(page, '/garment/new');

      await t.step('the first step explains, and its fix leads to the settings', async () => {
        await expectText(page.getByTestId('garment-new-ai-notice-title'), 'AI is not part of this build');
        await expectText(
          page.getByTestId('garment-new-ai-notice'),
          'reads each photo and fills in the details',
        );
        await expectHidden(page.getByTestId('garment-new-ai-ready'));
        await app.shot('source');
      });

      await t.step('two photos become two pieces to fill in, the first one open', async () => {
        await chooseFiles(page, () => page.getByTestId('garment-new-source-library').click(), [
          await garmentPhoto({ shape: 'trousers', color: PHOTO_COLORS.camel }),
          await garmentPhoto({ shape: 'tee', color: PHOTO_COLORS.green }),
        ]);
        await expectVisible(page.getByTestId('draft-1'));
        await expectText(page.getByTestId('garment-new-header-title'), 'Review 2 pieces');
        await expectVisible(page.getByTestId('draft-0-form'));
        await expectHidden(page.getByTestId('draft-1-form'));
        await expectText(page.getByTestId('draft-1-status'), 'Needs a colour');
        await expectText(page.getByTestId('garment-new-ai-notice-title'), 'AI is not part of this build');
        await expectText(page.getByTestId('garment-new-ai-fallback'), 'Without it you add them by hand');
        // No server means no cutout either, and nothing that pretends otherwise.
        await expectHidden(page.getByTestId('draft-0-cutout'));
        await expectHidden(page.getByTestId('garment-new-cutout-all'));
        await expectHidden(page.getByTestId('garment-new-readable'));
        await app.shot('by-hand');
      });

      await t.step('good defaults: a type and a colour are enough', async () => {
        await page.getByTestId('draft-0-form-category-bottom').click();
        await page.getByTestId('draft-0-form-type-trousers').click();
        await page.getByTestId('draft-0-form-color-picker-c19a6b').click();
        await expectValue(page.getByTestId('draft-0-form-name'), 'Camel trousers');
        await expectText(page.getByTestId('draft-0-form-details-summary'), 'Wool');
        await page.getByTestId('draft-0-done').click();
        await expectText(page.getByTestId('draft-0-name'), 'Camel trousers');

        await page.getByTestId('draft-1-edit').click();
        await page.getByTestId('draft-1-form-color-picker-2e7d4f').click();
        await expectValue(page.getByTestId('draft-1-form-name'), 'Green T-shirt');
        await page.getByTestId('draft-1-done').click();
      });

      await t.step('both are saved with their photos, on the device', async () => {
        await page.getByTestId('garment-new-save').click();
        await expectPath(page, '/wardrobe?tab=pieces');
        await expectText(page.getByTestId('toast'), '2 pieces added');
        const wardrobe = await app.waitForStored('wardrobe', (stored) => stored.garments.length === 34);
        const added = wardrobe.garments.filter((garment) => garment.source === 'photo');
        assert.deepEqual(
          added.map((garment) => garment.name),
          ['Camel trousers', 'Green T-shirt'],
        );
        assert.ok(
          added.every((garment) => garment.imageRef),
          'each keeps its photo',
        );
        await expectVisible(page.getByTestId(`wardrobe-piece-${added[0]?.id ?? ''}`));
        await app.shot('saved');
      });
    }),

    check('the wardrobe and a piece need no server', async (t) => {
      const sample = await seed('sample');
      const blazer = sample.garment('Navy blazer');
      const app = await t.open({ seed: sample, path: '/wardrobe' });
      const { page } = app;
      await expectText(page.getByTestId('wardrobe-count'), '32 pieces');
      await page.getByTestId('wardrobe-search').fill('blazer');
      await expectText(page.getByTestId('wardrobe-count'), '1 of 32 pieces');
      await page.getByTestId(`wardrobe-piece-${blazer.id}`).click();
      await expectPath(page, `/garment/${blazer.id}`);
      await expectVisible(page.getByTestId('garment-style'));
      await page.getByTestId('garment-laundry').click();
      await expectText(page.getByTestId('garment-state'), 'In the laundry');
      await app.shot('piece');
      await page.getByTestId('garment-header-back').click();
      await expectPath(page, '/wardrobe');
      await expectText(page.getByTestId(`wardrobe-piece-${blazer.id}`), 'In the laundry');
    }),
  ],
});
