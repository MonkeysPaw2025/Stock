import { describe, expect, it } from 'vitest';

import { StylistChatResponseSchema } from '@/shared/api';
import type { Garment, Weather } from '@/shared/domain';

import { slotOf } from './slots';
import {
  LOCAL_STYLIST_PROMPTS,
  detectStylistIntent,
  localStylistReply,
  type LocalStylistReply,
} from './stylist';
import {
  findMentionedPieces,
  normalizeText,
  parseDay,
  parseOccasion,
  parseTripDays,
  parseWeatherHint,
} from './stylistParse';
import {
  byName,
  demoWardrobe,
  makeProfile,
  makeWearLog,
  makeWeather,
  pick,
  rainyWeather,
} from './testFixtures';

const TODAY = '2026-12-15'; // a Tuesday
const wardrobe = demoWardrobe();
const idOf = (name: string): string => byName(wardrobe, name).id;
const logs = [
  makeWearLog('l1', '2026-12-12', [
    idOf('White crew tee'),
    idOf('Dark indigo jeans'),
    idOf('White leather sneakers'),
  ]),
  makeWearLog('l2', '2026-12-08', [idOf('White crew tee'), idOf('Beige chinos')]),
];

function ask(
  message: string,
  overrides: { weather?: Weather | null; garments?: Garment[]; units?: 'metric' | 'imperial' } = {},
): LocalStylistReply {
  return localStylistReply({
    message,
    garments: overrides.garments ?? wardrobe,
    profile: makeProfile({ displayName: 'Sam' }),
    weather: overrides.weather === undefined ? makeWeather(6) : overrides.weather,
    wearLogs: logs,
    today: TODAY,
    units: overrides.units,
  });
}

