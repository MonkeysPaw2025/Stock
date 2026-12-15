import { describe, expect, it } from 'vitest';

import { DEMO_GARMENTS } from '@/shared/demo';
import { BackupSchema, DEFAULT_SETTINGS, DEFAULT_STYLE_PROFILE, SCHEMA_VERSION } from '@/shared/domain';
import type { Garment, Outfit, PlanEntry, WearLog } from '@/shared/domain';

import { backupFileName, buildBackup, MAX_BACKUP_LENGTH, parseBackup, serializeBackup } from './backup';
import type { BackupData, ParseBackupResult } from './backup';

const NOW = '2026-12-15T10:00:00.000Z';

const garments: Garment[] = DEMO_GARMENTS.slice(0, 4).map((attributes, index) => ({
  ...attributes,
  id: `g${index + 1}`,
  imageRef: index === 0 ? 'stock-file:abc123.jpg' : null,
  brand: index === 1 ? 'Acme' : null,
  price: index === 1 ? 49.5 : null,
  purchasedOn: index === 1 ? '2025-03-01' : null,
  notes: null,
  favorite: index === 2,
  inLaundry: false,
  archived: false,
  source: 'demo',
  createdAt: NOW,
  updatedAt: NOW,
}));

const outfits: Outfit[] = [
  {
    id: 'o1',
    name: 'Weekend',
    itemIds: ['g1', 'g2'],
    occasion: 'everyday',
    source: 'manual',
    rationale: null,
    favorite: false,
    createdAt: NOW,
    updatedAt: NOW,
  },
];
const wearLogs: WearLog[] = [
  {
    id: 'w1',
    date: '2026-12-14',
    itemIds: ['g1', 'g2'],
    outfitId: 'o1',
    occasion: null,
    rating: 4,
    note: null,
    createdAt: NOW,
  },
];
const plans: PlanEntry[] = [
  { id: 'p1', date: '2026-12-16', outfitId: 'o1', occasion: 'work', note: 'Offsite', createdAt: NOW },
];

const DATA: BackupData = {
  garments,
  outfits,
  wearLogs,
  plans,
  profile: { ...DEFAULT_STYLE_PROFILE, displayName: 'Sam', vibes: ['minimal'], likedColors: ['#1B2A49'] },
  settings: { ...DEFAULT_SETTINGS, units: 'imperial', themeMode: 'dark' },
};

function expectOk(result: ParseBackupResult): Extract<ParseBackupResult, { ok: true }> {
  if (!result.ok) throw new Error(`Expected a readable backup, got ${result.error.code}`);
  return result;
}

function expectError(result: ParseBackupResult): string {
  if (result.ok) throw new Error('Expected the backup to be rejected');
  expect(result.error.message.length).toBeGreaterThan(0);
  return result.error.code;
}

describe('buildBackup', () => {
  it('produces a document that satisfies the backup schema', () => {
    const backup = buildBackup(DATA, NOW);
    expect(BackupSchema.safeParse(backup).success).toBe(true);
    expect(backup).toMatchObject({ app: 'stock', schemaVersion: SCHEMA_VERSION, exportedAt: NOW });
  });

  it('does not alias the live arrays', () => {
    const backup = buildBackup(DATA, NOW);
    expect(backup.garments).not.toBe(DATA.garments);
    expect(backup.garments).toEqual(DATA.garments);
  });

  it('names the file after the export date', () => {
    expect(backupFileName(buildBackup(DATA, NOW))).toBe('stock-backup-2026-12-15.json');
    expect(backupFileName({ exportedAt: 'garbage' })).toBe('stock-backup-export.json');
  });
});

