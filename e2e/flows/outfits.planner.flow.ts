/**
 * The planner tab: the week and the month at a glance, a day opened for planning or logging, and
 * "plan my week" as a preview that is accepted or adjusted before anything is saved.
 *
 * What a regression here would break: seeing what is planned and what was worn, planning a day
 * three ways, logging in one tap when the plan was worn, correcting a log, and filling the week
 * without repeating outfits. Everything here runs on the device.
 *
 * The clock is frozen on Tuesday 15 December 2026, so the week on screen is 14 to 20 December.
 */
import {
  assert,
  check,
  defineFlow,
  dismissWithEscape,
  eventually,
  expectCount,
  expectDisabled,
  expectHidden,
  expectPath,
  expectScheme,
  expectText,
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

async function openAt(
  t: CheckContext,
  preset: SeedPresetName,
  path: string,
  overrides: SeedOptions = {},
  options: OpenAppOptions = {},
): Promise<AppHandle> {
  return t.open({ now: NOW, seed: await seed(preset, { today: TODAY, ...overrides }), path, ...options });
}

interface StoredWardrobe {
  outfits: { id: string; name: string; itemIds: string[]; source: string }[];
  wearLogs: {
    id: string;
    date: string;
    itemIds: string[];
    outfitId: string | null;
    occasion: string | null;
    rating: number | null;
    note: string | null;
  }[];
  plans: { date: string; outfitId: string; occasion: string | null; note: string | null }[];
}

const waitForWardrobe = async (
  app: AppHandle,
  accept: (wardrobe: StoredWardrobe) => boolean,
): Promise<StoredWardrobe> =>
  (await app.waitForStored(
    'wardrobe',
    (state) => state !== null && accept(state as unknown as StoredWardrobe),
  )) as unknown as StoredWardrobe;

const row = (page: Page, date: string): Locator => page.getByTestId(`planner-day-${date}`);
const rowStatus = (page: Page, date: string): Locator => page.getByTestId(`planner-day-${date}-status`);
const rowName = (page: Page, date: string): Locator => page.getByTestId(`planner-day-${date}-name`);
const sheet = (page: Page): Locator => page.getByTestId('planner-sheet');

/** Opens a day from the week on screen. */
async function openDay(page: Page, date: string): Promise<void> {
  await row(page, date).click();
  await expectVisible(sheet(page));
}

/** The names "plan my week" proposes, by day. */
async function proposedNames(page: Page, dates: string[]): Promise<string[]> {
  const names: string[] = [];
  for (const date of dates) {
    names.push(await page.getByTestId(`planner-week-plan-outfit-${date}-name`).innerText());
  }
  return names;
}

export default defineFlow({
  name: 'outfits-planner',
  description: 'The planner: the week, a day, and "plan my week"',
  checks: [
    check('the week at a glance: plans, what was worn, and the forecast', async (t) => {
      const app = await openAt(t, 'sample', '/planner');
      const { page } = app;
      await expectText(page.getByTestId('planner-week-title'), '14 – 20 Dec');
      await expectText(page.getByTestId('planner-week-label'), 'This week');
      await expectCount(
        page.locator(
          '[data-testid^="planner-day-2026-"]:not([data-testid$="-name"]):not([data-testid$="-status"])',
        ),
        7,
      );

      await t.step('each day shows its plan or what was worn', async () => {
        await expectText(rowName(page, day(-1)), 'Office blue');
        await expectText(rowStatus(page, day(-1)), 'Worn');
        await expectText(rowStatus(page, TODAY), 'Nothing planned');
        await expectText(row(page, TODAY), /today/i);
        await expectText(rowName(page, day(1)), 'Weekend denim');
        await expectText(rowStatus(page, day(1)), 'Planned · Everyday');
        await expectText(rowName(page, day(2)), 'Office blue');
        await expectText(rowName(page, day(3)), 'Cold morning');
        await expectText(rowStatus(page, day(4)), 'Nothing planned');
      });

      await t.step('days ahead carry the forecast, days behind do not', async () => {
        await expectText(row(page, TODAY), /\d+°/);
        await expectText(row(page, day(5)), /\d+°/);
        assert.doesNotMatch(await row(page, day(-1)).innerText(), /°/);
        await app.shot('week');
      });

      await t.step('past weeks are history: what was logged, and nothing asked of the gaps', async () => {
        await page.getByTestId('planner-week-previous').click();
        await expectText(page.getByTestId('planner-week-title'), '7 – 13 Dec');
        await expectText(page.getByTestId('planner-week-label'), 'Last week');
        // The sample history skips every fifth day back: Thursday 10 December has no log.
        await expectText(rowStatus(page, day(-5)), 'Nothing logged');
        await expectText(rowStatus(page, day(-2)), 'Worn');
        assert.doesNotMatch(await page.getByTestId('planner-week').innerText(), /Nothing planned/);
        await app.shot('week-past');
      });

      await t.step('the arrows move by a week and "this week" comes back', async () => {
        await page.getByTestId('planner-week-today').click();
        await expectText(page.getByTestId('planner-week-title'), '14 – 20 Dec');
        await expectHidden(page.getByTestId('planner-week-today'));
        await page.getByTestId('planner-week-next').click();
        await expectText(page.getByTestId('planner-week-title'), '21 – 27 Dec');
        await expectText(page.getByTestId('planner-week-label'), 'Next week');
        await page.getByTestId('planner-week-next').click();
        await page.getByTestId('planner-week-next').click();
        await expectText(page.getByTestId('planner-week-title'), '4 – 10 Jan 2027');
        await expectHidden(page.getByTestId('planner-week-label'));
      });
    }),

    check('a link to a day opens that day, every time', async (t) => {
      const app = await openAt(t, 'sample', `/planner?date=${day(1)}`);
      const { page } = app;
      await expectVisible(sheet(page));
      await expectText(page.getByTestId('planner-sheet-title'), 'Wednesday 16 December');
      await expectText(sheet(page), 'Tomorrow');
      await expectText(page.getByTestId('planner-sheet-plan-card'), 'Weekend denim');
      await expectVisible(page.getByTestId('planner-sheet-weather'));
      // The link is used up, so the same one opens the day again later.
      await expectPath(page, /^\/planner$/);
      await app.shot('day-planned');
      await page.getByTestId('planner-sheet-close').click();
      await expectHidden(sheet(page));

      await t.step('a far day moves the week to it', async () => {
        await app.goto(`/planner?date=${day(20)}`);
        await expectText(page.getByTestId('planner-sheet-title'), 'Monday 4 January');
        await expectText(sheet(page), 'In 20 days');
        await expectText(page.getByTestId('planner-week-title'), '4 – 10 Jan 2027');
        await page.getByTestId('planner-sheet-close').click();
      });

      await t.step('the same link from another screen works twice in a row', async () => {
        await app.goto('/outfit/o-office-blue');
        for (let round = 0; round < 2; round += 1) {
          await page.getByTestId(`outfit-plan-${day(2)}`).click();
          await expectText(page.getByTestId('planner-sheet-title'), 'Thursday 17 December');
          await page.getByTestId('planner-sheet-close').click();
          await expectHidden(sheet(page));
          await page.goBack();
          await expectVisible(page.getByTestId('outfit-screen'));
        }
      });

      await t.step('a date that is not a day opens the planner and nothing else', async () => {
        await app.goto('/planner?date=2026-02-30');
        await expectVisible(page.getByTestId('planner-week'));
        await expectHidden(sheet(page));
      });
    }),

    check(
      'an open day is planned from a saved outfit, with an occasion and a note, and cleared',
      async (t) => {
        const app = await openAt(t, 'sample', '/planner');
        const { page } = app;
        await openDay(page, day(4));
        await expectText(page.getByTestId('planner-sheet-title'), 'Saturday 19 December');
        await expectText(sheet(page), 'Plan an outfit');
        assert.equal(
          await page.getByTestId('planner-sheet-occasion-everyday').getAttribute('aria-checked'),
          'true',
        );
        await expectHidden(page.getByTestId('planner-sheet-log'));
        await app.shot('day-open');

        await t.step('saved outfits are offered for the day, the ones for its occasion first', async () => {
          await page.getByTestId('planner-sheet-occasion-date').click();
          await page.getByTestId('planner-sheet-pick-saved').click();
          const picker = page.getByTestId('planner-saved-sheet');
          await expectVisible(picker);
          await expectText(picker, 'To plan for Sat 19 Dec · 4 outfits saved');
          const order = await picker
            .locator('[data-testid^="planner-saved-o-"][data-testid$="-open"]')
            .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')));
          assert.equal(
            order[0],
            'planner-saved-o-dinner-out-open',
            'the outfit saved for a date comes first',
          );
          assert.equal(order.length, 4);
          await app.shot('saved-picker');
          await page.getByTestId('planner-saved-o-dinner-out-open').click();
          await expectHidden(picker);
        });

        await t.step('the plan is on the day, with the occasion that was chosen', async () => {
          await expectText(page.getByTestId('planner-sheet-plan-card'), 'Dinner out');
          const wardrobe = await waitForWardrobe(app, (state) =>
            state.plans.some((plan) => plan.date === day(4)),
          );
          const plan = wardrobe.plans.find((entry) => entry.date === day(4));
          assert.equal(plan?.outfitId, 'o-dinner-out');
          assert.equal(plan?.occasion, 'date');
        });

        await t.step('occasion and note are saved as they are changed', async () => {
          await page.getByTestId('planner-sheet-occasion-party').click();
          await waitForWardrobe(
            app,
            (state) => state.plans.find((plan) => plan.date === day(4))?.occasion === 'party',
          );
          await page.getByTestId('planner-sheet-plan-note').fill('Table at eight');
          await page.getByTestId('planner-sheet-title').click();
          await waitForWardrobe(
            app,
            (state) => state.plans.find((plan) => plan.date === day(4))?.note === 'Table at eight',
          );
          await page.getByTestId('planner-sheet-close').click();
          await expectText(rowName(page, day(4)), 'Dinner out');
          await expectText(rowStatus(page, day(4)), 'Planned · Party · Table at eight');
        });

        await t.step('another outfit can take its place, and the note stays', async () => {
          await openDay(page, day(4));
          await expectHidden(page.getByTestId('planner-sheet-options'));
          await page.getByTestId('planner-sheet-change').click();
          await page.getByTestId('planner-sheet-pick-saved').click();
          await expectHidden(page.getByTestId('planner-saved-o-dinner-out-open'));
          await page.getByTestId('planner-saved-o-weekend-denim-open').click();
          await expectText(page.getByTestId('planner-sheet-plan-card'), 'Weekend denim');
          const wardrobe = await waitForWardrobe(
            app,
            (state) => state.plans.find((plan) => plan.date === day(4))?.outfitId === 'o-weekend-denim',
          );
          assert.equal(wardrobe.plans.find((plan) => plan.date === day(4))?.note, 'Table at eight');
        });

        await t.step('clearing the plan can be undone', async () => {
          await page.getByTestId('planner-sheet-clear').click();
          await expectHidden(sheet(page));
          await expectText(page.getByTestId('toast'), 'Plan cleared for Sat 19 Dec');
          await expectText(rowStatus(page, day(4)), 'Nothing planned');
          await page.getByTestId('toast-action').click();
          await expectText(rowName(page, day(4)), 'Weekend denim');
          await waitForWardrobe(
            app,
            (state) => state.plans.find((plan) => plan.date === day(4))?.note === 'Table at eight',
          );
        });
      },
    ),

    check('a day can also be planned with fresh ideas or in the builder', async (t) => {
      const app = await openAt(t, 'sample', '/planner');
      const { page } = app;

      await t.step('ideas for the day carry the day and its occasion', async () => {
        await openDay(page, day(5));
        await page.getByTestId('planner-sheet-occasion-smart_casual').click();
        await page.getByTestId('planner-sheet-generate').click();
        await expectPath(page, '/outfit/generate');
        assert.equal(await page.getByTestId(`generate-day-${day(5)}`).getAttribute('aria-checked'), 'true');
        assert.equal(
          await page.getByTestId('generate-occasion-smart_casual').getAttribute('aria-checked'),
          'true',
        );
        await page.getByTestId('generate-outfit-0-actions-plan-day').click();
        await waitForWardrobe(app, (state) =>
          state.plans.some((plan) => plan.date === day(5) && plan.occasion === 'smart_casual'),
        );
        // The confirmation sits over the top of the screen until it is dismissed or times out.
        await page.getByTestId('toast-dismiss').click();
        await page.getByTestId('generate-header-back').click();
        await expectPath(page, '/planner');
        await expectHidden(sheet(page));
        await expectText(rowStatus(page, day(5)), 'Planned · Smart casual');
      });

      await t.step('the builder opens for the day', async () => {
        await openDay(page, day(4));
        await page.getByTestId('planner-sheet-build').click();
        await expectPath(page, '/outfit/builder');
        await expectText(page.getByTestId('builder-header'), 'For Saturday 19 December');
        await page.getByTestId('builder-header-back').click();
        await expectPath(page, '/planner');
      });

      await t.step('the planned outfit opens its own page', async () => {
        await openDay(page, day(1));
        await page.getByTestId('planner-sheet-plan-card-open').click();
        await expectPath(page, '/outfit/o-weekend-denim');
      });
    }),

    check('today: one tap logs the plan, then a rating, a note and a correction', async (t) => {
      const app = await openAt(t, 'sample', `/planner?date=${TODAY}`, {
        plans: [{ inDays: 0, outfit: 'Office blue', occasion: 'work', note: 'Client lunch' }],
      });
      const { page } = app;
      await expectText(page.getByTestId('planner-sheet-title'), 'Tuesday 15 December');
      await expectText(page.getByTestId('planner-sheet-plan-card'), 'Office blue');
      await expectText(page.getByTestId('planner-sheet-wore-plan'), 'I wore the plan');
      await app.shot('today-planned');

      const logged = await t.step('one tap logs it as worn, as planned', async () => {
        await page.getByTestId('planner-sheet-wore-plan').click();
        await expectVisible(page.getByTestId('planner-sheet-worn'));
        await expectText(page.getByTestId('planner-sheet-worn'), /worn as planned/i);
        await expectHidden(page.getByTestId('planner-sheet-plan'));
        await expectHidden(page.getByTestId('planner-sheet-log'));
        const wardrobe = await waitForWardrobe(app, (state) =>
          state.wearLogs.some((log) => log.date === TODAY),
        );
        const log = wardrobe.wearLogs.find((entry) => entry.date === TODAY);
        assert.ok(log);
        assert.equal(log.outfitId, 'o-office-blue');
        assert.equal(log.occasion, 'work');
        assert.equal(wardrobe.plans.length, 1, 'the plan stays as the record of what was meant');
        return log;
      });
      const entry = `planner-log-${logged.id}`;

      await t.step('a rating is saved, and pressing it again clears it', async () => {
        await expectText(page.getByTestId(`${entry}-rating-label`), 'Not rated');
        await page.getByTestId(`${entry}-rating-4`).click();
        await expectText(page.getByTestId(`${entry}-rating-label`), 'Very good');
        await waitForWardrobe(
          app,
          (state) => state.wearLogs.find((log) => log.id === logged.id)?.rating === 4,
        );
        await page.getByTestId(`${entry}-rating-4`).click();
        await waitForWardrobe(
          app,
          (state) => state.wearLogs.find((log) => log.id === logged.id)?.rating === null,
        );
        await page.getByTestId(`${entry}-rating-5`).click();
        await expectText(page.getByTestId(`${entry}-rating-label`), 'Loved it');
      });

      await t.step('a note saves itself', async () => {
        await page.getByTestId(`${entry}-note`).fill('Boots rubbed by the afternoon');
        await page.getByTestId('planner-sheet-title').click();
        await waitForWardrobe(
          app,
          (state) =>
            state.wearLogs.find((log) => log.id === logged.id)?.note === 'Boots rubbed by the afternoon',
        );
        await app.shot('today-worn');
      });

      await t.step('the pieces can be corrected, keeping the rating and the note', async () => {
        await page.getByTestId(`${entry}-correct`).click();
        const picker = page.getByTestId('planner-pieces');
        await expectVisible(picker);
        await expectText(picker, '4 of 10 chosen');
        await page.getByTestId('planner-pieces-item-g-brown-suede-chelsea-boots').click();
        await page.getByTestId('planner-pieces-item-g-brown-penny-loafers').click();
        await page.getByTestId('planner-pieces-confirm').click();
        await expectHidden(picker);
        const wardrobe = await waitForWardrobe(app, (state) =>
          (state.wearLogs.find((log) => log.id === logged.id)?.itemIds ?? []).includes(
            'g-brown-penny-loafers',
          ),
        );
        const log = wardrobe.wearLogs.find((item) => item.id === logged.id);
        assert.ok(!log?.itemIds.includes('g-brown-suede-chelsea-boots'));
        assert.equal(log?.outfitId, null, 'it is no longer the saved outfit');
        assert.equal(log?.rating, 5);
        assert.equal(log?.note, 'Boots rubbed by the afternoon');
        await page.getByTestId('planner-sheet-close').click();
        await expectText(rowStatus(page, TODAY), 'Worn');
      });

      await t.step('a log can be removed, and brought back', async () => {
        await openDay(page, TODAY);
        await page.getByTestId(`${entry}-remove`).click();
        await expectHidden(sheet(page));
        await expectText(page.getByTestId('toast'), 'Removed from today');
        await expectText(rowName(page, TODAY), 'Office blue');
        await expectText(rowStatus(page, TODAY), 'Planned');
        await page.getByTestId('toast-action').click();
        const wardrobe = await waitForWardrobe(app, (state) =>
          state.wearLogs.some((log) => log.date === TODAY),
        );
        const restored = wardrobe.wearLogs.find((log) => log.date === TODAY);
        assert.equal(restored?.rating, 5);
        assert.equal(restored?.note, 'Boots rubbed by the afternoon');
      });
    }),

    check(
      'today without a plan, and a day behind: what was worn is logged from saved outfits or pieces',
      async (t) => {
        const app = await openAt(t, 'sample', '/planner');
        const { page } = app;

        await t.step('today offers both a plan and a log', async () => {
          await openDay(page, TODAY);
          await expectVisible(page.getByTestId('planner-sheet-plan'));
          await expectVisible(page.getByTestId('planner-sheet-log'));
          await expectHidden(page.getByTestId('planner-sheet-wore-plan'));
          await page.getByTestId('planner-sheet-log-saved').click();
          await expectText(page.getByTestId('planner-saved-sheet'), 'Worn today');
          await page.getByTestId('planner-saved-o-cold-morning-open').click();
          await expectText(page.getByTestId('planner-sheet-worn'), 'Cold morning');
          const wardrobe = await waitForWardrobe(app, (state) =>
            state.wearLogs.some((log) => log.date === TODAY),
          );
          assert.equal(wardrobe.wearLogs.find((log) => log.date === TODAY)?.outfitId, 'o-cold-morning');
          await page.getByTestId('planner-sheet-close').click();
          await expectText(rowName(page, TODAY), 'Cold morning');
        });

        await t.step('a day behind shows what was worn, and can be corrected like today', async () => {
          await openDay(page, day(-1));
          await expectText(page.getByTestId('planner-sheet-title'), 'Monday 14 December');
          await expectText(sheet(page), 'Yesterday');
          await expectText(page.getByTestId('planner-sheet-worn'), 'Office blue');
          await expectHidden(page.getByTestId('planner-sheet-plan'));
          await expectHidden(page.getByTestId('planner-sheet-weather'));
          await app.shot('past-worn');
          await page.getByTestId('planner-sheet-close').click();
        });

        await t.step('a day behind with nothing logged says so, and asks for nothing', async () => {
          await page.getByTestId('planner-week-previous').click();
          await openDay(page, day(-5));
          await expectText(
            page.getByTestId('planner-sheet-nothing-logged'),
            'Nothing was logged for this day.',
          );
          await expectHidden(page.getByTestId('planner-sheet-plan'));
          await app.shot('past-empty');
        });

        await t.step('pieces can be logged for it without a saved outfit', async () => {
          await page.getByTestId('planner-sheet-log-pieces').click();
          const picker = page.getByTestId('planner-pieces');
          await expectVisible(picker);
          await page.getByTestId('planner-pieces-item-g-white-crew-tee').click();
          await page.getByTestId('planner-pieces-item-g-beige-chinos').click();
          await page.getByTestId('planner-pieces-confirm').click();
          await expectText(page.getByTestId('planner-sheet-worn'), 'White crew tee and beige chinos');
          const wardrobe = await waitForWardrobe(app, (state) =>
            state.wearLogs.some((log) => log.date === day(-5)),
          );
          const log = wardrobe.wearLogs.find((entry) => entry.date === day(-5));
          assert.deepEqual([...(log?.itemIds ?? [])].sort(), ['g-beige-chinos', 'g-white-crew-tee']);
          assert.equal(log?.outfitId, null);
          await page.getByTestId('planner-sheet-close').click();
          await expectText(rowStatus(page, day(-5)), 'Worn');
        });

        await t.step('pieces that are a saved outfit are logged as that outfit', async () => {
          await openDay(page, day(-5));
          await page.getByTestId('planner-sheet-log-another').click();
          await page.getByTestId('planner-saved-sheet-close').click();
          await expectVisible(sheet(page));
          const first = page.locator('[data-testid^="planner-log-"][data-testid$="-correct"]').first();
          await first.click();
          await page.getByTestId('planner-pieces-item-g-beige-chinos').click();
          await page.getByTestId('planner-pieces-item-g-dark-indigo-jeans').click();
          await page.getByTestId('planner-pieces-item-g-white-leather-sneakers').click();
          await page.getByTestId('planner-pieces-confirm').click();
          const wardrobe = await waitForWardrobe(
            app,
            (state) => state.wearLogs.find((log) => log.date === day(-5))?.outfitId === 'o-weekend-denim',
          );
          assert.equal(wardrobe.wearLogs.filter((log) => log.date === day(-5)).length, 1);
          await expectText(page.getByTestId('planner-sheet-worn'), 'Weekend denim');
        });
      },
    ),

    check('"plan my week" is a preview first: adjusted, accepted, and undone in one tap', async (t) => {
      const app = await openAt(t, 'sample', '/planner');
      const { page } = app;
      const open = [TODAY, day(4), day(5), day(6)];
      await page.getByTestId('planner-plan-week').click();
      const preview = page.getByTestId('planner-week-plan-sheet');
      await expectVisible(preview);
      await expectText(preview, 'Tue 15 Dec to Mon 21 Dec');
      await expectText(page.getByTestId('planner-week-plan-intro'), '3 days already have an outfit');
      await expectCount(page.locator('[data-testid^="planner-week-plan-day-"]'), 4);
      await expectText(page.getByTestId('planner-week-plan-accept'), 'Plan 4 days');
      await app.shot('plan-my-week');

      const names = await t.step('every open day gets its own outfit, for its occasion', async () => {
        const proposed = await proposedNames(page, open);
        assert.equal(new Set(proposed).size, 4, `four different outfits: ${proposed.join(' | ')}`);
        await expectText(page.getByTestId(`planner-week-plan-occasion-${TODAY}`), 'Work');
        await expectText(page.getByTestId(`planner-week-plan-occasion-${day(4)}`), 'Everyday');
        await expectText(page.getByTestId(`planner-week-plan-day-${TODAY}`), /\d+°/);
        return proposed;
      });

      await t.step('nothing is saved while it is only a preview', async () => {
        const stored = (await app.stored('wardrobe')) as unknown as StoredWardrobe | null;
        assert.ok(stored === null || stored.plans.length === 3);
      });

      await t.step('a day can get another outfit, another occasion, or be left open', async () => {
        await page.getByTestId(`planner-week-plan-another-${TODAY}`).click();
        const another = await eventually(
          () => page.getByTestId(`planner-week-plan-outfit-${TODAY}-name`).innerText(),
          (name) => name !== names[0],
          (name) => `expected another outfit for today, and it stayed "${name}"`,
        );
        assert.ok(!names.slice(1).includes(another), 'not one another day already has');

        await page.getByTestId(`planner-week-plan-occasion-${day(4)}`).click();
        await page.getByTestId(`planner-week-plan-occasions-${day(4)}-formal`).click();
        await expectText(page.getByTestId(`planner-week-plan-occasion-${day(4)}`), 'Formal');
        await eventually(
          () => page.getByTestId(`planner-week-plan-outfit-${day(4)}-name`).innerText(),
          (name) => name !== names[1],
          (name) => `expected a formal outfit for Saturday, and it stayed "${name}"`,
        );

        await page.getByTestId(`planner-week-plan-skip-${day(6)}`).click();
        await expectText(page.getByTestId(`planner-week-plan-day-${day(6)}`), 'Left open');
        await expectText(page.getByTestId('planner-week-plan-accept'), 'Plan 3 days');
        await page.getByTestId(`planner-week-plan-include-${day(6)}`).click();
        await expectText(page.getByTestId('planner-week-plan-accept'), 'Plan 4 days');
        await page.getByTestId(`planner-week-plan-skip-${day(6)}`).click();
      });

      await t.step('accepting saves the plans, each with its own outfit', async () => {
        const final = await proposedNames(page, [TODAY, day(4), day(5)]);
        await page.getByTestId('planner-week-plan-accept').click();
        await expectHidden(preview);
        await expectText(page.getByTestId('toast'), '3 days planned');
        const wardrobe = await waitForWardrobe(app, (state) => state.plans.length === 6);
        const week = wardrobe.plans.filter((plan) => plan.date >= TODAY && plan.date <= day(6));
        assert.equal(
          new Set(week.map((plan) => plan.outfitId)).size,
          week.length,
          'no outfit is on two days',
        );
        assert.ok(!wardrobe.plans.some((plan) => plan.date === day(6)), 'the day left open stays open');
        assert.equal(wardrobe.plans.find((plan) => plan.date === day(4))?.occasion, 'formal');
        assert.equal(
          wardrobe.plans.find((plan) => plan.date === day(1))?.outfitId,
          'o-weekend-denim',
          'earlier plans are untouched',
        );
        for (const plan of week) assert.ok(wardrobe.outfits.some((outfit) => outfit.id === plan.outfitId));
        await expectText(rowName(page, TODAY), final[0] ?? '');
        await expectText(rowName(page, day(5)), final[2] ?? '');
        await app.shot('week-planned');
      });

      await t.step('undo takes back the plans and the outfits saved for them', async () => {
        await page.getByTestId('toast-action').click();
        const wardrobe = await waitForWardrobe(app, (state) => state.plans.length === 3);
        assert.equal(wardrobe.outfits.length, 4);
        await expectText(rowStatus(page, TODAY), 'Nothing planned');
      });
    }),

    check('"plan my week" says so when there is nothing to fill, or nothing to fill it with', async (t) => {
      await t.step('a week that is already planned', async () => {
        const app = await openAt(t, 'sample', '/planner', {
          plans: [0, 1, 2, 3, 4, 5, 6].map((inDays) => ({
            inDays,
            outfit: inDays % 2 === 0 ? 'Office blue' : 'Weekend denim',
          })),
        });
        const { page } = app;
        await page.getByTestId('planner-plan-week').click();
        await expectText(page.getByTestId('planner-week-plan-full'), 'The week ahead is planned');
        await expectHidden(page.getByTestId('planner-week-plan-accept'));
      });

      await t.step('an empty wardrobe', async () => {
        const app = await openAt(t, 'empty', '/planner');
        const { page } = app;
        await expectVisible(page.getByTestId('planner-empty-wardrobe'));
        await expectText(rowStatus(page, TODAY), 'Nothing planned');
        await page.getByTestId('planner-plan-week').click();
        await expectText(page.getByTestId('planner-week-plan-missing'), 'Not enough to plan with yet');
        await expectText(page.getByTestId('planner-week-plan-missing'), 'Add a few pieces to get started');
        await expectHidden(page.getByTestId('planner-week-plan-accept'));
        await app.shot('plan-my-week-empty');
        await page.getByTestId('planner-week-plan-add').click();
        await expectPath(page, '/garment/new');
      });

      await t.step('a wardrobe too small for a whole week fills what it can', async () => {
        const app = await openAt(t, 'small', '/planner', {
          wardrobe: ['White crew tee', 'Dark indigo jeans', 'White leather sneakers'],
          outfits: 0,
          wear: 0,
          plans: 0,
        });
        const { page } = app;
        await page.getByTestId('planner-plan-week').click();
        await expectVisible(page.getByTestId(`planner-week-plan-outfit-${TODAY}`));
        await expectVisible(page.getByTestId(`planner-week-plan-none-${day(6)}`));
        await expectDisabled(page.getByTestId(`planner-week-plan-another-${TODAY}`));
        const label = await page.getByTestId('planner-week-plan-accept').innerText();
        assert.match(label, /Plan [1-3] days?/);
      });
    }),

    check('the month at a glance, and a day opened from it', async (t) => {
      const app = await openAt(t, 'sample', '/planner');
      const { page } = app;
      await page.getByTestId('planner-view-month').click();
      await expectText(page.getByTestId('planner-month-title'), 'December 2026');
      await expectText(page.getByTestId('planner-month-summary'), /Worn on \d+ days · 3 days planned/);
      await expectVisible(page.getByTestId(`planner-month-planned-${day(1)}`));
      await expectVisible(page.getByTestId(`planner-month-worn-${day(-1)}`));
      await expectHidden(page.getByTestId(`planner-month-planned-${day(4)}`));
      await expectHidden(page.getByTestId(`planner-month-worn-${day(-5)}`));
      assert.equal(await page.getByTestId(`planner-month-day-${TODAY}`).getAttribute('aria-current'), 'date');
      await expectCount(
        page.locator(
          '[data-testid^="planner-month-row-2026-"]:not([data-testid$="-name"]):not([data-testid$="-status"])',
        ),
        3,
      );
      await app.shot('month');

      await t.step('a day opens from the calendar, the same as from the week', async () => {
        await page.getByTestId(`planner-month-day-${day(2)}`).click();
        await expectText(page.getByTestId('planner-sheet-title'), 'Thursday 17 December');
        await expectText(page.getByTestId('planner-sheet-plan-card'), 'Office blue');
        await dismissWithEscape(page, sheet(page));
        await expectVisible(page.getByTestId('planner-month'));
      });

      await t.step('other months, and the way back', async () => {
        await page.getByTestId('planner-month-next').click();
        await expectText(page.getByTestId('planner-month-title'), 'January 2027');
        await expectText(page.getByTestId('planner-month-summary'), 'Nothing planned or logged');
        await expectHidden(page.getByTestId('planner-month-coming-up'));
        await page.getByTestId('planner-month-today').click();
        await expectText(page.getByTestId('planner-month-title'), 'December 2026');
        await page.getByTestId('planner-month-previous').click();
        await expectText(page.getByTestId('planner-month-title'), 'November 2026');
      });

      await t.step('the week view follows the day that was opened', async () => {
        await page.getByTestId('planner-month-today').click();
        await page.getByTestId(`planner-month-day-${day(13)}`).click();
        await page.getByTestId('planner-sheet-close').click();
        await page.getByTestId('planner-view-week').click();
        await expectText(page.getByTestId('planner-week-title'), '28 Dec – 3 Jan 2027');
      });
    }),

    check(
      'the planner holds up in every look',
      async (t) => {
        for (const look of LOOKS) {
          const app = await openAt(t, 'sample', '/planner', {}, look);
          const { page } = app;
          await expectVisible(page.getByTestId('planner-week'));
          await expectScheme(page, look.scheme);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          assert.ok(overflow <= 1, `the planner is ${overflow}px wider than the window`);
          await app.shot('look-week');
          await page.getByTestId('planner-view-month').click();
          await expectVisible(page.getByTestId('planner-month'));
          await app.shot('look-month');
          await page.getByTestId(`planner-month-day-${day(1)}`).click();
          await expectVisible(sheet(page));
          await app.shot('look-day');
          await page.getByTestId('planner-sheet-close').click();
          await page.getByTestId('planner-plan-week').click();
          await expectVisible(page.getByTestId('planner-week-plan-sheet'));
          await app.shot('look-plan-my-week');
          await app.close();
        }
      },
      { timeoutMs: 120_000 },
    ),
  ],
});
