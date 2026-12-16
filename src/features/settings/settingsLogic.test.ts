import { describe, expect, it } from 'vitest';

import { demoWardrobe } from '@/engine/testFixtures';
import { DEFAULT_SETTINGS, DEFAULT_STYLE_PROFILE, SCHEMA_VERSION } from '@/shared/domain';
import type { Backup } from '@/shared/domain';

import {
  countData,
  countLines,
  describeServer,
  ERASE_WORD,
  eraseSummary,
  formatReminderTime,
  isEraseConfirmed,
  joinCounts,
  padTime,
  reminderNote,
  replaceWarning,
  restoredMessage,
  serverHost,
  summarizeBackup,
} from './settingsLogic';
import type { ServerStatus } from './settingsLogic';

const backup = (patch: Partial<Backup> = {}): Backup => ({
  app: 'stock',
  schemaVersion: SCHEMA_VERSION,
  exportedAt: '2026-12-15T08:30:00.000Z',
  garments: [],
  outfits: [],
  wearLogs: [],
  plans: [],
  profile: DEFAULT_STYLE_PROFILE,
  settings: DEFAULT_SETTINGS,
  ...patch,
});

describe('the reminder', () => {
  it('writes the time on the 24-hour clock', () => {
    expect(formatReminderTime(7, 5)).toBe('07:05');
    expect(formatReminderTime(23, 55)).toBe('23:55');
    expect(padTime(0)).toBe('00');
  });

  it('has nothing to add when a reminder can be scheduled', () => {
    expect(reminderNote(true, null, false)).toBeNull();
    expect(reminderNote(false, null, false)).toBeNull();
  });

  it('says a browser cannot do it, whatever else is true', () => {
    const note = reminderNote(false, null, true);
    expect(note).toMatchObject({ tone: 'info', offerSystemSettings: false });
    expect(note?.message).toMatch(/browser/);
    expect(reminderNote(true, 'denied', true)?.tone).toBe('info');
  });

  it('points at the system settings when notifications were refused', () => {
    const on = reminderNote(true, 'denied', false);
    expect(on).toMatchObject({ tone: 'warning', offerSystemSettings: true });
    expect(on?.message).toMatch(/is on but cannot show/);
    expect(reminderNote(false, 'denied', false)?.message).toMatch(/then turn the reminder on/);
  });

  it('is plain about a device that cannot schedule one', () => {
    expect(reminderNote(false, 'unsupported', false)).toMatchObject({
      tone: 'warning',
      offerSystemSettings: false,
    });
  });
});

describe('the AI server', () => {
  it('has words for every status', () => {
    const statuses: ServerStatus[] = ['unconfigured', 'unknown', 'ok', 'no_ai', 'unreachable'];
    for (const status of statuses) {
      const description = describeServer(status);
      expect(description.state.length).toBeGreaterThan(0);
      expect(description.message.length).toBeGreaterThan(0);
    }
  });

  it('offers a re-check only when there is a server to ask', () => {
    expect(describeServer('unconfigured').canCheck).toBe(false);
    expect(describeServer('unreachable').canCheck).toBe(true);
    expect(describeServer('no_ai').canCheck).toBe(true);
    expect(describeServer('ok').canCheck).toBe(true);
  });

  it('does not call a server without a model ready', () => {
    expect(describeServer('ok').tone).toBe('success');
    expect(describeServer('no_ai').tone).toBe('warning');
    expect(describeServer('no_ai').message).toMatch(/cannot run/);
    expect(describeServer('unreachable').tone).toBe('danger');
  });

  it('shows the host of the address and nothing else', () => {
    expect(serverHost('https://stylist.example.com/api')).toBe('stylist.example.com');
    expect(serverHost('http://127.0.0.1:8787')).toBe('127.0.0.1:8787');
    expect(serverHost('  ')).toBe('');
    expect(serverHost('stylist.local')).toBe('stylist.local');
  });
});

