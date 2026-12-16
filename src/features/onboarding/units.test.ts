import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, DEFAULT_STYLE_PROFILE } from '@/shared/domain';

import { defaultUnitsForLocale, deviceLocale, isUntouchedProfile, regionOfLocale } from './units';

describe('regionOfLocale', () => {
  it('reads the region from the usual spellings', () => {
    expect(regionOfLocale('en-US')).toBe('US');
    expect(regionOfLocale('en_US')).toBe('US');
    expect(regionOfLocale('pt-br')).toBe('BR');
    expect(regionOfLocale('zh-Hant-TW')).toBe('TW');
    expect(regionOfLocale('es-419')).toBe('419');
  });

  it('is null when there is no region', () => {
    expect(regionOfLocale('en')).toBeNull();
    expect(regionOfLocale('zh-Hant')).toBeNull();
    expect(regionOfLocale('')).toBeNull();
    expect(regionOfLocale(null)).toBeNull();
    expect(regionOfLocale(undefined)).toBeNull();
  });
});

describe('defaultUnitsForLocale', () => {
  it('is Fahrenheit in the United States and Celsius elsewhere', () => {
    expect(defaultUnitsForLocale('en-US')).toBe('imperial');
    expect(defaultUnitsForLocale('es-US')).toBe('imperial');
    expect(defaultUnitsForLocale('en-GB')).toBe('metric');
    expect(defaultUnitsForLocale('en-CA')).toBe('metric');
    expect(defaultUnitsForLocale('de-DE')).toBe('metric');
    expect(defaultUnitsForLocale('ja-JP')).toBe('metric');
  });

  it('falls back to Celsius when the region is unknown', () => {
    expect(defaultUnitsForLocale('en')).toBe('metric');
    expect(defaultUnitsForLocale(null)).toBe('metric');
    expect(defaultUnitsForLocale('not a locale')).toBe('metric');
  });
});

describe('deviceLocale', () => {
  it('returns a tag or null, and never throws', () => {
    const locale = deviceLocale();
    expect(locale === null || typeof locale === 'string').toBe(true);
  });
});

describe('isUntouchedProfile', () => {
  it('is true for a fresh install', () => {
    expect(isUntouchedProfile(DEFAULT_STYLE_PROFILE, DEFAULT_SETTINGS)).toBe(true);
    expect(isUntouchedProfile({ ...DEFAULT_STYLE_PROFILE }, { ...DEFAULT_SETTINGS })).toBe(true);
  });

  it('is false once anything was answered', () => {
    expect(isUntouchedProfile({ ...DEFAULT_STYLE_PROFILE, vibes: ['minimal'] }, DEFAULT_SETTINGS)).toBe(
      false,
    );
    expect(isUntouchedProfile(DEFAULT_STYLE_PROFILE, { ...DEFAULT_SETTINGS, units: 'imperial' })).toBe(false);
    expect(
      isUntouchedProfile(DEFAULT_STYLE_PROFILE, {
        ...DEFAULT_SETTINGS,
        location: { mode: 'manual', name: 'Oslo', latitude: 59.91, longitude: 10.75 },
      }),
    ).toBe(false);
    expect(isUntouchedProfile(DEFAULT_STYLE_PROFILE, { ...DEFAULT_SETTINGS, aiConsent: true })).toBe(false);
  });
});
