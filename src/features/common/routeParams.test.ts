import { describe, expect, it } from 'vitest';

import { routes } from '@/routes';
import { OCCASIONS } from '@/shared/taxonomy';

import {
  BACK_FALLBACKS,
  backFallbackFor,
  COLOR_ANALYSIS_MODES,
  GARMENT_NEW_SOURCES,
  isRouteName,
  MAX_PROMPT_PARAM_LENGTH,
  parseRouteParams,
  PAYWALL_REASONS,
  readDay,
  readId,
  readOccasion,
  readOneOf,
  readText,
  ROUTE_PARAM_PARSERS,
  SETTINGS_SECTIONS,
  WARDROBE_TABS,
} from './routeParams';
import type { RawRouteParams, RouteName } from './routeParams';

/** Dynamic routes: the pattern of the route file, so a written path can be read back like the router does. */
const DYNAMIC: Partial<Record<RouteName, RegExp>> = {
  garment: /^\/garment\/(?<id>[^/?]+)$/,
  outfit: /^\/outfit\/(?<id>[^/?]+)$/,
};

/** What expo-router would hand a screen for an href written by `routes`: query params plus path params, decoded. */
function rawParamsOf(route: RouteName, href: unknown): RawRouteParams {
  if (typeof href !== 'string') throw new Error(`routes.${route} should return a string href`);
  const [path = '', query = ''] = href.split('?');
  const raw: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(query)) raw[key] = value;
  const groups = DYNAMIC[route]?.exec(path)?.groups;
  if (groups) for (const [key, value] of Object.entries(groups)) raw[key] = decodeURIComponent(value);
  return raw;
}

describe('single value readers', () => {
  it('reads text, trimmed, first of a repeated key', () => {
    expect(readText('  hello ')).toBe('hello');
    expect(readText(['first', 'second'])).toBe('first');
    expect(readText('')).toBeNull();
    expect(readText('   ')).toBeNull();
    expect(readText(undefined)).toBeNull();
    expect(readText([])).toBeNull();
  });

  it('reads ids up to the schema length', () => {
    expect(readId('abc-123')).toBe('abc-123');
    expect(readId('x'.repeat(64))).toBe('x'.repeat(64));
    expect(readId('x'.repeat(65))).toBeNull();
    expect(readId(undefined)).toBeNull();
  });

  it('reads only real days', () => {
    expect(readDay('2026-12-18')).toBe('2026-12-18');
    expect(readDay('2028-02-29')).toBe('2028-02-29');
    expect(readDay('2026-02-30')).toBeNull();
    expect(readDay('2026-13-01')).toBeNull();
    expect(readDay('18-12-2026')).toBeNull();
    expect(readDay('tomorrow')).toBeNull();
    expect(readDay('2026-12-18T10:00:00Z')).toBeNull();
    expect(readDay(undefined)).toBeNull();
  });

  it('reads only known values', () => {
    expect(readOneOf('outfits', WARDROBE_TABS)).toBe('outfits');
    expect(readOneOf('Outfits', WARDROBE_TABS)).toBeNull();
    expect(readOneOf('shoes', WARDROBE_TABS)).toBeNull();
    expect(readOccasion('smart_casual')).toBe('smart_casual');
    expect(readOccasion('brunch')).toBeNull();
    expect(readOccasion('constructor')).toBeNull();
  });
});