describe('backups', () => {
  const garments = demoWardrobe();

  it('counts what a file holds and when it was exported', () => {
    const summary = summarizeBackup(
      backup({
        garments: garments
          .slice(0, 3)
          .map((garment, index) => (index === 0 ? { ...garment, imageRef: 'stock-idb:a' } : garment)),
        profile: { ...DEFAULT_STYLE_PROFILE, displayName: 'Sam' },
      }),
    );
    expect(summary.counts).toEqual({ pieces: 3, outfits: 0, wears: 0, plans: 0 });
    expect(summary.lines).toEqual(['3 pieces']);
    expect(summary.exportedOn).toBe('Tuesday 15 December 2026');
    expect(summary.name).toBe('Sam');
    expect(summary.photoCount).toBe(1);
    expect(summary.isEmpty).toBe(false);
  });

  it('knows an empty backup, and one without a readable date', () => {
    const summary = summarizeBackup(backup({ exportedAt: 'some time ago' }));
    expect(summary.isEmpty).toBe(true);
    expect(summary.lines).toEqual([]);
    expect(summary.exportedOn).toBeNull();
    expect(summary.name).toBeNull();
  });

  it('writes one line per kind of record that is there', () => {
    expect(countLines({ pieces: 1, outfits: 1, wears: 1, plans: 1 })).toEqual([
      '1 piece',
      '1 saved outfit',
      '1 logged wear',
      '1 planned day',
    ]);
    expect(countLines({ pieces: 32, outfits: 0, wears: 12, plans: 0 })).toEqual([
      '32 pieces',
      '12 logged wears',
    ]);
    expect(countData({ garments: [1, 2], outfits: [1], wearLogs: [], plans: [1, 2, 3] })).toEqual({
      pieces: 2,
      outfits: 1,
      wears: 0,
      plans: 3,
    });
  });

  it('joins counts the way a sentence does', () => {
    expect(joinCounts([])).toBe('');
    expect(joinCounts(['32 pieces'])).toBe('32 pieces');
    expect(joinCounts(['32 pieces', '4 saved outfits', '3 planned days'])).toBe(
      '32 pieces, 4 saved outfits and 3 planned days',
    );
  });

  it('says exactly what importing would overwrite', () => {
    expect(replaceWarning({ pieces: 32, outfits: 4, wears: 12, plans: 3 })).toBe(
      'It replaces what is on this device now: 32 pieces, 4 saved outfits, 12 logged wears and 3 planned days, with your profile and settings. This cannot be undone.',
    );
    expect(replaceWarning({ pieces: 0, outfits: 0, wears: 0, plans: 0 })).toMatch(/nothing is lost/);
  });

  it('reports what was restored, and what was left out', () => {
    const summary = summarizeBackup(backup({ garments: garments.slice(0, 2) }));
    expect(restoredMessage(summary, 0)).toBe('Backup restored: 2 pieces');
    expect(restoredMessage(summary, 1)).toBe(
      'Backup restored: 2 pieces. 1 record could not be read and was left out',
    );
    expect(restoredMessage(summary, 3)).toBe(
      'Backup restored: 2 pieces. 3 records could not be read and were left out',
    );
    expect(restoredMessage(summarizeBackup(backup()), 0)).toBe('Backup restored');
  });
});

describe('erase everything', () => {
  it('needs the word, in any case, with nothing else typed', () => {
    expect(isEraseConfirmed(ERASE_WORD)).toBe(true);
    expect(isEraseConfirmed('  ERASE ')).toBe(true);
    expect(isEraseConfirmed('Erase')).toBe(true);
    expect(isEraseConfirmed('')).toBe(false);
    expect(isEraseConfirmed('eras')).toBe(false);
    expect(isEraseConfirmed('erase everything')).toBe(false);
    expect(isEraseConfirmed('delete')).toBe(false);
  });

  it('spells out what goes, including the conversation', () => {
    const text = eraseSummary({ pieces: 32, outfits: 4, wears: 12, plans: 3 }, 6);
    expect(text).toMatch(
      /^This removes 32 pieces, 4 saved outfits, 12 logged wears, 3 planned days and 6 stylist messages, every photo/,
    );
    expect(text).toMatch(/There is no undo\.$/);
  });

  it('still makes sense with nothing stored', () => {
    expect(eraseSummary({ pieces: 0, outfits: 0, wears: 0, plans: 0 }, 0)).toMatch(
      /^This removes every photo, your profile/,
    );
  });
});