describe('parseBackup', () => {
  it('round-trips a backup exactly', () => {
    const backup = buildBackup(DATA, NOW);
    const result = expectOk(parseBackup(serializeBackup(backup)));
    expect(result.backup).toEqual(backup);
    expect(result.droppedRecords).toBe(0);
  });

  it('rejects text that is not JSON', () => {
    for (const text of ['', 'PK\u0003\u0004 not json', '{"app":"stock"', '<html></html>']) {
      expect(expectError(parseBackup(text))).toBe('not_json');
    }
  });

  it('rejects JSON that is not a Stock backup', () => {
    const backup = buildBackup(DATA, NOW);
    for (const document of [
      null,
      [],
      42,
      {},
      { ...backup, app: 'another-app' },
      { ...backup, schemaVersion: '1' },
      { ...backup, schemaVersion: 0 },
      { ...backup, schemaVersion: 1.5 },
      { name: 'package', version: '1.0.0', dependencies: {} },
    ]) {
      expect(expectError(parseBackup(JSON.stringify(document))), JSON.stringify(document).slice(0, 40)).toBe(
        'not_a_backup',
      );
    }
  });

  it('rejects a backup from a newer app version instead of guessing at its shape', () => {
    const newer = { ...buildBackup(DATA, NOW), schemaVersion: SCHEMA_VERSION + 1 };
    expect(expectError(parseBackup(JSON.stringify(newer)))).toBe('newer_version');
  });

  it('rejects a backup whose collections are not lists', () => {
    const broken = { ...buildBackup(DATA, NOW), garments: { g1: garments[0] } };
    expect(expectError(parseBackup(JSON.stringify(broken)))).toBe('invalid');
  });

  it('rejects an absurdly large file without parsing it', () => {
    expect(expectError(parseBackup(' '.repeat(MAX_BACKUP_LENGTH + 1)))).toBe('too_large');
  });

  it('keeps the valid records of a damaged backup and counts the rest', () => {
    const backup = buildBackup(DATA, NOW);
    const damaged = {
      ...backup,
      garments: [
        garments[0],
        { ...garments[1], formality: 9 },
        'junk',
        garments[2],
        { ...garments[3], colors: [] },
      ],
      outfits: [{ ...outfits[0], itemIds: [] }],
      wearLogs: [wearLogs[0], { ...wearLogs[0], id: 'w2', date: '14/12/2026' }],
      plans,
      settings: { ...backup.settings, units: 'kelvin' },
    };
    const result = expectOk(parseBackup(JSON.stringify(damaged)));
    expect(result.backup.garments.map((garment) => garment.id)).toEqual(['g1', 'g3']);
    expect(result.backup.outfits).toEqual([]);
    expect(result.backup.wearLogs.map((log) => log.id)).toEqual(['w1']);
    expect(result.backup.plans).toEqual(plans);
    expect(result.backup.settings).toEqual(DEFAULT_SETTINGS);
    expect(result.backup.profile).toEqual(DATA.profile);
    // 3 garments + 1 outfit + 1 wear log + the settings block.
    expect(result.droppedRecords).toBe(6);
    expect(BackupSchema.safeParse(result.backup).success).toBe(true);
  });

  it('fills in collections and blocks that are missing altogether', () => {
    const result = expectOk(
      parseBackup(JSON.stringify({ app: 'stock', schemaVersion: SCHEMA_VERSION, garments })),
    );
    expect(result.backup.garments).toHaveLength(garments.length);
    expect(result.backup.outfits).toEqual([]);
    expect(result.backup.profile).toEqual(DEFAULT_STYLE_PROFILE);
    expect(result.backup.settings).toEqual(DEFAULT_SETTINGS);
    expect(result.droppedRecords).toBe(0);
    expect(BackupSchema.safeParse(result.backup).success).toBe(true);
  });

  it('normalises colours on the way in', () => {
    const lower = {
      ...buildBackup(DATA, NOW),
      garments: [{ ...garments[0], colors: [{ hex: '#fafafa', name: 'White' }] }],
    };
    const result = expectOk(parseBackup(JSON.stringify(lower)));
    expect(result.backup.garments[0]?.colors[0]?.hex).toBe('#FAFAFA');
  });

  it('does not run the migration hook for a backup of the current version', () => {
    // No older schema exists yet, so the hook cannot run today; it must simply never be called.
    let called = false;
    const result = parseBackup(serializeBackup(buildBackup(DATA, NOW)), {
      migrate: () => {
        called = true;
        throw new Error('boom');
      },
    });
    expect(result.ok).toBe(true);
    expect(called).toBe(false);
  });
});
