import { describe, expect, it } from 'vitest';

import { SCHEMA_VERSION } from '@/shared/domain';

import {
  CHAT_MIGRATIONS,
  migrateBackupDocument,
  PROFILE_MIGRATIONS,
  runMigrations,
  WARDROBE_MIGRATIONS,
} from './migrations';
import type { MigrationTable } from './migrations';

const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** A made-up history: v1 -> v2 renames `items` to `garments`, v3 -> v4 adds a flag to each. */
const TABLE: MigrationTable = {
  1: ({ items, ...rest }) => ({ ...rest, garments: asList(items) }),
  3: (state) => ({
    ...state,
    garments: asList(state.garments).map((garment) =>
      typeof garment === 'object' && garment !== null ? { ...garment, archived: false } : garment,
    ),
  }),
};

describe('runMigrations', () => {
  it('runs every step from the stored version to the target, in order, skipping gaps', () => {
    const migrated = runMigrations({ items: [{ id: 'a' }, 'junk'], keep: true }, 1, TABLE, 4);
    expect(migrated).toEqual({ keep: true, garments: [{ id: 'a', archived: false }, 'junk'] });
  });

  it('starts part-way for a blob that is already part-way', () => {
    expect(runMigrations({ garments: [{ id: 'a' }] }, 3, TABLE, 4)).toEqual({
      garments: [{ id: 'a', archived: false }],
    });
    expect(runMigrations({ items: [] }, 2, TABLE, 3)).toEqual({ items: [] });
  });

  it('does not mutate its input', () => {
    const stored = { items: [{ id: 'a' }] };
    runMigrations(stored, 1, TABLE, 4);
    expect(stored).toEqual({ items: [{ id: 'a' }] });
  });

  it('leaves a current or newer blob alone', () => {
    const state = { garments: [] };
    expect(runMigrations(state, 4, TABLE, 4)).toBe(state);
    expect(runMigrations(state, 9, TABLE, 4)).toBe(state);
  });

  it('treats versions below the first known one as the start of history', () => {
    expect(runMigrations({ items: [1] }, 0, TABLE, 2)).toEqual({ garments: [1] });
    expect(runMigrations({ items: [1] }, -3, TABLE, 2)).toEqual({ garments: [1] });
  });

  it('passes through anything that is not a state object', () => {
    for (const value of [undefined, null, 'text', 7, [1, 2]])
      expect(runMigrations(value, 1, TABLE, 4)).toBe(value);
    const state = { items: [] };
    expect(runMigrations(state, Number.NaN, TABLE, 4)).toBe(state);
    expect(runMigrations(state, 1.5, TABLE, 4)).toBe(state);
  });

  it('stops at the last good state when a step throws or returns nonsense', () => {
    const broken: MigrationTable = {
      1: (state) => ({ ...state, stepOne: true }),
      2: () => {
        throw new Error('bad step');
      },
      3: (state) => ({ ...state, stepThree: true }),
    };
    expect(runMigrations({ a: 1 }, 1, broken, 4)).toEqual({ a: 1, stepOne: true });

    const nonsense: MigrationTable = { 1: () => [] as unknown as Record<string, unknown> };
    expect(runMigrations({ a: 1 }, 1, nonsense, 2)).toEqual({ a: 1 });
  });
});

describe('the real tables', () => {
  it('have a step only for versions that exist', () => {
    for (const table of [WARDROBE_MIGRATIONS, PROFILE_MIGRATIONS, CHAT_MIGRATIONS]) {
      for (const from of Object.keys(table).map(Number)) {
        expect(Number.isInteger(from)).toBe(true);
        expect(from).toBeGreaterThanOrEqual(1);
        expect(from).toBeLessThan(SCHEMA_VERSION);
      }
    }
  });

  it('leave a current-version blob and backup untouched', () => {
    const blob = { garments: [], outfits: [], wearLogs: [], plans: [] };
    expect(runMigrations(blob, SCHEMA_VERSION, WARDROBE_MIGRATIONS)).toBe(blob);
    const document = { app: 'stock', schemaVersion: SCHEMA_VERSION, garments: [] };
    expect(migrateBackupDocument(document, SCHEMA_VERSION)).toBe(document);
  });
});
