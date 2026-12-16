/**
 * The generator, the builder and a saved outfit's page, against a build with an AI server.
 *
 * What a regression here would break: getting outfits for a day and an occasion (and really
 * different ones on request), every action on an idea (save, wear, plan, swap, edit), the AI
 * stylist's outfits in each of their states, building an outfit by slot without ever saving a
 * copy, and everything a saved outfit's page offers.
 *
 * The clock is frozen on a Tuesday so that "today", the weekday's usual occasion and the forecast
 * are the same on every run.
 */
import {
  STUB_OUTFIT_NAMES,
  assert,
  check,
  defineFlow,
  dismissWithEscape,
  eventually,
  expectCount,
  expectDisabled,
  expectEnabled,
  expectHidden,
  expectPath,
  expectScheme,
  expectText,
  expectValue,
  expectVisible,
  LOOKS,
  seed,
  shiftDay,
} from '../lib';
import type {
  AppHandle,
  CheckContext,
  Locator,
  OpenAppOptions,
  Page,
  SeedOptions,
  SeedPresetName,
} from '../lib';

const TODAY = '2026-12-15';
const NOW = `${TODAY}T09:30:00`;
const day = (offset: number): string => shiftDay(TODAY, offset);

/** Opens the app on the frozen Tuesday with a seed made for that day. */
async function openAt(
  t: CheckContext,
  preset: SeedPresetName,
  path: string,
  overrides: SeedOptions = {},
  options: OpenAppOptions = {},
): Promise<AppHandle> {
  return t.open({ now: NOW, seed: await seed(preset, { today: TODAY, ...overrides }), path, ...options });
}

/** The page of a saved outfit, as opposed to the builder or the generator under the same folder. */
const SAVED_OUTFIT_PATH = /^\/outfit\/(?!builder|generate)[^/?]+$/;

const card = (page: Page, position: number): Locator => page.getByTestId(`generate-outfit-${position}`);
const cards = (page: Page): Locator =>
  page.locator('[data-testid^="generate-outfit-"][data-testid$="-open"]');

/** What each idea on screen is made of: the spoken label of a card names its pieces. */
async function ideaLabels(page: Page): Promise<string[]> {
  return cards(page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label') ?? ''));
}

interface StoredWardrobe {
  garments: { id: string; name: string }[];
  outfits: {
    id: string;
    name: string;
    itemIds: string[];
    occasion: string | null;
    source: string;
    favorite: boolean;
  }[];
  wearLogs: {
    id: string;
    date: string;
    itemIds: string[];
    outfitId: string | null;
    occasion: string | null;
  }[];
  plans: { date: string; outfitId: string; occasion: string | null; note: string | null }[];
}

const wardrobeOf = async (app: AppHandle): Promise<StoredWardrobe> => {
  const stored = await app.stored('wardrobe');
  assert.ok(stored, 'the wardrobe store has been saved');
  return stored as unknown as StoredWardrobe;
};

const waitForWardrobe = async (
  app: AppHandle,
  accept: (wardrobe: StoredWardrobe) => boolean,
): Promise<StoredWardrobe> =>
  (await app.waitForStored(
    'wardrobe',
    (state) => state !== null && accept(state as unknown as StoredWardrobe),
  )) as unknown as StoredWardrobe;

/** Picks pieces in the builder's picker. A row that takes several needs the confirm button. */
async function pickInBuilder(page: Page, row: string, ids: string[], confirm: boolean): Promise<void> {
  await page.getByTestId(`builder-row-${row}-open`).click();
  await expectVisible(page.getByTestId('builder-picker'));
  for (const id of ids) await page.getByTestId(`builder-picker-item-${id}`).click();
  if (confirm) await page.getByTestId('builder-picker-confirm').click();
  await expectHidden(page.getByTestId('builder-picker'));
}

/** The page is no wider than the window: nothing runs off the side. */
async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `the page is ${overflow}px wider than the window`);
}