/** Every reply must fit the chat response contract and the app's copy rules. */
function expectWellFormed(result: LocalStylistReply): void {
  expect(result.reply.length).toBeGreaterThan(0);
  expect(result.reply.length).toBeLessThanOrEqual(6000);
  expect(result.reply).not.toMatch(/undefined|NaN|\[object|!/);
  expect(result.outfits.length).toBeLessThanOrEqual(3);
  expect(() =>
    StylistChatResponseSchema.parse({
      reply: result.reply,
      outfits: result.outfits.map((outfit) => ({
        name: outfit.name,
        itemIds: outfit.itemIds,
        rationale: outfit.rationale,
      })),
    }),
  ).not.toThrow();
}

describe('intent detection', () => {
  it('classifies the kinds of question it understands', () => {
    const cases: [string, ReturnType<typeof detectStylistIntent>][] = [
      ['hi', 'greeting'],
      ['Good morning', 'greeting'],
      ['what should I wear today?', 'outfit'],
      ['hey, what should I wear to work tomorrow', 'outfit'],
      ['Outfit for a wedding', 'outfit'],
      ["it's raining", 'outfit'],
      ['how do I style my olive jacket', 'outfit'],
      ['pack for 5 days', 'packing'],
      ['What should I take on a weekend trip', 'packing'],
      ['what am I missing?', 'gaps'],
      ['what should I buy next', 'gaps'],
      ['how many shoes do I have', 'stats'],
      ['What do I wear most?', 'stats'],
      ["what haven't I worn", 'stats'],
      ['cost per wear', 'stats'],
      ['what can you do', 'help'],
      ['are you an AI?', 'help'],
      ['help', 'help'],
      ['', 'help'],
      ['tell me a joke', 'unknown'],
      ['what is the capital of France', 'unknown'],
    ];
    for (const [message, intent] of cases)
      expect(detectStylistIntent(message, wardrobe), message).toBe(intent);
  });

  it('offers example prompts it can actually answer', () => {
    expect(LOCAL_STYLIST_PROMPTS.length).toBeGreaterThanOrEqual(4);
    for (const prompt of LOCAL_STYLIST_PROMPTS)
      expect(detectStylistIntent(prompt, wardrobe), prompt).not.toBe('unknown');
  });
});

describe('parsing', () => {
  it('reads occasions', () => {
    expect(parseOccasion(normalizeText('what do I wear to the office'))).toBe('work');
    expect(parseOccasion(normalizeText("my cousin's wedding"))).toBe('formal');
    expect(parseOccasion(normalizeText('going for a run'))).toBe('active');
    expect(parseOccasion(normalizeText('I need to run errands'))).toBe('everyday');
    expect(parseOccasion(normalizeText('date night'))).toBe('date');
    expect(parseOccasion(normalizeText('dinner with friends'))).toBe('smart_casual');
    expect(parseOccasion(normalizeText('a lazy day on the sofa'))).toBe('lounge');
    expect(parseOccasion(normalizeText('early flight'))).toBe('travel');
    expect(parseOccasion(normalizeText('something nice'))).toBeNull();
  });

  it('reads days relative to today', () => {
    expect(parseDay('what to wear', TODAY)).toEqual({ date: TODAY, offset: 0, explicit: false });
    expect(parseDay('tonight', TODAY)).toMatchObject({ date: TODAY, explicit: true });
    expect(parseDay('for tomorrow', TODAY)).toMatchObject({ date: '2026-12-16', offset: 1 });
    expect(parseDay('the day after tomorrow', TODAY)).toMatchObject({ date: '2026-12-17', offset: 2 });
    expect(parseDay('on friday', TODAY)).toMatchObject({ date: '2026-12-18', offset: 3 });
    expect(parseDay('on tuesday', TODAY)).toMatchObject({ date: '2026-12-22', offset: 7 });
    expect(parseDay('this weekend', TODAY)).toMatchObject({ date: '2026-12-19', offset: 4 });
    expect(parseDay('sunday brunch', '2026-12-30')).toMatchObject({ date: '2027-01-03' });
  });

  it('reads weather words', () => {
    expect(parseWeatherHint('it is cold and raining')).toEqual({
      feelsLikeC: 4,
      condition: 'rain',
      words: ['cold', 'rainy'],
    });
    expect(parseWeatherHint('a hot sunny day')).toMatchObject({ feelsLikeC: 30, condition: 'clear' });
    expect(parseWeatherHint('snow is coming')).toMatchObject({ condition: 'snow', feelsLikeC: -1 });
    expect(parseWeatherHint('what should i wear')).toBeNull();
  });

  it('reads trip lengths', () => {
    expect(parseTripDays('pack for 5 days')).toBe(5);
    expect(parseTripDays('a 10-day trip')).toBe(10);
    expect(parseTripDays('3 nights away')).toBe(4);
    expect(parseTripDays('two weeks in spain')).toBe(14);
    expect(parseTripDays('a week away')).toBe(7);
    expect(parseTripDays('long weekend')).toBe(3);
    expect(parseTripDays('weekend trip')).toBe(2);
    expect(parseTripDays('packing list')).toBeNull();
  });

  it('finds the piece a message names', () => {
    const names = (message: string): string[] =>
      findMentionedPieces(normalizeText(message), wardrobe).garments.map((garment) => garment.name);
    expect(names('how do I style my olive jacket')).toEqual(['Olive field jacket']);
    expect(names('what goes with the beige chinos?')).toEqual(['Beige chinos']);
    expect(names('ideas for my blazer')).toEqual(['Navy blazer']);
    expect(names('wear my penny loafers')).toEqual(['Brown penny loafers']);
    expect(names('something with my trainers')).toEqual(['White leather sneakers', 'Black running shoes']);
    expect(names('outfit with jeans').sort()).toEqual(['Dark indigo jeans', 'Light wash jeans']);
    expect(names('my white t-shirt')).toEqual(['White crew tee']);
    expect(names('what should I wear to work tomorrow')).toEqual([]);
    expect(findMentionedPieces(normalizeText('something olive'), wardrobe)).toMatchObject({
      by: 'color',
      label: 'olive',
    });
    expect(names('something olive').sort()).toEqual(['Olive field jacket', 'Olive polo']);
  });
});

describe('localStylistReply', () => {
  it('greets by name and explains itself without claiming to be an AI model', () => {
    const hello = ask('hi');
    expect(hello.reply).toMatch(/^Hi Sam\. I'm the offline stylist/);
    expect(hello.reply).toMatch(/not an AI model/);
    expect(hello.outfits).toEqual([]);
    const help = ask('what can you do?');
    expect(help.reply).toMatch(/rules and your wardrobe, not an AI model/);
    expect(help.reply).toMatch(/packing list/);
    for (const result of [hello, help, ask('are you an ai')]) {
      expect(result.reply).not.toMatch(/as an ai|i am an ai|i'm an ai|language model/i);
      expectWellFormed(result);
    }
  });

  it('answers honestly when a question is beyond it', () => {
    const result = ask('who won the football last night');
    expect(result.reply).toMatch(/^I can't answer that offline\./);
    expect(result.reply).toMatch(/pick outfits/);
    expect(result.outfits).toEqual([]);
    expectWellFormed(result);
  });

  it('picks outfits for today using the weekday plan and the forecast', () => {
    const result = ask('What should I wear today?');
    // Tuesday is a work day in the default profile; the forecast is 6 degrees.
    expect(result.reply).toMatch(/^Three options for work today\. Cold and clear, feels like 6°\./);
    expect(result.outfits).toHaveLength(3);
    for (const outfit of result.outfits) {
      expect(result.reply).toContain(outfit.name);
      const items = outfit.itemIds.map((id) => wardrobe.find((garment) => garment.id === id));
      expect(items.some((garment) => garment !== undefined && slotOf(garment) === 'outerwear')).toBe(true);
      for (const garment of items) expect(result.reply).toContain(garment?.name ?? 'missing');
    }
    expectWellFormed(result);
  });

  it('follows a named occasion, day and units', () => {
    const tomorrow = ask('what should I wear to dinner tomorrow', { units: 'imperial' });
    expect(tomorrow.reply).toMatch(/for a smart casual plan tomorrow\. Cold and clear, feels like 43°\./);
    expect(tomorrow.reply).toMatch(/I only have today's forecast, so I assumed tomorrow is similar\./);

    const friday = ask('outfit for the gym on friday');
    expect(friday.reply).toMatch(/for being active on Fri 18 Dec\./);
    expect(friday.reply).toMatch(/I have no forecast for that day, so this ignores the weather\./);
    expect(friday.reply).not.toMatch(/feels like/);
    expectWellFormed(tomorrow);
    expectWellFormed(friday);
  });

  it('takes weather from the message over the forecast', () => {
    const result = ask("what should I wear, it's hot and sunny", { weather: makeWeather(2) });
    expect(result.reply).toMatch(/Hot and clear, feels like 30°\./);
    expect(result.reply).toMatch(/Going by what you said: hot and sunny\./);
    for (const outfit of result.outfits) {
      const items = outfit.itemIds.map((id) => byNameOrThrow(id));
      expect(items.some((garment) => slotOf(garment) === 'outerwear')).toBe(false);
    }
    const rain = ask('what do I wear in the rain', { weather: null });
    expect(rain.reply).toMatch(/rainy/);
    expect(rain.outfits.some((outfit) => outfit.itemIds.includes(idOf('Navy rain shell')))).toBe(true);
  });

  it('builds outfits around a named piece, with an occasion that suits it', () => {
    const result = ask('How do I style my olive jacket?');
    expect(result.reply).toMatch(/^Three ways to wear your olive field jacket for an everyday look today\./);
    expect(result.outfits).toHaveLength(3);
    for (const outfit of result.outfits) expect(outfit.itemIds).toContain(idOf('Olive field jacket'));
    expectWellFormed(result);

    const formal = ask('what goes with my black oxfords');
    for (const outfit of formal.outfits) expect(outfit.itemIds).toContain(idOf('Black oxfords'));
    expect(formal.reply).toMatch(/your black oxfords for (work|a formal occasion)/);
  });

  it('builds one outfit around each piece when several match, and around a colour', () => {
    const jeans = ask('what goes with my jeans?');
    expect(jeans.outfits).toHaveLength(2);
    expect(jeans.outfits.some((outfit) => outfit.itemIds.includes(idOf('Dark indigo jeans')))).toBe(true);
    expect(jeans.outfits.some((outfit) => outfit.itemIds.includes(idOf('Light wash jeans')))).toBe(true);

    const olive = ask('I want to wear something olive', { weather: makeWeather(18) });
    expect(olive.reply).toMatch(/ways to wear olive/);
    expect(olive.outfits.length).toBeGreaterThan(0);
    for (const outfit of olive.outfits) {
      expect(
        outfit.itemIds.some((id) => id === idOf('Olive field jacket') || id === idOf('Olive polo')),
      ).toBe(true);
    }
    expectWellFormed(jeans);
    expectWellFormed(olive);
  });

  it('writes a packing list sized to the trip, made of pieces that combine', () => {
    const result = ask('pack for 5 days');
    expect(result.reply).toMatch(/^Packing list for 5 days: \d+ pieces that mix and match\./);
    expect(result.reply).toMatch(/\nTops: /);
    expect(result.reply).toMatch(/\nBottoms: /);
    expect(result.reply).toMatch(/\nShoes: /);
    expect(result.reply).toMatch(/Add underwear and socks for 5 days\./);
    expect(result.outfits.length).toBeGreaterThan(0);
    // Every outfit shown is made only of packed pieces.
    for (const outfit of result.outfits) {
      for (const id of outfit.itemIds) expect(result.reply).toContain(byNameOrThrow(id).name);
    }
    expectWellFormed(result);

    const weekend = ask('packing for a hot long weekend', { weather: null });
    expect(weekend.reply).toMatch(/^Packing list for 3 days/);
    expect(weekend.reply).toMatch(/Going by what you said: hot\./);
    expect(weekend.reply).not.toMatch(/Outerwear:/);
    expect(weekend.reply).not.toMatch(/sweater|coat|puffer/i);

    const vague = ask('help me pack');
    expect(vague.reply).toMatch(/I assumed 3 days\. Tell me the number of days for a different length\./);
    const longer = ask('pack for two weeks');
    const tops = /\nTops: ([^\n]+)\./.exec(longer.reply)?.[1]?.split(', ') ?? [];
    const fewer = /\nTops: ([^\n]+)\./.exec(ask('pack for 2 days').reply)?.[1]?.split(', ') ?? [];
    expect(tops.length).toBeGreaterThan(fewer.length);
  });

  it('reports gaps from the wardrobe, or says there are none', () => {
    expect(ask('what am I missing?').reply).toMatch(
      /^No obvious gaps\. You have 10 tops, 7 bottoms, 6 outerwear, 5 shoes and 4 accessories/,
    );
    const thin = pick(
      wardrobe,
      'White crew tee',
      'Black crew tee',
      'Olive polo',
      'Light blue Oxford shirt',
      'Dark indigo jeans',
      'White leather sneakers',
    );
    const result = ask('what should I buy next', { garments: thin });
    expect(result.reply).toMatch(/things stand out/);
    expect(result.reply).toMatch(/1\. Only one pair of shoes/);
    expect(result.reply).toMatch(/No outerwear/);
    expect(result.outfits).toEqual([]);
    expectWellFormed(result);
    expect(ask('what is missing', { garments: [] }).reply).toMatch(/Your wardrobe is empty/);
  });

  it('answers wardrobe stats questions with real numbers and names', () => {
    expect(ask('how many shoes do I have').reply).toBe(
      'You have 5 pairs of shoes: White leather sneakers, Black running shoes, Brown suede chelsea boots, Brown penny loafers and Black oxfords.',
    );
    expect(ask('how many sweaters do I own?').reply).toBe(
      'You have 2 sweaters: Grey merino sweater and Cream cable-knit sweater.',
    );
    expect(ask('how many dresses do I have').reply).toBe('You have no dresses in your wardrobe.');
    // Ties keep wardrobe order, so the jeans and chinos come before the sneakers.
    expect(ask('what do I wear most').reply).toBe(
      'Your most worn: White crew tee (2 wears), Dark indigo jeans (1 wear) and Beige chinos (1 wear).',
    );
    expect(ask("what haven't I worn").reply).toMatch(/^Never worn \(28\): Black crew tee, .* and 23 more\./);
    expect(ask('what colours do I own').reply).toBe(
      'Your main colours: black (7), navy (6), white (3) and brown (3). 88% of your pieces are neutrals.',
    );
    expect(ask('how much is my wardrobe worth').reply).toMatch(/No prices are saved/);
    expect(ask('show me my stats').reply).toMatch(
      /^You have 32 pieces: 10 tops, 7 bottoms, 6 outerwear, 5 shoes and 4 accessories\. Most worn: White crew tee \(2 wears\)\. 2 outfits logged in the last 30 days\./,
    );
    for (const question of [
      'how many shoes do I have',
      'what do I wear most',
      "what haven't I worn",
      'stats',
    ])
      expectWellFormed(ask(question));
  });

  it('reports value and cost per wear when prices are saved', () => {
    const priced = wardrobe.map((garment) =>
      garment.name === 'White crew tee'
        ? { ...garment, price: 30 }
        : garment.name === 'Camel wool coat'
          ? { ...garment, price: 250 }
          : garment,
    );
    expect(ask('cost per wear', { garments: priced }).reply).toBe(
      'Your priced pieces add up to 280.00. Best value so far: White crew tee (15.00 per wear).',
    );
  });

  it('explains what is missing when no outfit can be built', () => {
    const result = ask('what should I wear today', {
      garments: pick(wardrobe, 'White crew tee', 'White leather sneakers'),
    });
    expect(result.reply).toBe("I can't build an outfit yet. Add at least one bottom or a one-piece.");
    expect(result.outfits).toEqual([]);
    expect(ask('what should I wear', { garments: [] }).reply).toMatch(/^I can't build an outfit yet\./);
    expect(ask('pack for 3 days', { garments: [] }).reply).toMatch(/^I can't build an outfit yet\./);
  });

  it('is deterministic, and a seed changes the picks but not the facts', () => {
    const first = ask('what should I wear today?');
    expect(ask('what should I wear today?')).toEqual(first);
    const options = {
      message: 'what should I wear today?',
      garments: wardrobe,
      profile: makeProfile(),
      weather: rainyWeather(12),
      wearLogs: logs,
      today: TODAY,
    };
    const seeded = ['a', 'b', 'c', 'd'].map((seed) =>
      localStylistReply({ ...options, seed })
        .outfits.map((outfit) => outfit.key)
        .join('/'),
    );
    expect(new Set(seeded).size).toBeGreaterThan(1);
    expect(localStylistReply({ ...options, seed: 'a' })).toEqual(
      localStylistReply({ ...options, seed: 'a' }),
    );
  });

  it('works without a profile and rejects a malformed day', () => {
    const result = localStylistReply({
      message: 'what should I wear',
      garments: wardrobe,
      profile: null,
      weather: null,
      wearLogs: [],
      today: TODAY,
    });
    expect(result.reply).toMatch(/^Three options for an everyday look today\./);
    expect(
      localStylistReply({
        message: 'hello',
        garments: wardrobe,
        profile: null,
        weather: null,
        wearLogs: [],
        today: TODAY,
      }).reply,
    ).toMatch(/^Hi\. /);
    expect(() =>
      localStylistReply({
        message: 'hi',
        garments: wardrobe,
        profile: null,
        weather: null,
        wearLogs: [],
        today: 'today',
      }),
    ).toThrow(RangeError);
  });
});

function byNameOrThrow(id: string): Garment {
  const garment = wardrobe.find((candidate) => candidate.id === id);
  if (!garment) throw new Error(`Unknown garment ${id}`);
  return garment;
}
