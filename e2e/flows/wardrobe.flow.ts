/**
 * The wardrobe, adding pieces and a piece's own page, against a build with an AI server.
 *
 * What a regression here would break: finding pieces (search, filters, order), acting on several
 * at once, the free limit, the add flow in each of its states (read by the server, filled in by
 * hand, failed), and the piece page's actions.
 */
import {
  PHOTO_COLORS,
  assert,
  blankPhoto,
  brokenPhoto,
  check,
  chooseFiles,
  defineFlow,
  eventually,
  expectCount,
  expectDisabled,
  expectEnabled,
  expectHidden,
  expectPath,
  expectText,
  expectValue,
  expectVisible,
  flatLayPhoto,
  garmentPhoto,
  seed,
} from '../lib';
import type { AppHandle, Locator, Page } from '../lib';

const tiles = (page: Page): Locator => page.locator('[data-testid^="wardrobe-piece-"]');
const tile = (page: Page, id: string): Locator => page.getByTestId(`wardrobe-piece-${id}`);
const outfitCards = (page: Page): Locator =>
  page.locator('[data-testid^="wardrobe-outfit-o-"][data-testid$="-open"]');

/** Presses and holds, the way a finger does. A click is too short to count as a long press. */
async function longPress(page: Page, target: Locator): Promise<void> {
  const box = await target.boundingBox();
  assert.ok(box, 'the element to press is on screen');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

/** Picks photos through the "choose from library" row of the add flow's first step. */
async function pickFromLibrary(app: AppHandle, files: Parameters<typeof chooseFiles>[2]): Promise<void> {
  await chooseFiles(app.page, () => app.page.getByTestId('garment-new-source-library').click(), files);
}

/** The screens visited so far logged no warning: a quiet console is part of the bar. */
function expectNoWarnings(app: AppHandle): void {
  assert.deepEqual(app.diagnostics.consoleWarnings, [], 'the console has warnings');
}

const camelTrousers = (): ReturnType<typeof garmentPhoto> =>
  garmentPhoto({ shape: 'trousers', color: PHOTO_COLORS.camel });

export default defineFlow({
  name: 'wardrobe',
  description: 'Pieces and outfits, adding pieces, and the piece page, with an AI server',
  checks: [
    // -------------------------------------------------------------------------------------------
    // The wardrobe tab
    // -------------------------------------------------------------------------------------------

    check('pieces can be searched, filtered and sorted', async (t) => {
      const app = await t.open({ seed: await seed('sample'), path: '/wardrobe' });
      const { page } = app;
      const count = page.getByTestId('wardrobe-count');
      await expectVisible(page.getByTestId('wardrobe-grid'));
      await expectText(count, '32 pieces');
      await expectText(page.getByTestId('wardrobe-category-all'), 'All 32');
      await expectText(page.getByTestId('wardrobe-category-top'), 'Tops 10');
      await app.shot('pieces');

      await t.step('sample pieces do not use up the free plan', async () => {
        await expectText(page.getByTestId('wardrobe-limit-label'), '0 of 10 free pieces used');
        await expectText(page.getByTestId('wardrobe-sample-note'), '32 of these are sample pieces');
      });

      await t.step('search matches names and colours', async () => {
        await page.getByTestId('wardrobe-search').fill('navy');
        await expectText(count, '6 of 32 pieces');
        await expectCount(tiles(page), 6);
        // Dark indigo jeans are navy by colour, not by name.
        await expectVisible(tile(page, 'g-dark-indigo-jeans'));
      });

      await t.step('a category narrows the search further, and the chips count what is left', async () => {
        await expectText(page.getByTestId('wardrobe-category-outerwear'), 'Outerwear 2');
        await page.getByTestId('wardrobe-category-outerwear').click();
        await expectText(count, '2 of 32 pieces');
        await expectCount(tiles(page), 2);
        await expectVisible(tile(page, 'g-navy-blazer'));
        await expectVisible(tile(page, 'g-navy-rain-shell'));
      });

      await t.step('clear brings everything back', async () => {
        await page.getByTestId('wardrobe-clear-filters').click();
        await expectText(count, '32 pieces');
        await expectValue(page.getByTestId('wardrobe-search'), '');
        await expectHidden(page.getByTestId('wardrobe-clear-filters'));
      });

      await t.step('colour and season filters apply while the sheet is open', async () => {
        await page.getByTestId('wardrobe-filter-open').click();
        await expectVisible(page.getByTestId('wardrobe-filters'));
        await page.getByTestId('wardrobe-filter-color-blue').click();
        await expectText(page.getByTestId('wardrobe-filter-done'), 'Show 8 pieces');
        await page.getByTestId('wardrobe-filter-season-winter').click();
        await expectText(page.getByTestId('wardrobe-filter-done'), 'Show 6 pieces');
        await app.shot('filters');
        await page.getByTestId('wardrobe-filter-done').click();
        await expectHidden(page.getByTestId('wardrobe-filters'));
        await expectText(count, '6 of 32 pieces');
        await expectText(page.getByTestId('wardrobe-filter-count'), '2');
        await expectVisible(tile(page, 'g-navy-blazer'));
        await expectHidden(tile(page, 'g-navy-cap'));
        await expectHidden(tile(page, 'g-olive-polo'));
      });

      await t.step('an empty result says so and offers the way out', async () => {
        await page.getByTestId('wardrobe-search').fill('zzz');
        await expectVisible(page.getByTestId('wardrobe-no-match'));
        await page.getByTestId('wardrobe-no-match-clear').click();
        await expectText(count, '32 pieces');
        await expectHidden(page.getByTestId('wardrobe-filter-count'));
      });

      await t.step('sorting by name puts the first of the alphabet first', async () => {
        await page.getByTestId('wardrobe-sort-open').click();
        await expectVisible(page.getByTestId('wardrobe-sort'));
        await page.getByTestId('wardrobe-sort-name').click();
        await expectHidden(page.getByTestId('wardrobe-sort'));
        await expectText(page.getByTestId('wardrobe-sort-open'), 'Name');
        await expectText(tiles(page).first(), 'Beige chinos');
      });

      await t.step('sorting by wear shows the count on each tile', async () => {
        await page.getByTestId('wardrobe-sort-open').click();
        await page.getByTestId('wardrobe-sort-most_worn').click();
        await expectText(tiles(page).first(), /Worn (once|\d+ times)/);
      });

      await t.step('a piece opens its page', async () => {
        await tile(page, 'g-navy-blazer').click();
        await expectPath(page, '/garment/g-navy-blazer');
        await expectVisible(page.getByTestId('garment-hero'));
      });
    }),

    check('a large wardrobe is drawn a screen at a time', async (t) => {
      const large = await seed('large');
      const inRotation = large.wardrobe.garments.filter((garment) => !garment.archived);
      for (const viewport of ['phone', 'wide'] as const) {
        await t.step(viewport, async () => {
          const app = await t.open({ seed: large, path: '/wardrobe', viewport });
          const { page } = app;
          await expectText(page.getByTestId('wardrobe-count'), `${inRotation.length} pieces`);
          const drawn = await tiles(page).count();
          assert.ok(drawn > 0, 'some tiles are drawn');
          assert.ok(
            drawn < inRotation.length,
            `only part of ${inRotation.length} pieces is drawn at first, not ${drawn}`,
          );

          // Every row holds as many tiles as the width allows: three on a phone, four in the wide column.
          const tops = await tiles(page).evaluateAll((elements) =>
            elements.slice(0, 8).map((element) => Math.round(element.getBoundingClientRect().top)),
          );
          const firstRow = tops.filter((top) => top === tops[0]).length;
          assert.equal(firstRow, viewport === 'phone' ? 3 : 4);
          await app.shot('large');

          // The end of the list can be reached, and the last piece is drawn once it is.
          const last = [...inRotation]
            .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
            .at(-1);
          assert.ok(last);
          await eventually(
            async () => {
              await page.getByTestId('wardrobe-grid').evaluate((element) => {
                element.scrollTop = element.scrollHeight;
              });
              return tile(page, last.id).isVisible();
            },
            (visible) => visible,
            () => `expected ${last.name} to be drawn after scrolling to the end`,
          );
          await app.close();
        });
      }
    }),

    check('an empty wardrobe leads somewhere, and so does a small one', async (t) => {
      const app = await t.open({ seed: await seed('empty'), path: '/wardrobe' });
      const { page } = app;
      await expectVisible(page.getByTestId('wardrobe-empty'));
      await expectHidden(page.getByTestId('wardrobe-select'));
      await app.shot('empty-pieces');

      await t.step('outfits explain that they need pieces first', async () => {
        await page.getByTestId('wardrobe-tab-outfits').click();
        await expectPath(page, '/wardrobe?tab=outfits');
        await expectVisible(page.getByTestId('wardrobe-outfits-empty'));
        await expectVisible(page.getByTestId('wardrobe-outfits-add-piece'));
        await expectHidden(page.getByTestId('wardrobe-outfit-generate'));
        await app.shot('empty-outfits');
        await page.getByTestId('wardrobe-tab-pieces').click();
      });

      await t.step('"choose from library" opens the picker without asking again', async () => {
        // The tap that led to the add flow is what lets the browser open the picker there.
        await chooseFiles(
          page,
          () => page.getByTestId('wardrobe-empty-library').click(),
          await camelTrousers(),
        );
        await expectPath(page, '/garment/new?source=library');
        await expectVisible(page.getByTestId('draft-0-form'));
        await page.getByTestId('garment-new-header-back').click();
        await page.getByTestId('confirm-dialog-confirm').click();
        await expectPath(page, '/wardrobe');
        assert.equal((await app.stored('wardrobe'))?.garments.length ?? 0, 0, 'leaving saves nothing');
      });

      await t.step('the same link opened cold shows the choice, because no tap came with it', async () => {
        await app.goto('/garment/new?source=library');
        await expectVisible(page.getByTestId('garment-new-source-library'));
        await expectHidden(page.getByTestId('draft-0'));
        await app.goto('/wardrobe');
      });

      await t.step('"add without a photo" goes straight to the form', async () => {
        await page.getByTestId('wardrobe-empty-manual').click();
        await expectPath(page, '/garment/new?source=manual');
        await expectVisible(page.getByTestId('draft-0-form'));
        await page.getByTestId('garment-new-header-back').click();
        await expectPath(page, '/wardrobe');
      });

      await t.step('the sample wardrobe fills the grid without touching the free plan', async () => {
        await page.getByTestId('wardrobe-empty-sample').click();
        await expectText(page.getByTestId('toast'), '32 sample pieces added');
        await expectText(page.getByTestId('wardrobe-count'), '32 pieces');
        await expectText(page.getByTestId('wardrobe-limit-label'), '0 of 10 free pieces used');
        const wardrobe = await app.waitForStored('wardrobe', (stored) => stored.garments.length === 32);
        assert.ok(wardrobe.garments.every((garment) => garment.source === 'demo'));
      });

      await t.step('with pieces and no outfits, both ways to make one are offered', async () => {
        await page.getByTestId('wardrobe-tab-outfits').click();
        await expectVisible(page.getByTestId('wardrobe-outfits-empty'));
        await expectVisible(page.getByTestId('wardrobe-outfit-build'));
        await page.getByTestId('wardrobe-outfit-generate').click();
        await expectPath(page, '/outfit/generate');
      });

      await t.step('the sample pieces can be removed again', async () => {
        await app.goto('/wardrobe');
        await page.getByTestId('wardrobe-grid').evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        await page.getByTestId('wardrobe-sample-remove').click();
        await page.getByTestId('confirm-dialog-confirm').click();
        await expectVisible(page.getByTestId('wardrobe-empty'));
        await app.waitForStored('wardrobe', (stored) => stored.garments.length === 0);
      });

      await t.step('a small wardrobe ends with an add tile and says what it lacks', async () => {
        const small = await t.open({ seed: await seed('small'), path: '/wardrobe' });
        await expectCount(tiles(small.page), 3);
        await expectVisible(small.page.getByTestId('wardrobe-add-tile'));
        // Three pieces and no shoes among them.
        await expectText(small.page.getByTestId('wardrobe-tip'), 'Add a pair of shoes');
        await expectText(small.page.getByTestId('wardrobe-limit-label'), '3 of 10 free pieces used');
        await small.shot('small');
        await small.page.getByTestId('wardrobe-add-tile').click();
        await expectPath(small.page, '/garment/new');
      });
    }),

    check('saved outfits are filtered by favourites and occasion', async (t) => {
      const sample = await seed('sample');
      const app = await t.open({ seed: sample, path: '/wardrobe?tab=outfits' });
      const { page } = app;
      const count = page.getByTestId('wardrobe-outfit-count');
      const total = sample.wardrobe.outfits.length;
      const favorites = sample.wardrobe.outfits.filter((outfit) => outfit.favorite);
      const work = sample.wardrobe.outfits.filter((outfit) => outfit.occasion === 'work');
      assert.ok(
        favorites.length > 0 && favorites.length < total,
        'the seed has some favourite outfits, not all',
      );
      assert.ok(work.length > 0 && work.length < total, 'the seed has some work outfits, not all');

      await t.step('the route decides which view is showing', async () => {
        await expectVisible(page.getByTestId('wardrobe-outfits'));
        await expectHidden(page.getByTestId('wardrobe-grid'));
        await expectHidden(page.getByTestId('wardrobe-add'));
        await expectText(count, `${total} outfits`);
        await expectCount(outfitCards(page), total);
        await app.shot('outfits');
      });

      await t.step('favourites', async () => {
        await page.getByTestId('wardrobe-outfit-favorites').click();
        await expectText(count, `${favorites.length} of ${total} outfits`);
        await expectCount(outfitCards(page), favorites.length);
        await page.getByTestId('wardrobe-outfit-favorites').click();
        await expectText(count, `${total} outfits`);
      });

      await t.step('occasion', async () => {
        await page.getByTestId('wardrobe-outfit-occasion-work').click();
        await expectText(count, `${work.length} of ${total} outfits`);
        for (const outfit of work) await expectVisible(page.getByTestId(`wardrobe-outfit-${outfit.id}`));
        await page.getByTestId('wardrobe-outfit-clear').click();
        await expectText(count, `${total} outfits`);
      });

      await t.step('the filters survive a look at the pieces', async () => {
        await page.getByTestId('wardrobe-outfit-favorites').click();
        await page.getByTestId('wardrobe-tab-pieces').click();
        await expectPath(page, '/wardrobe?tab=pieces');
        await expectVisible(page.getByTestId('wardrobe-grid'));
        await page.getByTestId('wardrobe-tab-outfits').click();
        await expectText(count, `${favorites.length} of ${total} outfits`);
      });

      await t.step('building by hand and an outfit both lead on', async () => {
        await page.getByTestId('wardrobe-outfit-build').click();
        await expectPath(page, '/outfit/builder');
        await app.goto('/wardrobe?tab=outfits');
        const first = sample.wardrobe.outfits[0];
        assert.ok(first);
        await page.getByTestId(`wardrobe-outfit-${first.id}-open`).click();
        await expectPath(page, `/outfit/${first.id}`);
      });
    }),

    check('several pieces go to the laundry, the archive or away at once', async (t) => {
      const sample = await seed('sample');
      const app = await t.open({ seed: sample, path: '/wardrobe' });
      const { page } = app;
      const tee = sample.garment('White crew tee');
      const jeans = sample.garment('Dark indigo jeans');
      const blazer = sample.garment('Navy blazer');
      const stored = (id: string) => async () =>
        (await app.stored('wardrobe'))?.garments.find((garment) => garment.id === id) ?? null;

      await t.step('a long press starts selecting with that piece', async () => {
        await longPress(page, tile(page, tee.id));
        await expectVisible(page.getByTestId('wardrobe-selection-bar'));
        await expectText(page.getByTestId('wardrobe-selection-count'), '1 selected');
        await expectPath(page, '/wardrobe');
        await tile(page, jeans.id).click();
        await expectText(page.getByTestId('wardrobe-selection-count'), '2 selected');
        await app.shot('selecting');
      });

      await t.step('laundry, with undo', async () => {
        await page.getByTestId('wardrobe-bulk-laundry').click();
        await expectText(page.getByTestId('toast'), '2 pieces moved to the laundry');
        await expectHidden(page.getByTestId('wardrobe-selection-bar'));
        await eventually(
          stored(tee.id),
          (garment) => garment?.inLaundry === true,
          () => 'expected the tee to be in the laundry',
        );
        await page.getByTestId('toast-action').click();
        await eventually(
          stored(tee.id),
          (garment) => garment?.inLaundry === false,
          () => 'expected undo to bring the tee back',
        );
        await eventually(
          stored(jeans.id),
          (garment) => garment?.inLaundry === false,
          () => 'expected undo to bring the jeans back',
        );
      });

      await t.step('archive takes pieces out of the wardrobe view and the archive shows them', async () => {
        await page.getByTestId('wardrobe-select').click();
        await expectText(page.getByTestId('wardrobe-selection-count'), 'Choose pieces');
        await expectDisabled(page.getByTestId('wardrobe-bulk-archive'));
        await tile(page, tee.id).click();
        await expectEnabled(page.getByTestId('wardrobe-bulk-archive'));
        await page.getByTestId('wardrobe-bulk-archive').click();
        await expectText(page.getByTestId('toast'), '1 piece archived');
        await expectText(page.getByTestId('wardrobe-count'), '31 pieces');
        await expectHidden(tile(page, tee.id));

        await page.getByTestId('wardrobe-search').fill('white crew');
        await expectText(page.getByTestId('wardrobe-no-match'), '1 archived piece fits');
        await page.getByTestId('wardrobe-show-archived').click();
        await expectVisible(tile(page, tee.id));
        await expectText(tile(page, tee.id), 'Archived');
        await page.getByTestId('wardrobe-clear-filters').click();
        await expectText(page.getByTestId('wardrobe-count'), '31 pieces');
      });

      await t.step('delete asks first and says what goes with the pieces', async () => {
        const affected = sample.wardrobe.outfits.filter(
          (outfit) => outfit.itemIds.includes(jeans.id) || outfit.itemIds.includes(blazer.id),
        ).length;
        assert.ok(affected > 0, 'the seed has outfits that use these pieces');
        await page.getByTestId('wardrobe-select').click();
        await tile(page, jeans.id).click();
        await tile(page, blazer.id).click();
        await page.getByTestId('wardrobe-bulk-delete').click();
        const dialog = page.getByTestId('confirm-dialog');
        await expectText(dialog, 'Delete 2 pieces?');
        await expectText(dialog, `taken out of ${affected} saved ${affected === 1 ? 'outfit' : 'outfits'}`);
        await app.shot('delete-confirm');

        await page.getByTestId('confirm-dialog-cancel').click();
        await expectText(page.getByTestId('wardrobe-selection-count'), '2 selected');
        assert.equal((await app.stored('wardrobe'))?.garments.length, 32, 'cancelling deletes nothing');

        await page.getByTestId('wardrobe-bulk-delete').click();
        await page.getByTestId('confirm-dialog-confirm').click();
        await expectText(page.getByTestId('toast'), '2 pieces deleted');
        const after = await app.waitForStored('wardrobe', (wardrobe) => wardrobe.garments.length === 30);
        assert.ok(
          after.outfits.every(
            (outfit) => !outfit.itemIds.includes(jeans.id) && !outfit.itemIds.includes(blazer.id),
          ),
          'no saved outfit still points at a deleted piece',
        );
        assert.ok(
          after.outfits.every((outfit) => outfit.itemIds.length >= 2),
          'no outfit is left with a single piece',
        );
        await expectHidden(page.getByTestId('wardrobe-selection-bar'));
      });

      await t.step('select all picks what is in view, and done leaves', async () => {
        await page.getByTestId('wardrobe-category-shoes').click();
        await page.getByTestId('wardrobe-select').click();
        await page.getByTestId('wardrobe-select-all').click();
        await expectText(page.getByTestId('wardrobe-selection-count'), '5 selected');
        await page.getByTestId('wardrobe-selection-done').click();
        await expectHidden(page.getByTestId('wardrobe-selection-bar'));
        assert.equal((await app.stored('wardrobe'))?.garments.length, 30);
        expectNoWarnings(app);
      });
    }),

    check('the free plan is shown quietly and enforced', async (t) => {
      const app = await t.open({ seed: await seed('atLimit'), path: '/wardrobe' });
      const { page } = app;
      await expectText(page.getByTestId('wardrobe-limit-label'), '10 of 10 free pieces used');
      await app.shot('at-limit');

      await t.step('adding at the limit opens the paywall with the reason', async () => {
        await page.getByTestId('wardrobe-add').click();
        await expectPath(page, '/paywall?reason=item_limit');
      });

      await t.step('so does the indicator', async () => {
        await app.goto('/wardrobe');
        await page.getByTestId('wardrobe-limit').click();
        await expectPath(page, '/paywall?reason=item_limit');
      });

      await t.step(
        'a link straight into the add flow is stopped too, and says this build does not charge',
        async () => {
          await app.goto('/garment/new?source=manual');
          await expectVisible(page.getByTestId('garment-new-full'));
          await expectText(page.getByTestId('garment-new-full'), 'This build does not charge');
          await expectHidden(page.getByTestId('garment-new-save'));
          await app.shot('full');
          await page.getByTestId('garment-new-full-pro').click();
          await expectPath(page, '/paywall?reason=item_limit');
        },
      );

      await t.step('Pro has no indicator and no limit', async () => {
        const pro = await t.open({ seed: await seed('atLimit', { pro: true }), path: '/wardrobe' });
        await expectVisible(pro.page.getByTestId('wardrobe-grid'));
        await expectHidden(pro.page.getByTestId('wardrobe-limit'));
        await pro.page.getByTestId('wardrobe-add').click();
        await expectPath(pro.page, '/garment/new');
        await expectVisible(pro.page.getByTestId('garment-new-source-library'));
      });
    }),

    // -------------------------------------------------------------------------------------------
    // Adding pieces
    // -------------------------------------------------------------------------------------------

    check('a piece without a photo is described by hand and saved', async (t) => {
      const app = await t.open({ seed: await seed('empty'), path: '/garment/new' });
      const { page } = app;
      await expectVisible(page.getByTestId('garment-new-source-manual'));
      await expectText(page.getByTestId('garment-new-room'), 'room for 10 more pieces');
      await app.shot('source');

      await page.getByTestId('garment-new-source-manual').click();
      await expectVisible(page.getByTestId('draft-0-form'));
      assert.equal(t.stub.callsTo('analyzeGarments').length, 0);

      await t.step('saving without a colour is stopped at the field', async () => {
        await page.getByTestId('garment-new-save').click();
        await expectText(page.getByTestId('toast'), 'Fill in what is marked');
        await expectVisible(page.getByTestId('draft-0-form-colors-error'));
        assert.equal((await app.stored('wardrobe'))?.garments.length ?? 0, 0);
      });

      await t.step('type and colour name the piece', async () => {
        await page.getByTestId('draft-0-form-category-outerwear').click();
        await page.getByTestId('draft-0-form-type-coat').click();
        await page.getByTestId('draft-0-form-color-picker-c19a6b').click();
        await expectValue(page.getByTestId('draft-0-form-name'), 'Camel coat');
        await expectHidden(page.getByTestId('draft-0-form-colors-error'));
        await app.shot('manual');
      });

      await t.step('saving lands on the new piece', async () => {
        await page.getByTestId('garment-new-save').click();
        await expectPath(page, /^\/garment\/[^/]+$/);
        await expectText(page.getByTestId('toast'), 'Camel coat added');
        await expectText(page.getByTestId('garment-header-title'), 'Camel coat');
        const wardrobe = await app.waitForStored('wardrobe', (stored) => stored.garments.length === 1);
        const [coat] = wardrobe.garments;
        assert.equal(coat?.source, 'manual');
        assert.equal(coat?.imageRef, null);
        assert.equal(coat?.subcategory, 'coat');
        assert.equal(coat?.category, 'outerwear');
        // A coat's defaults came with the type.
        assert.equal(coat?.warmth, 5);
      });

      await t.step('leaving half-way asks first', async () => {
        await app.goto('/garment/new?source=manual');
        await page.getByTestId('draft-0-form-color-picker-1b2a49').click();
        await page.getByTestId('garment-new-header-back').click();
        await expectText(page.getByTestId('confirm-dialog'), 'Discard what you added?');
        await page.getByTestId('confirm-dialog-cancel').click();
        await expectValue(page.getByTestId('draft-0-form-name'), 'Navy T-shirt');
        await page.getByTestId('garment-new-header-back').click();
        await page.getByTestId('confirm-dialog-confirm').click();
        await expectPath(page, '/wardrobe');
        assert.equal((await app.stored('wardrobe'))?.garments.length, 1);
      });

      await t.step("the browser's own back asks the same question", async () => {
        await page.getByTestId('wardrobe-add').click();
        await page.getByTestId('garment-new-source-manual').click();
        await page.getByTestId('draft-0-form-color-picker-1b2a49').click();
        await page.goBack();
        await expectText(page.getByTestId('confirm-dialog'), 'Discard what you added?');
        await page.getByTestId('confirm-dialog-cancel').click();
        await expectHidden(page.getByTestId('confirm-dialog'));
        await expectPath(page, '/garment/new');
        await expectValue(page.getByTestId('draft-0-form-name'), 'Navy T-shirt');
        await page.goBack();
        await page.getByTestId('confirm-dialog-confirm').click();
        await expectPath(page, '/wardrobe');
        await expectVisible(page.getByTestId('wardrobe-screen'));
        assert.equal((await app.stored('wardrobe'))?.garments.length, 1);
      });
    }),

    check('a photo is read by the server, checked and saved', async (t) => {
      const app = await t.open({ seed: await seed('pro'), path: '/garment/new' });
      const { page } = app;
      await expectVisible(page.getByTestId('garment-new-ai-ready'));
      await expectHidden(page.getByTestId('garment-new-ai-notice'));
      // Pro has no limit, so there is nothing to say about room.
      await expectHidden(page.getByTestId('garment-new-room'));

      await t.step('the loading state is shown while the photo is read', async () => {
        const hold = t.stub.stallNext('analyzeGarments');
        await pickFromLibrary(app, await camelTrousers());
        await hold.reached;
        await expectText(page.getByTestId('photo-0-status'), 'Reading the photo');
        await expectText(page.getByTestId('garment-new-save'), 'Getting your photos ready');
        await expectDisabled(page.getByTestId('garment-new-save'));
        await app.shot('reading');
        hold.release();
      });

      await t.step('what was found fills the form', async () => {
        await expectVisible(page.getByTestId('draft-0-form'));
        await expectValue(page.getByTestId('draft-0-form-name'), 'Camel trousers');
        await expectText(page.getByTestId('draft-0-status'), 'Read from the photo');
        await expectHidden(page.getByTestId('draft-0-review'));
        assert.equal(t.stub.callsTo('analyzeGarments').length, 1);
        await expectEnabled(page.getByTestId('garment-new-save'));
        await app.shot('read');
      });

      await t.step('the background cutout is a choice, with the original kept', async () => {
        await page.getByTestId('draft-0-cutout').click();
        await expectVisible(page.getByTestId('draft-0-picture'));
        assert.equal(await page.getByTestId('draft-0-picture-cutout').getAttribute('aria-checked'), 'true');
        assert.equal(
          await page.getByTestId('draft-0-picture-original').getAttribute('aria-checked'),
          'false',
        );
        await app.shot('cutout');
        await page.getByTestId('draft-0-picture-original').click();
        assert.equal(await page.getByTestId('draft-0-picture-original').getAttribute('aria-checked'), 'true');
        await page.getByTestId('draft-0-picture-cutout').click();
        assert.equal(t.stub.callsTo('cutout').length, 1);
      });

      await t.step('a correction is kept', async () => {
        await page.getByTestId('draft-0-form-name').fill('Sand chinos');
        await page.getByTestId('draft-0-form-type-chinos').click();
      });

      await t.step('saving lands on the piece, with its photo', async () => {
        await page.getByTestId('garment-new-save').click();
        await expectPath(page, /^\/garment\/[^/]+$/);
        await expectText(page.getByTestId('toast'), 'Sand chinos added');
        const wardrobe = await app.waitForStored('wardrobe', (stored) => stored.garments.length === 33);
        const added = wardrobe.garments.find((garment) => garment.name === 'Sand chinos');
        assert.ok(added, 'the piece is stored under the corrected name');
        assert.equal(added.source, 'photo');
        assert.equal(added.subcategory, 'chinos');
        assert.ok(added.imageRef, 'it has a stored photo');
        await expectVisible(page.getByTestId('garment-photo-remove'));
        await app.shot('saved');
      });
    }),

    check('one go can hold several photos and several pieces per photo', async (t) => {
      const app = await t.open({ seed: await seed('pro'), path: '/wardrobe' });
      const { page } = app;
      await page.getByTestId('wardrobe-add').click();
      await expectPath(page, '/garment/new');
      await pickFromLibrary(app, [
        await flatLayPhoto([
          { shape: 'tee', color: PHOTO_COLORS.navy },
          { shape: 'trousers', color: PHOTO_COLORS.olive },
          { shape: 'shoes', color: PHOTO_COLORS.black },
        ]),
        await garmentPhoto({ shape: 'tee', color: PHOTO_COLORS.red, backdrop: 'busy' }),
      ]);

      await t.step('every piece found is listed, in photo order', async () => {
        await expectVisible(page.getByTestId('draft-3'));
        await expectText(page.getByTestId('garment-new-header-title'), 'Review 4 pieces');
        await expectText(page.getByTestId('draft-0-name'), 'Navy t-shirt');
        await expectText(page.getByTestId('draft-1-name'), 'Olive trousers');
        await expectText(page.getByTestId('draft-2-name'), 'Black sneakers');
        await expectText(page.getByTestId('draft-3-name'), 'Red t-shirt');
        assert.equal(t.stub.callsTo('analyzeGarments').length, 2);
        await expectText(page.getByTestId('garment-new-save'), 'Save 4 pieces');
      });

      await t.step('a hard-to-read piece is marked, a clear one is not', async () => {
        await expectText(page.getByTestId('draft-0-status'), 'Read from the photo');
        await expectText(
          page.getByTestId('draft-3-status'),
          'Hard to read. Check the type, colours, pattern and material',
        );
        await app.shot('review');
      });

      await t.step('fixing a marked field clears that mark, accepting clears the rest', async () => {
        await page.getByTestId('draft-3-edit').click();
        await expectText(page.getByTestId('draft-3-review'), 'type, colours, pattern and material');
        // The guesses are marked on the fields themselves too.
        await expectText(page.getByTestId('draft-3-form-type-review'), /check this/i);
        await expectVisible(page.getByTestId('draft-3-form-colors-review'));
        await expectVisible(page.getByTestId('draft-3-form-pattern-review'));
        await page.getByTestId('draft-3-form-pattern-graphic').click();
        await expectText(page.getByTestId('draft-3-review'), 'type, colours and material are a best guess');
        await expectHidden(page.getByTestId('draft-3-form-pattern-review'));
        await expectVisible(page.getByTestId('draft-3-form-type-review'));
        await app.shot('review-open');
        await page.getByTestId('draft-3-accept').click();
        await expectHidden(page.getByTestId('draft-3-review'));
        await expectHidden(page.getByTestId('draft-3-form-type-review'));
        await page.getByTestId('draft-3-done').click();
        await expectText(page.getByTestId('draft-3-status'), 'Read from the photo');
      });

      await t.step(
        'backgrounds can be removed for all at once, and one photo is too busy for it',
        async () => {
          await page.getByTestId('garment-new-cutout-all').click();
          await expectText(page.getByTestId('draft-0-picture-note'), 'Background removed');
          await expectText(page.getByTestId('draft-3-picture-note'), 'too busy', { timeoutMs: 20_000 });
          await expectText(page.getByTestId('draft-2-picture-note'), 'Background removed');
          await page.getByTestId('draft-1-picture-toggle').click();
          await expectText(page.getByTestId('draft-1-picture-note'), 'Original photo kept');
          await expectEnabled(page.getByTestId('garment-new-save'));
        },
      );

      await t.step('an unticked piece is left out', async () => {
        await page.getByTestId('draft-2-keep').click();
        await expectText(page.getByTestId('draft-2-status'), 'Not saving this one');
        await expectText(page.getByTestId('garment-new-save'), 'Save 3 pieces');
      });

      await t.step('saving the batch lands on the wardrobe with the new pieces first', async () => {
        await page.getByTestId('garment-new-save').click();
        await expectPath(page, '/wardrobe?tab=pieces');
        await expectText(page.getByTestId('toast'), '3 pieces added');
        await expectText(page.getByTestId('wardrobe-count'), '35 pieces');
        await expectText(tiles(page).first(), 'Navy t-shirt');
        const wardrobe = await app.waitForStored('wardrobe', (stored) => stored.garments.length === 35);
        const added = wardrobe.garments.filter((garment) => garment.source === 'photo');
        assert.deepEqual(
          added.map((garment) => garment.name),
          ['Navy t-shirt', 'Olive trousers', 'Red t-shirt'],
        );
        assert.equal(added.find((garment) => garment.name === 'Red t-shirt')?.pattern, 'graphic');
        assert.ok(
          added.every((garment) => garment.imageRef),
          'each has its own stored picture',
        );
        assert.equal(new Set(added.map((garment) => garment.imageRef)).size, 3);
        await app.shot('saved-batch');
        expectNoWarnings(app);
      });
    }),

    check('a failed reading keeps the photo and offers retry or filling in by hand', async (t) => {
      const app = await t.open({ seed: await seed('pro'), path: '/garment/new' });
      const { page } = app;

      await t.step('the failure is shown with the photo still there', async () => {
        t.stub.failNext('analyzeGarments', 'rate_limited');
        await pickFromLibrary(app, await camelTrousers());
        await expectText(page.getByTestId('photo-0-status'), 'This photo was not read');
        await expectVisible(page.getByTestId('photo-0-retry'));
        await expectVisible(page.getByTestId('photo-0-by-hand'));
        await expectText(page.getByTestId('garment-new-save'), 'Nothing to save');
        await expectDisabled(page.getByTestId('garment-new-save'));
        await app.shot('failed');
      });

      await t.step('trying again reads it', async () => {
        await page.getByTestId('photo-0-retry').click();
        await expectValue(page.getByTestId('draft-0-form-name'), 'Camel trousers');
        assert.equal(t.stub.callsTo('analyzeGarments').length, 2);
      });

      await t.step('a photo with nothing in it says so and can be filled in by hand', async () => {
        await page.getByTestId('garment-new-more').click();
        await chooseFiles(
          page,
          () => page.getByTestId('garment-new-more-sheet-library').click(),
          await blankPhoto(),
        );
        await expectText(page.getByTestId('photo-1-status'), 'No clothing found');
        await expectText(page.getByTestId('photo-1-message'), 'No clothing is visible');
        await expectHidden(page.getByTestId('photo-1-retry'));
        await app.shot('nothing-found');
        await page.getByTestId('photo-1-by-hand').click();
        await expectVisible(page.getByTestId('draft-1-form'));
        await expectText(page.getByTestId('draft-1-status'), 'Needs a colour');
        await expectText(page.getByTestId('garment-new-save'), 'Save 2 pieces');
      });

      await t.step('an incomplete piece stops the save and opens itself', async () => {
        await page.getByTestId('draft-1-done').click();
        await expectHidden(page.getByTestId('draft-1-form'));
        await page.getByTestId('garment-new-save').click();
        await expectText(page.getByTestId('toast'), '1 piece still needs details');
        await expectVisible(page.getByTestId('draft-1-form-colors-error'));
        assert.equal((await app.stored('wardrobe'))?.garments.length, 32);
      });

      await t.step('a file that is not a photo can only be let go', async () => {
        await page.getByTestId('garment-new-more').click();
        await chooseFiles(
          page,
          () => page.getByTestId('garment-new-more-sheet-library').click(),
          brokenPhoto(),
        );
        await expectText(page.getByTestId('photo-2-status'), 'This file cannot be used');
        await expectHidden(page.getByTestId('photo-2-retry'));
        await expectHidden(page.getByTestId('photo-2-by-hand'));
        await page.getByTestId('photo-2-remove').click();
        await expectHidden(page.getByTestId('photo-2-status'));
      });

      await t.step('a failed photo can be filled in by hand too, or removed', async () => {
        t.stub.failNext('analyzeGarments', 'ai_bad_output');
        await page.getByTestId('garment-new-more').click();
        await chooseFiles(
          page,
          () => page.getByTestId('garment-new-more-sheet-library').click(),
          await camelTrousers(),
        );
        await expectText(page.getByTestId('photo-2-status'), 'This photo was not read');
        await page.getByTestId('photo-2-remove').click();
        await expectHidden(page.getByTestId('photo-2-status'));
        await expectText(page.getByTestId('garment-new-header-title'), 'Review 2 pieces');
        expectNoWarnings(app);
      });
    }),

    check('a save that fails keeps everything and can be tried again', async (t) => {
      const app = await t.open({ seed: await seed('pro'), path: '/garment/new' });
      const { page } = app;
      await pickFromLibrary(app, await camelTrousers());
      await expectValue(page.getByTestId('draft-0-form-name'), 'Camel trousers');
      await page.getByTestId('draft-0-form-name').fill('Weekend trousers');

      await t.step('storage refuses the photo: the error is shown and nothing is half-saved', async () => {
        await page.evaluate(() => {
          const stores = IDBObjectStore.prototype as IDBObjectStore & { realPut?: IDBObjectStore['put'] };
          stores.realPut = stores.put;
          stores.put = () => {
            throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
          };
        });
        await page.getByTestId('garment-new-save').click();
        await expectText(page.getByTestId('garment-new-save-error'), 'Not saved');
        await expectText(page.getByTestId('garment-new-save-error'), 'Everything you entered is still here');
        await expectValue(page.getByTestId('draft-0-form-name'), 'Weekend trousers');
        await expectPath(page, '/garment/new');
        assert.equal((await app.stored('wardrobe'))?.garments.length, 32);
        await app.shot('save-failed');
      });

      await t.step('trying again once storage works saves it', async () => {
        await page.evaluate(() => {
          const stores = IDBObjectStore.prototype as IDBObjectStore & { realPut?: IDBObjectStore['put'] };
          if (stores.realPut) stores.put = stores.realPut;
        });
        await expectText(page.getByTestId('garment-new-save'), 'Try again');
        await page.getByTestId('garment-new-save').click();
        await expectText(page.getByTestId('toast'), 'Weekend trousers added');
        const wardrobe = await app.waitForStored('wardrobe', (stored) => stored.garments.length === 33);
        assert.ok(wardrobe.garments.find((garment) => garment.name === 'Weekend trousers')?.imageRef);
      });
    }),

    check(
      'without Pro, consent, a reachable server or a model, the flow works by hand',
      async (t) => {
        await t.step(
          'not Pro: the notice says so, nothing is sent, the piece is filled in by hand',
          async () => {
            const app = await t.open({ seed: await seed('small'), path: '/garment/new' });
            const { page } = app;
            await expectText(page.getByTestId('garment-new-ai-notice-title'), 'AI is part of Pro');
            await expectText(
              page.getByTestId('garment-new-ai-notice'),
              'reads each photo and fills in the details',
            );
            await app.shot('not-pro-source');
            await pickFromLibrary(app, await camelTrousers());
            await expectVisible(page.getByTestId('draft-0-form'));
            await expectText(page.getByTestId('draft-0-status'), 'Needs a colour');
            await expectText(page.getByTestId('garment-new-ai-notice-title'), 'AI is part of Pro');
            await expectText(page.getByTestId('garment-new-ai-fallback'), 'Without it you add them by hand');
            await expectHidden(page.getByTestId('draft-0-cutout'));
            assert.equal(t.stub.callsTo('analyzeGarments').length, 0);
            assert.equal(t.stub.callsTo('cutout').length, 0);
            await app.shot('not-pro-by-hand');

            await page.getByTestId('draft-0-form-category-bottom').click();
            await page.getByTestId('draft-0-form-type-trousers').click();
            await page.getByTestId('draft-0-form-color-picker-c19a6b').click();
            await page.getByTestId('garment-new-save').click();
            await expectText(page.getByTestId('toast'), 'Camel trousers added');
            const wardrobe = await app.waitForStored('wardrobe', (stored) => stored.garments.length === 4);
            const added = wardrobe.garments.find((garment) => garment.name === 'Camel trousers');
            assert.equal(added?.source, 'photo');
            assert.ok(added?.imageRef, 'the photo is stored on the device');
            await page.getByTestId('garment-header-back').click();
            await expectText(page.getByTestId('wardrobe-limit-label'), '4 of 10 free pieces used');

            await page.getByTestId('wardrobe-add').click();
            await page.getByTestId('garment-new-ai-notice-fix').click();
            await expectPath(page, '/paywall?reason=ai');
            await app.close();
          },
        );

        await t.step(
          'no consent: nothing is sent until the user agrees, then the photo can be read',
          async () => {
            const app = await t.open({ seed: await seed('small', { pro: true }), path: '/garment/new' });
            const { page } = app;
            await expectText(page.getByTestId('garment-new-ai-notice-title'), 'AI needs your go-ahead');
            await pickFromLibrary(app, await camelTrousers());
            await expectVisible(page.getByTestId('draft-0-form'));
            assert.equal(t.stub.callsTo('analyzeGarments').length, 0);
            await expectHidden(page.getByTestId('garment-new-readable'));

            await page.getByTestId('garment-new-ai-notice-fix').click();
            await expectVisible(page.getByTestId('ai-consent-sheet'));
            await app.shot('consent');
            await page.getByTestId('ai-consent-allow').click();
            await expectHidden(page.getByTestId('ai-consent-sheet'));
            // Agreeing is not the same as asking for this photo to be sent: that stays a choice.
            assert.equal(t.stub.callsTo('analyzeGarments').length, 0);
            await expectHidden(page.getByTestId('garment-new-ai-notice'));
            await expectVisible(page.getByTestId('garment-new-readable'));
            await page.getByTestId('garment-new-read-photos').click();
            await expectValue(page.getByTestId('draft-0-form-name'), 'Camel trousers');
            assert.equal(t.stub.callsTo('analyzeGarments').length, 1);
            assert.equal((await app.stored('profile'))?.settings.aiConsent, true);
            await app.close();
          },
        );

        await t.step('unreachable server: said plainly, by hand works, and nothing is invented', async () => {
          const readings = t.stub.callsTo('analyzeGarments').length;
          const app = await t.open({ seed: await seed('pro'), path: '/garment/new', server: 'unreachable' });
          const { page } = app;
          await expectText(page.getByTestId('garment-new-ai-notice-title'), 'The AI server is not answering');
          await pickFromLibrary(app, await camelTrousers());
          await expectVisible(page.getByTestId('draft-0-form'));
          await expectValue(page.getByTestId('draft-0-form-name'), '');
          await expectHidden(page.getByTestId('draft-0-cutout'));
          assert.equal(t.stub.callsTo('analyzeGarments').length, readings, 'no photo reached the server');
          await app.shot('unreachable');
          await app.close();
        });

        await t.step('server without a model: by hand, and the cutout still works', async () => {
          const readings = t.stub.callsTo('analyzeGarments').length;
          const cutouts = t.stub.callsTo('cutout').length;
          t.stub.setAiConfigured(false);
          const app = await t.open({ seed: await seed('pro'), path: '/garment/new' });
          const { page } = app;
          await expectText(page.getByTestId('garment-new-ai-notice-title'), 'The AI server has no model');
          await pickFromLibrary(app, await camelTrousers());
          await expectVisible(page.getByTestId('draft-0-form'));
          assert.equal(t.stub.callsTo('analyzeGarments').length, readings, 'no photo was sent for reading');
          await page.getByTestId('draft-0-cutout').click();
          await expectVisible(page.getByTestId('draft-0-picture'));
          assert.equal(t.stub.callsTo('cutout').length, cutouts + 1);
          await app.shot('no-model');
          await app.close();
        });
      },
      { timeoutMs: 120_000 },
    ),

    check('a batch that does not fit the free plan says so before saving', async (t) => {
      const app = await t.open({
        seed: await seed('empty', { wardrobe: 'owned', ownedCount: 8 }),
        path: '/garment/new',
      });
      const { page } = app;
      await expectText(page.getByTestId('garment-new-room'), 'room for 2 more pieces');
      await pickFromLibrary(app, [
        await garmentPhoto({ shape: 'tee', color: PHOTO_COLORS.navy }),
        await garmentPhoto({ shape: 'trousers', color: PHOTO_COLORS.olive }),
        await garmentPhoto({ shape: 'shoes', color: PHOTO_COLORS.black }),
        await garmentPhoto({ shape: 'dress', color: PHOTO_COLORS.burgundy }),
      ]);
      await expectVisible(page.getByTestId('draft-3'));

      await t.step('the notice names how many fit and that this build does not charge', async () => {
        const notice = page.getByTestId('garment-new-limit');
        await expectText(notice, 'Only 2 of these 4 pieces fit in the free plan');
        await expectText(notice, 'This build does not charge');
        await expectText(page.getByTestId('draft-2-status'), 'No room in the free plan');
        await expectText(page.getByTestId('draft-3-status'), 'No room in the free plan');
        await expectText(page.getByTestId('garment-new-save'), 'Save 2 pieces');
        await app.shot('over-limit');
      });

      await t.step('unticking a piece lets the next one in', async () => {
        await page.getByTestId('draft-0-keep').click();
        await expectText(page.getByTestId('garment-new-limit'), 'Only 2 of these 3 pieces fit');
        await expectText(page.getByTestId('draft-2-status'), 'Needs a colour');
        await expectText(page.getByTestId('draft-3-status'), 'No room in the free plan');
        await page.getByTestId('draft-3-keep').click();
        await expectHidden(page.getByTestId('garment-new-limit'));
      });

      await t.step('only what fits is saved, and the limit is then reached', async () => {
        await page.getByTestId('draft-1-edit').click();
        await page.getByTestId('draft-1-form-color-picker-6b6b2d').click();
        await page.getByTestId('draft-1-done').click();
        await page.getByTestId('draft-2-edit').click();
        await page.getByTestId('draft-2-form-color-picker-111111').click();
        await page.getByTestId('draft-2-done').click();
        await page.getByTestId('garment-new-save').click();
        await expectPath(page, '/wardrobe?tab=pieces');
        await expectText(page.getByTestId('toast'), '2 pieces added');
        await expectText(page.getByTestId('wardrobe-limit-label'), '10 of 10 free pieces used');
        const wardrobe = await app.waitForStored('wardrobe', (stored) => stored.garments.length === 10);
        assert.equal(wardrobe.garments.length, 10);
      });
    }),

    // -------------------------------------------------------------------------------------------
    // The piece page
    // -------------------------------------------------------------------------------------------

    check('a piece shows its facts and how it is worn', async (t) => {
      const sample = await seed('sample', {
        patch: {
          'Navy blazer': {
            price: 240,
            brand: 'Atelier Nord',
            purchasedOn: '2026-03-14',
            notes: 'Dry clean only.',
          },
        },
      });
      const blazer = sample.garment('Navy blazer');
      const wears = sample.wardrobe.wearLogs.filter((log) => log.itemIds.includes(blazer.id)).length;
      const inOutfits = sample.wardrobe.outfits.filter((outfit) => outfit.itemIds.includes(blazer.id));
      assert.ok(wears > 0, 'the seed has worn the blazer');
      assert.ok(inOutfits.length > 0, 'the seed has an outfit with the blazer');

      const app = await t.open({ seed: sample, path: `/garment/${blazer.id}` });
      const { page } = app;
      await expectText(page.getByTestId('garment-header-title'), 'Navy blazer');
      await expectText(page.getByTestId('garment-facts'), 'Blazer');
      await expectText(page.getByTestId('garment-fact-color-0'), 'Navy');
      await expectText(page.getByTestId('garment-fact-material'), 'Wool');
      await expectVisible(page.getByTestId('garment-sample'));

      await t.step('wear figures and cost per wear', async () => {
        await expectText(page.getByTestId('garment-stat-wears'), String(wears));
        await expectVisible(page.getByTestId('garment-stat-last-worn'));
        const perWear = 240 / wears;
        await expectText(
          page.getByTestId('garment-stat-cost'),
          Number.isInteger(perWear) ? String(perWear) : perWear.toFixed(2),
        );
        await expectText(page.getByTestId('garment-stat-cost'), 'Paid 240');
        await app.shot('piece');
      });

      await t.step('details and the outfits it is in', async () => {
        await expectText(page.getByTestId('garment-detail-brand'), 'Atelier Nord');
        await expectText(page.getByTestId('garment-detail-purchased-on'), '14 March 2026');
        await expectText(page.getByTestId('garment-detail-notes'), 'Dry clean only.');
        await expectText(
          page.getByTestId('garment-outfits'),
          inOutfits.length === 1 ? 'In 1 saved outfit' : `In ${inOutfits.length} saved outfits`,
        );
        for (const outfit of inOutfits) await expectVisible(page.getByTestId(`garment-outfit-${outfit.id}`));
        await page.getByTestId('garment-delete').scrollIntoViewIfNeeded();
        await app.shot('piece-end');
      });

      await t.step('favourite, laundry and archive are one tap each', async () => {
        const stored = async () =>
          (await app.stored('wardrobe'))?.garments.find((garment) => garment.id === blazer.id) ?? null;
        const was = blazer.favorite;
        await page.getByTestId('garment-favorite').click();
        await eventually(
          stored,
          (garment) => garment?.favorite === !was,
          () => 'expected the favourite to flip',
        );
        await page.getByTestId('garment-laundry').click();
        await eventually(
          stored,
          (garment) => garment?.inLaundry === true,
          () => 'expected the piece in the laundry',
        );
        await expectText(page.getByTestId('garment-state'), 'In the laundry');
        await page.getByTestId('garment-archive').click();
        await eventually(
          stored,
          (garment) => garment?.archived === true,
          () => 'expected the piece archived',
        );
        await expectText(page.getByTestId('garment-state'), 'Archived');
        await page.getByTestId('garment-archive').click();
        await page.getByTestId('garment-laundry').click();
        await expectHidden(page.getByTestId('garment-state'));
      });

      await t.step('"style this piece" opens the generator with it required', async () => {
        await page.getByTestId('garment-style').click();
        await expectPath(page, `/outfit/generate?mustInclude=${blazer.id}`);
      });

      await t.step('an outfit it is in opens from here', async () => {
        await app.goto(`/garment/${blazer.id}`);
        const first = inOutfits[0];
        assert.ok(first);
        await page.getByTestId(`garment-outfit-${first.id}-open`).click();
        await expectPath(page, `/outfit/${first.id}`);
      });

      await t.step('a piece never worn says so', async () => {
        const fresh = await t.open({ seed: await seed('small'), path: '/garment/g-navy-blazer' });
        await expectText(fresh.page.getByTestId('garment-stat-wears'), 'Not worn yet');
        await expectText(fresh.page.getByTestId('garment-outfits-empty'), 'Not in a saved outfit yet');
        await expectHidden(fresh.page.getByTestId('garment-sample'));
      });
    }),

    check('a piece can be edited, given a photo and deleted', async (t) => {
      const sample = await seed('sample');
      const blazer = sample.garment('Navy blazer');
      const app = await t.open({ seed: sample, path: '/wardrobe' });
      const { page } = app;
      await tile(page, blazer.id).click();
      await expectPath(page, `/garment/${blazer.id}`);
      const stored = async () =>
        (await app.stored('wardrobe'))?.garments.find((garment) => garment.id === blazer.id) ?? null;

      await t.step('editing uses the shared form and keeps a bad value from being saved', async () => {
        await page.getByTestId('garment-edit').click();
        await expectValue(page.getByTestId('garment-edit-form-name'), 'Navy blazer');
        await page.getByTestId('garment-edit-form-name').fill('Navy wool blazer');
        await page.getByTestId('garment-edit-form-extras-toggle').click();
        await page.getByTestId('garment-edit-form-price').fill('abc');
        await page.getByTestId('garment-edit-save').click();
        await expectVisible(page.getByTestId('garment-edit-form-price-error'));
        assert.equal((await stored())?.name, 'Navy blazer');
        await page.getByTestId('garment-edit-form-price').fill('180');
        await app.shot('edit');
        await page.getByTestId('garment-edit-save').click();
        await expectText(page.getByTestId('toast'), 'Changes saved');
        await expectText(page.getByTestId('garment-header-title'), 'Navy wool blazer');
        await expectText(page.getByTestId('garment-detail-price'), '180');
        await eventually(
          stored,
          (garment) => garment?.name === 'Navy wool blazer' && garment.price === 180,
          () => 'expected the edit to be stored',
        );
      });

      await t.step('cancelling an edit with changes asks first', async () => {
        await page.getByTestId('garment-manage-edit').click();
        await page.getByTestId('garment-edit-form-name').fill('Something else');
        await page.getByTestId('garment-edit-header-back').click();
        await expectText(page.getByTestId('confirm-dialog'), 'Discard your changes?');
        await page.getByTestId('confirm-dialog-confirm').click();
        await expectText(page.getByTestId('garment-header-title'), 'Navy wool blazer');
      });

      await t.step('a photo can be added, replaced and removed', async () => {
        await expectHidden(page.getByTestId('garment-photo-remove'));
        await page.getByTestId('garment-photo-replace').click();
        await chooseFiles(
          page,
          () => page.getByTestId('garment-photo-sheet-library').click(),
          await garmentPhoto({ shape: 'tee', color: PHOTO_COLORS.navy }),
        );
        await expectText(page.getByTestId('toast'), 'Photo added');
        const first = (
          await eventually(
            stored,
            (garment) => typeof garment?.imageRef === 'string',
            () => 'expected a stored photo',
          )
        )?.imageRef;
        // A sample piece with a photo of the user's is still a sample piece.
        assert.equal((await stored())?.source, 'demo');

        await page.getByTestId('garment-photo-replace').click();
        await chooseFiles(
          page,
          () => page.getByTestId('garment-photo-sheet-library').click(),
          await garmentPhoto({ shape: 'tee', color: PHOTO_COLORS.blue }),
        );
        await expectText(page.getByTestId('toast'), 'Photo replaced');
        await eventually(
          stored,
          (garment) => typeof garment?.imageRef === 'string' && garment.imageRef !== first,
          () => 'expected a new stored photo',
        );
        await app.shot('with-photo');

        await page.getByTestId('garment-photo-remove').click();
        await page.getByTestId('confirm-dialog-confirm').click();
        await expectText(page.getByTestId('toast'), 'Photo removed');
        await eventually(
          stored,
          (garment) => garment !== null && garment.imageRef === null,
          () => 'expected the photo to be gone',
        );
        // No request left the device for any of this.
        assert.equal(t.stub.callsTo('analyzeGarments').length + t.stub.callsTo('cutout').length, 0);
      });

      await t.step('deleting asks, then leads back to the wardrobe without the piece', async () => {
        await page.getByTestId('garment-delete').click();
        await expectText(page.getByTestId('confirm-dialog'), 'Delete Navy wool blazer?');
        await page.getByTestId('confirm-dialog-cancel').click();
        assert.ok(await stored(), 'cancelling keeps the piece');
        await page.getByTestId('garment-delete').click();
        await page.getByTestId('confirm-dialog-confirm').click();
        await expectPath(page, '/wardrobe');
        await expectText(page.getByTestId('toast'), 'Navy wool blazer deleted');
        await expectHidden(page.getByTestId('garment-not-found'));
        await expectText(page.getByTestId('wardrobe-count'), '31 pieces');
        const wardrobe = await app.waitForStored('wardrobe', (state) => state.garments.length === 31);
        assert.ok(wardrobe.outfits.every((outfit) => !outfit.itemIds.includes(blazer.id)));
      });

      await t.step('an unknown piece has its own state and a way out', async () => {
        await app.goto(`/garment/${blazer.id}`);
        await expectVisible(page.getByTestId('garment-not-found'));
        await app.shot('not-found');
        await page.getByTestId('garment-not-found-wardrobe').click();
        await expectPath(page, '/wardrobe?tab=pieces');
        await expectVisible(page.getByTestId('wardrobe-grid'));
      });
    }),

    check(
      'the screens hold in every look',
      async (t) => {
        const sample = await seed('sample', {
          photos: 6,
          patch: { 'Navy blazer': { price: 240, brand: 'Atelier Nord' } },
        });
        const blazer = sample.garment('Navy blazer');
        for (const viewport of ['phone', 'wide'] as const) {
          for (const scheme of ['light', 'dark'] as const) {
            await t.step(`${viewport}, ${scheme}`, async () => {
              const app = await t.open({ seed: sample, path: '/wardrobe', viewport, scheme });
              const { page } = app;
              await expectVisible(page.getByTestId('wardrobe-grid'));
              await app.shot('pieces');

              // Nothing runs wider than the window.
              const overflow = await page.evaluate(
                () => document.documentElement.scrollWidth - window.innerWidth,
              );
              assert.ok(overflow <= 0, `the wardrobe is ${overflow}px wider than the window`);

              await page.getByTestId('wardrobe-tab-outfits').click();
              await expectVisible(page.getByTestId('wardrobe-outfits'));
              await app.shot('outfits');

              await app.goto(`/garment/${blazer.id}`);
              await expectVisible(page.getByTestId('garment-hero'));
              await app.shot('piece');

              await app.goto('/garment/new');
              await expectVisible(page.getByTestId('garment-new-source-camera'));
              await app.shot('add');
              expectNoWarnings(app);
              await app.close();
            });
          }
        }
      },
      { timeoutMs: 120_000 },
    ),
  ],
});