export default defineFlow({
  name: 'outfits',
  description: 'The generator, the builder and the outfit page, with an AI server',
  checks: [
    // -------------------------------------------------------------------------------------------
    // The generator
    // -------------------------------------------------------------------------------------------

    check(
      'ideas come with a score and a reason, a breakdown on demand, and really different ones',
      async (t) => {
        const app = await openAt(t, 'sample', '/outfit/generate?occasion=work');
        const { page } = app;
        await expectCount(cards(page), 3);
        await expectText(page.getByTestId('generate-results'), '3 outfits for work');
        await expectText(page.getByTestId('generate-results'), 'Today');
        await expectText(card(page, 0), /picked on this device/i);
        await expectVisible(page.getByTestId('generate-weather'));
        await app.shot('ideas');
        const first = await ideaLabels(page);
        for (const label of first) assert.match(label, /score \d+/, 'every idea is scored');
        assert.equal(
          t.stub.callsTo('generateOutfits').length,
          0,
          'the device picks without asking the server',
        );

        await t.step('the breakdown opens on demand', async () => {
          await page.getByTestId('generate-outfit-0-details').click();
          await expectVisible(page.getByTestId('generate-detail-sheet'));
          await expectVisible(page.getByTestId('generate-detail-score-ring'));
          await expectText(page.getByTestId('generate-detail-score-verdict'), /Great|Good|Fair|Needs work/);
          await expectVisible(page.getByTestId('generate-detail-score-notes'));
          await expectVisible(page.getByTestId('generate-detail-rationale'));
          await app.shot('idea-detail');
          await dismissWithEscape(page, page.getByTestId('generate-detail-sheet'));
        });

        await t.step('"show different ones" shows outfits that were not there before', async () => {
          await page.getByTestId('generate-show-different').click();
          const second = await eventually(
            () => ideaLabels(page),
            (labels) => labels.length === 3 && labels.every((label) => !first.includes(label)),
            (labels) => `expected three new outfits, and found ${JSON.stringify(labels)}`,
          );
          await page.getByTestId('generate-show-different').click();
          await eventually(
            () => ideaLabels(page),
            (labels) =>
              labels.length > 0 && labels.every((label) => !first.includes(label) && !second.includes(label)),
            (labels) => `expected a third set of outfits, and found ${JSON.stringify(labels)}`,
          );
        });

        await t.step('the occasion and the day change what is offered', async () => {
          await page.getByTestId('generate-occasion-lounge').click();
          await expectText(page.getByTestId('generate-results'), 'for lounge');
          await expectText(page.getByTestId('generate-occasion-hint'), 'Home, comfort first');
          await page.getByTestId(`generate-day-${day(3)}`).click();
          await expectText(page.getByTestId('generate-results'), 'Fri 18 Dec');
          await expectText(page.getByTestId('generate-outfit-0-actions-plan-day'), 'Plan for Fri 18 Dec');
        });
      },
    ),

    check('an idea can be saved, worn today and planned on a day', async (t) => {
      const app = await openAt(t, 'sample', '/outfit/generate?occasion=smart_casual');
      const { page } = app;
      await expectCount(cards(page), 3);

      const saved = await t.step('save keeps it as an outfit picked on the device', async () => {
        await page.getByTestId('generate-outfit-0-actions-save').click();
        await expectText(page.getByTestId('toast'), 'Outfit saved');
        const wardrobe = await waitForWardrobe(app, (state) => state.outfits.length === 5);
        const outfit = wardrobe.outfits[4];
        assert.ok(outfit, 'a fifth outfit is stored');
        assert.equal(outfit.source, 'engine');
        assert.equal(outfit.occasion, 'smart_casual');
        assert.ok(outfit.itemIds.length >= 2);
        return outfit;
      });

      await t.step('wear today logs it, and the button says so', async () => {
        await page.getByTestId('generate-outfit-0-actions-wear').click();
        await expectText(page.getByTestId('generate-outfit-0-actions-wear'), 'Worn today');
        const wardrobe = await waitForWardrobe(app, (state) =>
          state.wearLogs.some((log) => log.date === TODAY),
        );
        const log = wardrobe.wearLogs.find((entry) => entry.date === TODAY);
        assert.equal(log?.outfitId, saved.id, 'the log points at the saved outfit');
        assert.equal(log?.occasion, 'smart_casual');
      });

      await t.step('plan saves the outfit and puts it on the chosen day', async () => {
        await page.getByTestId('generate-outfit-1-actions-plan').click();
        const sheet = page.getByTestId('generate-outfit-1-actions-plan-sheet');
        await expectVisible(sheet);
        await page.getByTestId(`generate-outfit-1-actions-plan-sheet-days-${day(5)}`).click();
        await page.getByTestId('generate-outfit-1-actions-plan-sheet-confirm').click();
        await expectHidden(sheet);
        await expectText(page.getByTestId('toast'), 'Planned for Sun 20 Dec');
        const wardrobe = await waitForWardrobe(app, (state) =>
          state.plans.some((plan) => plan.date === day(5)),
        );
        assert.equal(wardrobe.outfits.length, 6, 'planning saved the outfit');
        const plan = wardrobe.plans.find((entry) => entry.date === day(5));
        assert.equal(plan?.outfitId, wardrobe.outfits[5]?.id);
      });

      await t.step('it can be logged for an earlier day from its details', async () => {
        await page.getByTestId('generate-outfit-2-details').click();
        await page.getByTestId('generate-detail-wear-earlier').click();
        await expectVisible(page.getByTestId('generate-wear-day'));
        await page.getByTestId('generate-wear-day-day-2').click();
        await expectText(page.getByTestId('generate-wear-day-confirm'), 'Log for Sun 13 Dec');
        await page.getByTestId('generate-wear-day-confirm').click();
        await expectHidden(page.getByTestId('generate-wear-day'));
        const before = (await seed('sample', { today: TODAY })).wardrobe.wearLogs.filter(
          (log) => log.date === day(-2),
        ).length;
        await waitForWardrobe(
          app,
          (state) => state.wearLogs.filter((log) => log.date === day(-2)).length === before + 1,
        );
      });
    }),

    check('one piece of an idea can be swapped for a better fit, and the swap undone', async (t) => {
      const app = await openAt(t, 'sample', '/outfit/generate?occasion=work');
      const { page } = app;
      await expectCount(cards(page), 3);
      const [before] = await ideaLabels(page);

      await page.getByTestId('generate-outfit-0-swap').click();
      await expectVisible(page.getByTestId('generate-swap-pieces'));
      await app.shot('swap-pieces');
      await page.locator('[data-testid^="generate-swap-piece-"]').first().click();
      await expectVisible(page.getByTestId('generate-swap-options'));
      await expectVisible(page.getByTestId('generate-swap-current'));
      await app.shot('swap-options');
      const replacement = (await page.getByTestId('generate-swap-option-0').getAttribute('aria-label')) ?? '';
      const name = replacement.split(',')[0] ?? '';
      assert.ok(name.length > 0, 'the alternative has a name');
      await page.getByTestId('generate-swap-option-0').click();
      await expectHidden(page.getByTestId('generate-swap'));

      await expectText(page.getByTestId('toast'), `${name} swapped in`);
      await expectText(card(page, 0), /adjusted by you/i);
      const [after] = await ideaLabels(page);
      assert.notEqual(after, before, 'the card changed');
      assert.ok(after?.includes(name), `the card now holds ${name}`);

      await t.step('an adjusted idea is saved as the user’s own', async () => {
        await page.getByTestId('generate-outfit-0-actions-save').click();
        const wardrobe = await waitForWardrobe(app, (state) => state.outfits.length === 5);
        assert.equal(wardrobe.outfits[4]?.source, 'manual');
      });

      await t.step('swapping a piece from the details goes straight to its alternatives', async () => {
        await page.getByTestId('generate-outfit-1-details').click();
        await page.locator('[data-testid^="generate-detail-swap-"]').first().click();
        await expectVisible(page.getByTestId('generate-swap-options'));
        await page.getByTestId('generate-swap-option-0').click();
        await expectText(card(page, 1), /adjusted by you/i);
        await page.getByTestId('toast-action').click();
        await expectText(card(page, 1), /picked on this device/i);
      });
    }),

    check('"style this piece" opens with the piece, the occasion and the day from the link', async (t) => {
      const app = await openAt(
        t,
        'sample',
        `/outfit/generate?occasion=date&mustInclude=g-camel-wool-coat&date=${day(2)}`,
      );
      const { page } = app;
      await expectText(page.getByTestId('generate-header-title'), 'Style this piece');
      await expectVisible(page.getByTestId('generate-required-g-camel-wool-coat'));
      assert.equal(await page.getByTestId('generate-occasion-date').getAttribute('aria-checked'), 'true');
      assert.equal(await page.getByTestId(`generate-day-${day(2)}`).getAttribute('aria-checked'), 'true');
      await expectText(page.getByTestId('generate-results'), 'for date');
      await expectCount(cards(page), 3);
      for (const label of await ideaLabels(page))
        assert.ok(label.includes('Camel wool coat'), `every idea holds the coat: ${label}`);
      await app.shot('style-this-piece');

      await t.step('for a day ahead the lead action plans it for that day, with the occasion', async () => {
        await expectText(page.getByTestId('generate-outfit-0-actions-plan-day'), 'Plan for Thu 17 Dec');
        await page.getByTestId('generate-outfit-0-actions-plan-day').click();
        await expectText(page.getByTestId('toast'), 'replacing the earlier plan');
        const wardrobe = await waitForWardrobe(app, (state) => state.outfits.length === 5);
        const plan = wardrobe.plans.find((entry) => entry.date === day(2));
        assert.equal(plan?.outfitId, wardrobe.outfits[4]?.id);
        assert.equal(plan?.occasion, 'date');
      });

      await t.step('more pieces can be required, and taken out again', async () => {
        await page.getByTestId('generate-required-choose').click();
        await expectVisible(page.getByTestId('generate-picker'));
        await page.getByTestId('generate-picker-item-g-dark-indigo-jeans').click();
        await page.getByTestId('generate-picker-confirm').click();
        await expectVisible(page.getByTestId('generate-required-g-dark-indigo-jeans'));
        await eventually(
          () => ideaLabels(page),
          (labels) =>
            labels.length > 0 &&
            labels.every((label) => label.includes('Dark indigo jeans') && label.includes('Camel wool coat')),
          (labels) => `expected every idea to hold both pieces, and found ${JSON.stringify(labels)}`,
        );
        await page.getByTestId('generate-required-remove-g-camel-wool-coat').click();
        await expectHidden(page.getByTestId('generate-required-g-camel-wool-coat'));
      });
    }),

    check('a wardrobe that cannot make an outfit says what is missing', async (t) => {
      await t.step('one piece: the engine names what to add', async () => {
        const app = await openAt(t, 'single', '/outfit/generate');
        const { page } = app;
        await expectVisible(page.getByTestId('generate-empty'));
        await expectText(page.getByTestId('generate-empty'), 'Not enough for an outfit yet');
        await expectText(page.getByTestId('generate-empty'), /Add at least one (top|bottom)/);
        await expectHidden(page.getByTestId('generate-show-different'));
        await app.shot('missing');
        await page.getByTestId('generate-add-piece').click();
        await expectPath(page, '/garment/new');
      });

      await t.step('every top in the laundry: the wardrobe is the first stop', async () => {
        const app = await openAt(t, 'small', '/outfit/generate', {
          patch: { 'White crew tee': { inLaundry: true } },
        });
        const { page } = app;
        await expectText(page.getByTestId('generate-empty'), 'Every top is in the laundry');
        await page.getByTestId('generate-open-wardrobe').click();
        await expectPath(page, '/wardrobe');
      });

      await t.step('an empty wardrobe offers the sample pieces', async () => {
        const app = await openAt(t, 'empty', '/outfit/generate');
        const { page } = app;
        await expectText(page.getByTestId('generate-empty'), 'Your wardrobe is empty');
        await page.getByTestId('generate-load-samples').click();
        await expectCount(cards(page), 3);
      });

      await t.step('every bottom in the laundry reads the same way', async () => {
        const app = await openAt(t, 'single', '/outfit/generate', {
          wardrobe: ['White crew tee', 'Navy cap', 'Dark indigo jeans'],
          patch: { 'Dark indigo jeans': { inLaundry: true } },
        });
        const { page } = app;
        await expectText(page.getByTestId('generate-empty'), /Every bottom is in the laundry/);
      });
    }),

    check('a single-piece outfit can be worn but neither saved nor planned', async (t) => {
      const app = await openAt(t, 'single', '/outfit/generate?occasion=everyday', {
        wardrobe: [
          {
            like: 'White crew tee',
            attributes: {
              name: 'Black day dress',
              category: 'onepiece',
              subcategory: 'dress',
              colors: [{ hex: '#111111', name: 'Black' }],
            },
          },
        ],
      });
      const { page } = app;
      await expectCount(cards(page), 1);
      await expectDisabled(page.getByTestId('generate-outfit-0-actions-save'));
      await expectDisabled(page.getByTestId('generate-outfit-0-actions-plan'));
      await expectText(
        page.getByTestId('generate-outfit-0-actions-single'),
        'Saving and planning need at least two',
      );
      await page.getByTestId('generate-outfit-0-actions-wear').click();
      const wardrobe = await waitForWardrobe(app, (state) => state.wearLogs.length === 1);
      assert.equal(wardrobe.outfits.length, 0, 'nothing was saved');
      await expectText(page.getByTestId('generate-ai-blocked'), 'at least two pieces');
    }),

    // -------------------------------------------------------------------------------------------
    // The AI stylist's outfits
    // -------------------------------------------------------------------------------------------

    check('the AI stylist is asked only on request, and its outfits are shown as its own', async (t) => {
      const hold = t.stub.stallNext('generateOutfits');
      const app = await openAt(t, 'pro', '/outfit/generate?occasion=work');
      const { page } = app;
      await expectCount(cards(page), 3);
      const device = await ideaLabels(page);
      await expectText(page.getByTestId('generate-ai-caption'), 'Sends the details of your pieces');
      await page.getByTestId('generate-show-different').click();
      assert.equal(t.stub.callsTo('generateOutfits').length, 0, 'nothing is sent until the user asks');

      await t.step('while it is asked, the device’s outfits stay and the wait can be seen', async () => {
        const shownWhileAsking = await ideaLabels(page);
        await page.getByTestId('generate-ai-ask').click();
        await hold.reached;
        await expectVisible(page.getByTestId('generate-ai-running'));
        assert.deepEqual(await ideaLabels(page), shownWhileAsking);
        await app.shot('ai-asking');
        hold.release();
      });

      await t.step('the answer replaces them, marked and scored like the device’s own', async () => {
        await expectVisible(page.getByTestId('generate-ai-done'));
        await expectText(page.getByTestId('generate-results'), 'from the AI stylist');
        await expectText(card(page, 0), /from the ai stylist/i);
        const labels = await ideaLabels(page);
        assert.ok(labels.length > 0);
        for (const label of labels) {
          assert.ok(
            STUB_OUTFIT_NAMES.some((name) => label.startsWith(name)),
            `named by the server: ${label}`,
          );
          assert.match(label, /score \d+/, 'scored by the engine');
        }
        await expectText(page.getByTestId('generate-ai-done-note'), 'Scores are worked out on this device');
        await app.shot('ai-answered');
      });

      await t.step('only what the consent text promises was sent', async () => {
        const [call] = t.stub.callsTo('generateOutfits');
        assert.ok(call, 'one request was made');
        const body = call.body as {
          garments: Record<string, unknown>[];
          context: { occasion: string; date: string; weather: { locationName: unknown } | null };
          avoidItemSets: string[][];
        };
        assert.equal(body.context.occasion, 'work');
        assert.equal(body.context.date, TODAY);
        assert.equal(body.context.weather?.locationName, null, 'the place name stays on the device');
        for (const garment of body.garments) {
          for (const key of ['imageRef', 'price', 'brand', 'notes'])
            assert.ok(!(key in garment), `${key} is not sent`);
        }
        assert.ok(body.avoidItemSets.length >= 3, 'the outfits already shown are passed along to avoid');
      });

      await t.step('a saved one keeps its source, and the device’s picks are one tap back', async () => {
        // The stub's first outfit is the tee, the jeans and the sneakers: already saved as "Weekend denim".
        await page.getByTestId('generate-outfit-0-actions-save').click();
        await expectText(page.getByTestId('toast'), 'Already in your outfits');
        await page.getByTestId('generate-outfit-1-actions-save').click();
        const wardrobe = await waitForWardrobe(app, (state) => state.outfits.length === 5);
        assert.equal(wardrobe.outfits[4]?.source, 'ai');
        assert.ok(
          STUB_OUTFIT_NAMES.some((name) => name === wardrobe.outfits[4]?.name),
          'saved under the stylist’s name',
        );
        await page.getByTestId('generate-ai-dismiss').click();
        await expectText(card(page, 0), /picked on this device/i);
        await expectVisible(page.getByTestId('generate-ai-ask'));
        assert.equal(device.length, 3);
      });
    }),

    check('a failed answer keeps the device’s outfits and can be tried again', async (t) => {
      t.stub.failNext('generateOutfits', 'ai_unavailable');
      const app = await openAt(t, 'pro', '/outfit/generate?occasion=work');
      app.diagnostics.ignore(/Failed to load resource/);
      const { page } = app;
      await expectCount(cards(page), 3);
      const device = await ideaLabels(page);

      await page.getByTestId('generate-ai-ask').click();
      await expectVisible(page.getByTestId('generate-ai-error'));
      await expectText(page.getByTestId('generate-ai-error'), 'The AI stylist could not answer');
      await expectText(page.getByTestId('generate-ai-error'), 'still here');
      assert.deepEqual(await ideaLabels(page), device, 'nothing on screen was replaced');
      await app.shot('ai-failed');

      await page.getByTestId('generate-ai-retry').click();
      await expectVisible(page.getByTestId('generate-ai-done'));
      await expectText(card(page, 0), /from the ai stylist/i);
      assert.equal(t.stub.callsTo('generateOutfits').length, 2);
    }),

    check('an answer that does not match the wardrobe is not shown', async (t) => {
      t.allowServerErrors();
      t.stub.replyNext('generateOutfits', {
        outfits: [{ name: 'Ghost outfit', itemIds: ['not-a-piece', 'nor-this'], rationale: 'Made up.' }],
      });
      const app = await openAt(t, 'pro', '/outfit/generate?occasion=work');
      app.diagnostics.ignore(/Failed to load resource/);
      const { page } = app;
      await expectCount(cards(page), 3);
      const device = await ideaLabels(page);
      await page.getByTestId('generate-ai-ask').click();
      await expectVisible(page.getByTestId('generate-ai-error'));
      await expectHidden(page.getByText('Ghost outfit'));
      assert.deepEqual(await ideaLabels(page), device);
    }),

    check('when the AI stylist is not available, the screen says why and offers the fix', async (t) => {
      await t.step('not Pro: the outfits are free, the button leads to Pro', async () => {
        const app = await openAt(t, 'sample', '/outfit/generate');
        const { page } = app;
        await expectCount(cards(page), 3);
        await expectText(page.getByTestId('generate-ai-caption'), 'Part of Pro');
        await expectText(page.getByTestId('generate-ai-ask'), 'See Pro');
        await page.getByTestId('generate-ai-ask').click();
        await expectPath(page, '/paywall');
        assert.equal(t.stub.callsTo('generateOutfits').length, 0);
      });

      await t.step('no consent yet: asked first, and nothing is sent on "not now"', async () => {
        const app = await openAt(t, 'sample', '/outfit/generate', { pro: true });
        const { page } = app;
        await expectText(page.getByTestId('generate-ai-caption'), 'You are asked before anything is sent');
        await page.getByTestId('generate-ai-ask').click();
        await expectVisible(page.getByTestId('ai-consent-sheet'));
        await page.getByTestId('ai-consent-decline').click();
        await expectHidden(page.getByTestId('ai-consent-sheet'));
        assert.equal(t.stub.callsTo('generateOutfits').length, 0);
        await page.getByTestId('generate-ai-ask').click();
        await page.getByTestId('ai-consent-allow').click();
        await expectVisible(page.getByTestId('generate-ai-done'));
        assert.equal(t.stub.callsTo('generateOutfits').length, 1);
      });

      await t.step('a server without a model', async () => {
        t.stub.setAiConfigured(false);
        const app = await openAt(t, 'pro', '/outfit/generate');
        const { page } = app;
        await expectCount(cards(page), 3);
        await expectText(page.getByTestId('generate-ai-notice-title'), 'The AI server has no model');
        await expectHidden(page.getByTestId('generate-ai-ask'));
        t.stub.setAiConfigured(true);
        await page.getByTestId('generate-ai-notice-fix').click();
        await expectVisible(page.getByTestId('generate-ai-ask'));
      });

      await t.step('a server that does not answer', async () => {
        const app = await openAt(t, 'pro', '/outfit/generate', {}, { server: 'unreachable' });
        app.diagnostics.ignore(/Failed to load resource/);
        const { page } = app;
        await expectCount(cards(page), 3);
        await expectText(page.getByTestId('generate-ai-notice-title'), 'The AI server is not answering');
        await app.shot('ai-unreachable');
        app.setServerReachable(true);
        await page.getByTestId('generate-ai-notice-fix').click();
        await expectVisible(page.getByTestId('generate-ai-ask'));
      });
    }),

    // -------------------------------------------------------------------------------------------
    // The builder
    // -------------------------------------------------------------------------------------------

    check('an outfit is built slot by slot, with a live score and a suggested name', async (t) => {
      const app = await openAt(t, 'sample', '/outfit/builder');
      const { page } = app;
      const save = page.getByTestId('builder-save');
      await expectText(page.getByTestId('builder-header-title'), 'New outfit');
      await expectDisabled(save);
      await expectText(page.getByTestId('builder-blocker'), 'Add at least two pieces');
      await expectVisible(page.getByTestId('builder-score-empty'));
      await app.shot('builder-empty');

      await t.step('the picker of a row offers only pieces for it', async () => {
        await page.getByTestId('builder-row-shoes-open').click();
        await expectVisible(page.getByTestId('builder-picker'));
        await expectText(page.getByTestId('builder-picker-title'), 'Choose shoes');
        await expectVisible(page.getByTestId('builder-picker-item-g-white-leather-sneakers'));
        await expectHidden(page.getByTestId('builder-picker-item-g-white-crew-tee'));
        await page.getByTestId('builder-picker-item-g-black-oxfords').click();
        await expectHidden(page.getByTestId('builder-picker'));
        await expectText(page.getByTestId('builder-row-shoes-caption'), 'Black oxfords');
      });

      await t.step('one piece is scored but cannot be saved, and the reason is shown', async () => {
        await expectText(page.getByTestId('builder-blocker'), 'Add one more piece');
        await expectDisabled(save);
        await expectVisible(page.getByTestId('builder-live-ring'));
        await expectText(page.getByTestId('builder-count'), '1 piece');
        await expectValue(page.getByTestId('builder-name'), 'Black oxfords');
      });

      await t.step('the score and the name follow every change', async () => {
        await pickInBuilder(page, 'top', ['g-white-dress-shirt'], true);
        await pickInBuilder(page, 'bottom', ['g-navy-tailored-trousers'], false);
        await expectEnabled(save);
        await expectHidden(page.getByTestId('builder-blocker'));
        await expectText(page.getByTestId('builder-count'), '3 pieces');
        await expectValue(page.getByTestId('builder-name'), 'White dress shirt and navy tailored trousers');
        const formal = await page.getByTestId('builder-breakdown-ring').getAttribute('aria-label');
        await page.getByTestId('builder-occasion-lounge').click();
        await eventually(
          () => page.getByTestId('builder-breakdown-ring').getAttribute('aria-label'),
          (label) => label !== null && label !== formal,
          (label) => `expected the score to change with the occasion, and it stayed "${label}"`,
        );
        await expectVisible(page.getByTestId('builder-breakdown-notes'));
        await page.getByTestId('builder-occasion-formal').click();
        await pickInBuilder(page, 'layer', ['g-navy-blazer', 'g-camel-wool-coat'], true);
        await expectText(page.getByTestId('builder-row-layer-caption'), 'Camel wool coat and Navy blazer');
        await expectValue(page.getByTestId('builder-name'), 'Camel wool coat and navy tailored trousers');
        await app.shot('builder-filled');
      });

      await t.step('a row can be emptied, and a typed name stays', async () => {
        await page.getByTestId('builder-row-layer-clear').click();
        await expectText(page.getByTestId('builder-row-layer-caption'), 'A knit, a blazer, a coat');
        await page.getByTestId('builder-name').fill('Board meeting');
        await pickInBuilder(page, 'accessory', ['g-steel-watch'], true);
        await expectValue(page.getByTestId('builder-name'), 'Board meeting');
        await page.getByTestId('builder-name-reset').click();
        await expectValue(page.getByTestId('builder-name'), 'White dress shirt and navy tailored trousers');
        await page.getByTestId('builder-name').fill('Board meeting');
      });

      await t.step('saving opens the new outfit', async () => {
        await save.click();
        await expectPath(page, SAVED_OUTFIT_PATH);
        await expectText(page.getByTestId('outfit-header-title'), 'Board meeting');
        await expectText(page.getByTestId('outfit-source'), 'Built by you');
        const wardrobe = await waitForWardrobe(app, (state) => state.outfits.length === 5);
        const outfit = wardrobe.outfits[4];
        assert.equal(outfit?.name, 'Board meeting');
        assert.equal(outfit?.occasion, 'formal');
        assert.equal(outfit?.source, 'manual');
        assert.deepEqual([...(outfit?.itemIds ?? [])].sort(), [
          'g-black-oxfords',
          'g-navy-tailored-trousers',
          'g-steel-watch',
          'g-white-dress-shirt',
        ]);
      });
    }),

    check('pieces that are already saved as an outfit are not saved again', async (t) => {
      await t.step('a new outfit with the same pieces opens the saved one', async () => {
        const app = await openAt(t, 'sample', '/outfit/builder');
        const { page } = app;
        await pickInBuilder(page, 'top', ['g-white-crew-tee'], true);
        await pickInBuilder(page, 'bottom', ['g-dark-indigo-jeans'], false);
        await expectHidden(page.getByTestId('builder-duplicate-note'));
        await pickInBuilder(page, 'shoes', ['g-white-leather-sneakers'], false);
        await expectText(page.getByTestId('builder-duplicate-note'), 'already saved as “Weekend denim”');
        await expectText(page.getByTestId('builder-save'), 'Open the saved outfit');
        await app.shot('builder-duplicate');
        await page.getByTestId('builder-save').click();
        await expectPath(page, '/outfit/o-weekend-denim');
        assert.equal((await wardrobeOf(app)).outfits.length, 4, 'no copy was made');
      });

      await t.step('editing one outfit into another does not crash or overwrite', async () => {
        const app = await openAt(t, 'sample', '/outfit/builder?id=o-cold-morning');
        const { page } = app;
        await expectText(page.getByTestId('builder-header-title'), 'Edit outfit');
        await expectValue(page.getByTestId('builder-name'), 'Cold morning');
        // Cold morning minus its layers, with the tee and the sneakers, is Weekend denim.
        await page.getByTestId('builder-row-layer-clear').click();
        await pickInBuilder(page, 'top', ['g-white-crew-tee'], true);
        await pickInBuilder(page, 'shoes', ['g-white-leather-sneakers'], false);
        await expectText(page.getByTestId('builder-duplicate-note'), 'Weekend denim');
        await page.getByTestId('builder-save').click();
        await expectPath(page, '/outfit/o-weekend-denim');
        const wardrobe = await wardrobeOf(app);
        assert.equal(wardrobe.outfits.length, 4);
        const cold = wardrobe.outfits.find((outfit) => outfit.id === 'o-cold-morning');
        assert.equal(cold?.itemIds.length, 4, 'the outfit being edited was left as it was');
      });
    }),

    check('leaving the builder with unsaved changes asks first', async (t) => {
      const app = await openAt(t, 'sample', '/outfit/builder?id=o-office-blue');
      const { page } = app;
      const dialog = page.getByTestId('confirm-dialog');

      await t.step('nothing changed: back just leaves', async () => {
        await page.getByTestId('builder-header-back').click();
        await expectPath(page, '/wardrobe');
        await expectHidden(dialog);
      });

      await app.goto('/outfit/builder?id=o-office-blue');
      await page.getByTestId('builder-name').fill('Office blue, sharper');
      await pickInBuilder(page, 'accessory', ['g-steel-watch'], true);

      await t.step('"keep editing" stays, with everything as it was', async () => {
        await page.getByTestId('builder-header-back').click();
        await expectVisible(dialog);
        await expectText(dialog, 'Discard your changes?');
        await app.shot('builder-discard');
        await page.getByTestId('confirm-dialog-cancel').click();
        await expectHidden(dialog);
        await expectPath(page, '/outfit/builder');
        await expectValue(page.getByTestId('builder-name'), 'Office blue, sharper');
        await expectText(page.getByTestId('builder-row-accessory-caption'), 'Steel watch');
      });

      await t.step('"discard" leaves, and the outfit is untouched', async () => {
        await page.getByTestId('builder-header-back').click();
        await page.getByTestId('confirm-dialog-confirm').click();
        await expectPath(page, '/wardrobe');
        const stored = await app.stored('wardrobe');
        const seeded = await seed('sample', { today: TODAY });
        assert.deepEqual(
          (stored as unknown as StoredWardrobe | null)?.outfits ?? seeded.wardrobe.outfits,
          seeded.wardrobe.outfits,
          'nothing was written',
        );
      });

      await t.step("the browser's own back asks the same question", async () => {
        await page.getByTestId('wardrobe-outfit-build').click();
        await expectPath(page, '/outfit/builder');
        await pickInBuilder(page, 'shoes', ['g-brown-penny-loafers'], false);
        await page.goBack();
        await expectText(dialog, 'Discard this outfit?');
        await page.getByTestId('confirm-dialog-cancel').click();
        await expectHidden(dialog);
        await expectPath(page, '/outfit/builder');
        await expectText(page.getByTestId('builder-row-shoes-caption'), 'Brown penny loafers');
        await page.goBack();
        await page.getByTestId('confirm-dialog-confirm').click();
        await expectPath(page, '/wardrobe');
        await expectVisible(page.getByTestId('wardrobe-screen'));
      });
    }),

    check(
      'editing a saved outfit changes it in place, and an idea can be taken to the builder',
      async (t) => {
        await t.step('from the outfit page: edit, save, back on the page', async () => {
          const app = await openAt(t, 'sample', '/outfit/o-office-blue');
          const { page } = app;
          await page.getByTestId('outfit-edit').click();
          await expectPath(page, '/outfit/builder');
          await expectValue(page.getByTestId('builder-name'), 'Office blue');
          assert.equal(await page.getByTestId('builder-occasion-work').getAttribute('aria-checked'), 'true');
          await pickInBuilder(page, 'shoes', ['g-brown-penny-loafers'], false);
          await page.getByTestId('builder-name').fill('Office blue, loafers');
          await page.getByTestId('builder-save').click();
          await expectPath(page, '/outfit/o-office-blue');
          await expectText(page.getByTestId('outfit-header-title'), 'Office blue, loafers');
          await expectVisible(page.getByTestId('outfit-piece-g-brown-penny-loafers'));
          const wardrobe = await waitForWardrobe(app, (state) =>
            state.outfits.some((outfit) => outfit.name === 'Office blue, loafers'),
          );
          assert.equal(wardrobe.outfits.length, 4);
          assert.equal(
            wardrobe.plans.find((plan) => plan.date === day(2))?.outfitId,
            'o-office-blue',
            'its plan still points at it',
          );
        });

        await t.step(
          'from an idea: the builder opens with its pieces, and saving keeps a changed one as the user’s',
          async () => {
            const app = await openAt(t, 'sample', '/outfit/generate?occasion=work');
            const { page } = app;
            await expectCount(cards(page), 3);
            const [label] = await ideaLabels(page);
            await page.getByTestId('generate-outfit-0-edit').click();
            await expectPath(page, '/outfit/builder');
            await expectEnabled(page.getByTestId('builder-save'));
            const name = await page.getByTestId('builder-name').inputValue();
            assert.ok(label?.startsWith(name), `the builder holds the idea "${name}"`);
            assert.equal(
              await page.getByTestId('builder-occasion-work').getAttribute('aria-checked'),
              'true',
            );
            await page.getByTestId('builder-row-accessory-open').click();
            await page.getByTestId('builder-picker-item-g-navy-cap').click();
            await page.getByTestId('builder-picker-confirm').click();
            await page.getByTestId('builder-save').click();
            await expectPath(page, SAVED_OUTFIT_PATH);
            const wardrobe = await waitForWardrobe(app, (state) => state.outfits.length === 5);
            assert.equal(wardrobe.outfits[4]?.source, 'manual');
          },
        );

        await t.step('an outfit saved for any occasion stays that way when it is renamed', async () => {
          const app = await openAt(t, 'sample', '/outfit/builder?id=o-any-day', {
            outfits: [
              {
                name: 'Any day',
                pieces: ['White crew tee', 'Dark indigo jeans', 'White leather sneakers'],
                occasion: null,
              },
            ],
          });
          const { page } = app;
          await expectValue(page.getByTestId('builder-name'), 'Any day');
          await page.getByTestId('builder-name').fill('Any day at all');
          await page.getByTestId('builder-save').click();
          const wardrobe = await waitForWardrobe(app, (state) =>
            state.outfits.some((outfit) => outfit.name === 'Any day at all'),
          );
          assert.equal(wardrobe.outfits[0]?.occasion, null, 'no occasion was written for it');
        });
      },
    ),

    check('built for a day: saving plans it there', async (t) => {
      const app = await openAt(t, 'sample', `/outfit/builder?date=${day(4)}`);
      const { page } = app;
      await expectText(page.getByTestId('builder-header'), 'For Saturday 19 December');
      await expectVisible(page.getByTestId('builder-weather'));
      await pickInBuilder(page, 'top', ['g-olive-polo'], true);
      await pickInBuilder(page, 'bottom', ['g-beige-chinos'], false);
      await expectText(page.getByTestId('builder-save'), 'Save and plan');
      await page.getByTestId('builder-save').click();
      await expectPath(page, '/planner');
      await expectText(page.getByTestId('toast'), 'Planned for Sat 19 Dec');
      const wardrobe = await waitForWardrobe(app, (state) =>
        state.plans.some((plan) => plan.date === day(4)),
      );
      assert.equal(wardrobe.outfits.length, 5);
      assert.equal(wardrobe.plans.find((plan) => plan.date === day(4))?.outfitId, wardrobe.outfits[4]?.id);

      await t.step('undo takes back both the plan and the outfit it saved', async () => {
        await page.getByTestId('toast-action').click();
        const after = await waitForWardrobe(
          app,
          (state) => !state.plans.some((plan) => plan.date === day(4)),
        );
        assert.equal(after.outfits.length, 4);
      });

      await t.step('an unknown outfit to edit says so and offers a fresh start', async () => {
        await app.goto('/outfit/builder?id=nope');
        await expectVisible(page.getByTestId('builder-not-found'));
        await page.getByTestId('builder-not-found-new').click();
        await expectText(page.getByTestId('builder-header-title'), 'New outfit');
      });
    }),

    // -------------------------------------------------------------------------------------------
    // A saved outfit's page
    // -------------------------------------------------------------------------------------------

    check('the outfit page shows the outfit, its score for today, its pieces and its history', async (t) => {
      const app = await openAt(t, 'sample', '/outfit/o-office-blue');
      const { page } = app;
      await expectText(page.getByTestId('outfit-header-title'), 'Office blue');
      await expectVisible(page.getByTestId('outfit-collage'));
      await expectText(page.getByTestId('outfit-occasion'), 'Work');
      await expectText(page.getByTestId('outfit-source'), 'Built by you');
      await expectText(page.getByTestId('outfit-piece-count'), '4 pieces');
      await expectText(page.getByTestId('outfit-score-section'), 'Score for today');
      await expectText(page.getByTestId('outfit-score-section'), 'For work');
      await expectVisible(page.getByTestId('outfit-score-ring'));
      await expectCount(page.locator('[data-testid^="outfit-piece-g-"]'), 4);
      await expectText(page.getByTestId('outfit-plans'), 'Thu 17 Dec');
      await expectText(page.getByTestId('outfit-worn'), /Worn \d+ times, last/);
      await app.shot('outfit');

      await t.step('a piece opens its own page', async () => {
        await page.getByTestId('outfit-piece-g-navy-blazer').click();
        await expectPath(page, '/garment/g-navy-blazer');
        await page.goBack();
        await expectPath(page, '/outfit/o-office-blue');
      });

      await t.step('favourite, rename and occasion are saved', async () => {
        await page.getByTestId('outfit-favorite').click();
        await waitForWardrobe(
          app,
          (state) => state.outfits.find((outfit) => outfit.id === 'o-office-blue')?.favorite === true,
        );
        await page.getByTestId('outfit-rename').click();
        await expectValue(page.getByTestId('outfit-rename-input'), 'Office blue');
        await page.getByTestId('outfit-rename-input').fill('  ');
        await expectDisabled(page.getByTestId('outfit-rename-save'));
        await page.getByTestId('outfit-rename-input').fill('Monday office');
        await page.getByTestId('outfit-rename-save').click();
        await expectText(page.getByTestId('outfit-header-title'), 'Monday office');
        await page.getByTestId('outfit-occasion').click();
        await page.getByTestId('outfit-occasion-picker-smart_casual').click();
        await page.getByTestId('outfit-occasion-done').click();
        await expectText(page.getByTestId('outfit-occasion'), 'Smart casual');
        await expectText(page.getByTestId('outfit-score-section'), 'For smart casual');
        const wardrobe = await waitForWardrobe(app, (state) =>
          state.outfits.some((outfit) => outfit.name === 'Monday office'),
        );
        assert.equal(
          wardrobe.outfits.find((outfit) => outfit.id === 'o-office-blue')?.occasion,
          'smart_casual',
        );
      });

      await t.step('wear today and plan a day', async () => {
        await page.getByTestId('outfit-actions-wear').click();
        await expectText(page.getByTestId('outfit-actions-wear'), 'Worn today');
        await expectText(page.getByTestId('outfit-worn'), 'last today');
        await page.getByTestId('outfit-actions-plan').click();
        await page.getByTestId(`outfit-actions-plan-sheet-days-${day(6)}`).click();
        await page.getByTestId('outfit-actions-plan-sheet-confirm').click();
        await expectText(page.getByTestId('outfit-plans'), 'Mon 21 Dec');
        await waitForWardrobe(app, (state) =>
          state.plans.some((plan) => plan.date === day(6) && plan.outfitId === 'o-office-blue'),
        );
      });

      await t.step('the links to checking and comparing carry the outfit', async () => {
        await page.getByTestId('outfit-check').click();
        await expectPath(page, '/check');
        assert.ok(page.url().includes('outfitId=o-office-blue'));
        await page.goBack();
        await page.getByTestId('outfit-compare').click();
        await expectPath(page, '/battle');
        assert.ok(page.url().includes('a=o-office-blue'));
        await page.goBack();
        await page.getByTestId('outfit-plan-' + day(2)).click();
        await expectPath(page, '/planner');
      });
    }),

    check('deleting an outfit asks first and takes its plans along', async (t) => {
      const app = await openAt(t, 'sample', '/wardrobe?tab=outfits');
      const { page } = app;
      await page.getByTestId('wardrobe-outfit-o-office-blue-open').click();
      await expectPath(page, '/outfit/o-office-blue');

      await page.getByTestId('outfit-delete').click();
      await expectText(page.getByTestId('confirm-dialog'), 'Delete Office blue?');
      await expectText(page.getByTestId('confirm-dialog'), 'Its plan is removed too');
      await page.getByTestId('confirm-dialog-cancel').click();
      await expectHidden(page.getByTestId('confirm-dialog'));
      await expectVisible(page.getByTestId('outfit-screen'));

      await page.getByTestId('outfit-delete').click();
      await page.getByTestId('confirm-dialog-confirm').click();
      await expectPath(page, '/wardrobe');
      await expectText(page.getByTestId('toast'), 'Outfit deleted');
      await expectHidden(page.getByTestId('wardrobe-outfit-o-office-blue-open'));
      const wardrobe = await waitForWardrobe(app, (state) => state.outfits.length === 3);
      assert.ok(!wardrobe.plans.some((plan) => plan.outfitId === 'o-office-blue'));
      assert.ok(wardrobe.wearLogs.length > 0, 'the wear history stays');
    }),

    check('an outfit that is gone, and one with a piece in the laundry, both say so', async (t) => {
      await t.step('unknown outfit', async () => {
        const app = await openAt(t, 'sample', '/outfit/no-such-outfit');
        const { page } = app;
        await expectVisible(page.getByTestId('outfit-not-found'));
        await app.shot('outfit-not-found');
        await page.getByTestId('outfit-not-found-outfits').click();
        await expectPath(page, '/wardrobe');
      });

      await t.step('pieces in the laundry and archived since', async () => {
        const app = await openAt(t, 'sample', '/outfit/o-office-blue', {
          patch: { 'Navy blazer': { inLaundry: true }, 'Beige chinos': { archived: true } },
        });
        const { page } = app;
        await expectText(
          page.getByTestId('outfit-unavailable'),
          'In the laundry: Navy blazer. Archived: Beige chinos.',
        );
        await expectText(page.getByTestId('outfit-piece-g-navy-blazer'), 'In the laundry');
        await expectText(page.getByTestId('outfit-piece-g-beige-chinos'), 'Archived');
        await app.shot('outfit-unavailable');
        await page.getByTestId('outfit-unavailable-edit').click();
        await expectPath(page, '/outfit/builder');
        await expectText(page.getByTestId('builder-unavailable'), 'In the laundry: Navy blazer.');
      });

      await t.step('an outfit never worn says how to log it', async () => {
        const app = await openAt(t, 'sample', '/outfit/o-dinner-out', { wear: 0, plans: 0 });
        const { page } = app;
        await expectText(page.getByTestId('outfit-worn'), 'Not worn yet');
        await expectVisible(page.getByTestId('outfit-worn-empty'));
        await expectHidden(page.getByTestId('outfit-plans'));
        await expectText(page.getByTestId('outfit-source'), 'From the AI stylist');
      });
    }),

    check(
      'the outfit screens hold up in every look',
      async (t) => {
        const paths = [
          { name: 'look-generate', path: '/outfit/generate?occasion=work', ready: 'generate-outfit-0' },
          { name: 'look-builder', path: '/outfit/builder?id=o-cold-morning', ready: 'builder-save' },
          { name: 'look-outfit', path: '/outfit/o-dinner-out', ready: 'outfit-collage' },
        ];
        for (const look of LOOKS) {
          for (const entry of paths) {
            const app = await openAt(t, 'sample', entry.path, {}, look);
            await expectVisible(app.page.getByTestId(entry.ready));
            await expectScheme(app.page, look.scheme);
            await expectNoSidewaysScroll(app.page);
            await app.shot(entry.name);
            await app.close();
          }
        }
      },
      { timeoutMs: 180_000 },
    ),
  ],
});