describe('every route round-trips: what routes writes, the parser reads', () => {
  it('has a parser and a back fallback for every route', () => {
    const names = Object.keys(routes).sort();
    expect(Object.keys(ROUTE_PARAM_PARSERS).sort()).toEqual(names);
    expect(Object.keys(BACK_FALLBACKS).sort()).toEqual(names);
  });

  it('routes without params read as empty', () => {
    for (const route of ['today', 'profile', 'onboarding', 'shop', 'insights'] as const) {
      expect(parseRouteParams(route, rawParamsOf(route, routes[route]()))).toEqual({});
      expect(parseRouteParams(route, { stray: 'value' })).toEqual({});
    }
  });

  it('wardrobe', () => {
    for (const tab of WARDROBE_TABS) {
      expect(parseRouteParams('wardrobe', rawParamsOf('wardrobe', routes.wardrobe(tab)))).toEqual({ tab });
    }
    expect(parseRouteParams('wardrobe', rawParamsOf('wardrobe', routes.wardrobe()))).toEqual({ tab: null });
  });

  it('stylist', () => {
    const prompt = 'What goes with my navy blazer & brown boots? 100%';
    expect(parseRouteParams('stylist', rawParamsOf('stylist', routes.stylist(prompt)))).toEqual({ prompt });
    expect(parseRouteParams('stylist', rawParamsOf('stylist', routes.stylist()))).toEqual({ prompt: null });
    expect(parseRouteParams('stylist', { prompt: 'x'.repeat(2000) }).prompt).toHaveLength(
      MAX_PROMPT_PARAM_LENGTH,
    );
  });

  it('planner', () => {
    expect(parseRouteParams('planner', rawParamsOf('planner', routes.planner('2026-12-18')))).toEqual({
      date: '2026-12-18',
    });
    expect(parseRouteParams('planner', rawParamsOf('planner', routes.planner()))).toEqual({ date: null });
    expect(parseRouteParams('planner', { date: '2026-02-31' })).toEqual({ date: null });
  });

  it('garmentNew', () => {
    for (const source of GARMENT_NEW_SOURCES) {
      expect(parseRouteParams('garmentNew', rawParamsOf('garmentNew', routes.garmentNew(source)))).toEqual({
        source,
      });
    }
    expect(parseRouteParams('garmentNew', rawParamsOf('garmentNew', routes.garmentNew()))).toEqual({
      source: null,
    });
    expect(parseRouteParams('garmentNew', { source: 'scanner' })).toEqual({ source: null });
  });

  it('garment and outfit, including ids that need encoding', () => {
    for (const id of ['g-1', 'id with spaces', 'a/b?c=d&e', 'ünïcode']) {
      expect(parseRouteParams('garment', rawParamsOf('garment', routes.garment(id)))).toEqual({ id });
      expect(parseRouteParams('outfit', rawParamsOf('outfit', routes.outfit(id)))).toEqual({ id });
    }
    expect(parseRouteParams('garment', {})).toEqual({ id: null });
    expect(parseRouteParams('outfit', { id: ['first', 'second'] })).toEqual({ id: 'first' });
  });

  it('outfitGenerate', () => {
    for (const occasion of OCCASIONS) {
      const params = { occasion, mustInclude: 'g-42', date: '2026-12-19' };
      expect(
        parseRouteParams('outfitGenerate', rawParamsOf('outfitGenerate', routes.outfitGenerate(params))),
      ).toEqual(params);
    }
    expect(
      parseRouteParams('outfitGenerate', rawParamsOf('outfitGenerate', routes.outfitGenerate())),
    ).toEqual({
      occasion: null,
      mustInclude: null,
      date: null,
    });
    // One bad value does not spoil the others.
    expect(
      parseRouteParams('outfitGenerate', { occasion: 'brunch', mustInclude: 'g-1', date: 'soon' }),
    ).toEqual({
      occasion: null,
      mustInclude: 'g-1',
      date: null,
    });
  });

  it('outfitBuilder', () => {
    const params = { id: 'o-7', date: '2026-12-20' };
    expect(
      parseRouteParams('outfitBuilder', rawParamsOf('outfitBuilder', routes.outfitBuilder(params))),
    ).toEqual({
      ...params,
      items: [],
    });
    expect(parseRouteParams('outfitBuilder', rawParamsOf('outfitBuilder', routes.outfitBuilder()))).toEqual({
      id: null,
      date: null,
      items: [],
    });
  });

  it('outfitBuilder carries a set of pieces to start from', () => {
    const items = ['g-navy-blazer', 'g-white-tee', 'a b'];
    const href = routes.outfitBuilder({ items, date: '2026-12-20' });
    expect(parseRouteParams('outfitBuilder', rawParamsOf('outfitBuilder', href))).toEqual({
      id: null,
      date: '2026-12-20',
      items,
    });
    // An empty list writes no param at all.
    expect(String(routes.outfitBuilder({ items: [] }))).toBe('/outfit/builder');
    // Blanks and repeats are dropped, and a list longer than an outfit can be is cut.
    expect(parseRouteParams('outfitBuilder', { items: 'a,,b, a ,' }).items).toEqual(['a', 'b']);
    const many = Array.from({ length: 30 }, (_, index) => `g-${index}`).join(',');
    expect(parseRouteParams('outfitBuilder', { items: many }).items).toHaveLength(12);
    expect(parseRouteParams('outfitBuilder', { items: ['a,b', 'c'] }).items).toEqual(['a', 'b']);
  });

  it('outfitCheck and battle', () => {
    expect(
      parseRouteParams('outfitCheck', rawParamsOf('outfitCheck', routes.outfitCheck({ outfitId: 'o-1' }))),
    ).toEqual({ outfitId: 'o-1' });
    expect(parseRouteParams('outfitCheck', rawParamsOf('outfitCheck', routes.outfitCheck()))).toEqual({
      outfitId: null,
    });
    expect(parseRouteParams('battle', rawParamsOf('battle', routes.battle({ a: 'o-1', b: 'o-2' })))).toEqual({
      a: 'o-1',
      b: 'o-2',
    });
    expect(parseRouteParams('battle', rawParamsOf('battle', routes.battle({ b: 'o-2' })))).toEqual({
      a: null,
      b: 'o-2',
    });
  });

  it('colorAnalysis, settings and paywall', () => {
    for (const mode of COLOR_ANALYSIS_MODES) {
      expect(
        parseRouteParams('colorAnalysis', rawParamsOf('colorAnalysis', routes.colorAnalysis(mode))),
      ).toEqual({
        mode,
      });
    }
    for (const section of SETTINGS_SECTIONS) {
      expect(parseRouteParams('settings', rawParamsOf('settings', routes.settings(section)))).toEqual({
        section,
      });
    }
    for (const reason of PAYWALL_REASONS) {
      expect(parseRouteParams('paywall', rawParamsOf('paywall', routes.paywall(reason)))).toEqual({ reason });
    }
    expect(parseRouteParams('colorAnalysis', rawParamsOf('colorAnalysis', routes.colorAnalysis()))).toEqual({
      mode: null,
    });
    expect(parseRouteParams('settings', { section: 'billing' })).toEqual({ section: null });
    expect(parseRouteParams('paywall', { reason: '' })).toEqual({ reason: null });
  });
});

describe('back fallbacks', () => {
  it('lead to a tab', () => {
    const tabs = [routes.today(), routes.wardrobe(), routes.stylist(), routes.planner(), routes.profile()];
    for (const name of Object.keys(BACK_FALLBACKS) as RouteName[]) {
      const href = backFallbackFor(name);
      const path = String(href).split('?')[0];
      expect(tabs.map(String)).toContain(path);
    }
  });

  it('send a garment to the pieces and an outfit to the outfits', () => {
    expect(backFallbackFor('garment')).toBe(routes.wardrobe('pieces'));
    expect(backFallbackFor('outfit')).toBe(routes.wardrobe('outfits'));
    expect(backFallbackFor('settings')).toBe(routes.profile());
  });

  it('tells route names from paths', () => {
    expect(isRouteName('garment')).toBe(true);
    expect(isRouteName('/garment/1')).toBe(false);
    expect(isRouteName('toString')).toBe(false);
    expect(isRouteName(undefined)).toBe(false);
  });
});
