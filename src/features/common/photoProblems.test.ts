import { describe, expect, it } from 'vitest';

import { ImageError } from '@/services/images.types';
import type { ImageErrorCode } from '@/services/images.types';

import { describeImageError } from './photoProblems';

const native = { source: 'camera' as const, canOpenSettings: true };
const web = { source: 'camera' as const, canOpenSettings: false };

describe('describeImageError', () => {
  it('asks again while the system can still prompt', () => {
    const problem = describeImageError(
      new ImageError('permission_denied', 'x', { canAskAgain: true }),
      native,
    );
    expect(problem).toMatchObject({
      code: 'permission_denied',
      fix: 'ask_again',
      fixLabel: 'Try again',
      source: 'camera',
    });
    expect(problem.title).toBe('Camera access is needed');
  });

  it('sends the user to the system settings once it cannot', () => {
    const problem = describeImageError(
      new ImageError('permission_denied', 'x', { canAskAgain: false }),
      native,
    );
    expect(problem).toMatchObject({ fix: 'open_settings', fixLabel: 'Open settings' });
    expect(problem.title).toBe('Camera access is off');
  });

  it('explains where to look on the web, where settings cannot be opened', () => {
    const problem = describeImageError(new ImageError('permission_denied', 'x', { canAskAgain: false }), web);
    expect(problem.fix).toBe('retry');
    expect(problem.message).toContain("browser's settings");
  });

  it('names the library when that was the source', () => {
    const problem = describeImageError(new ImageError('permission_denied', 'x', { canAskAgain: false }), {
      source: 'library',
      canOpenSettings: true,
    });
    expect(problem.title).toBe('Photo access is off');
    expect(problem.message).toContain('photo library');
    expect(
      describeImageError(new ImageError('unavailable', 'x'), { source: 'library', canOpenSettings: true })
        .title,
    ).toBe('Photos could not be opened');
  });

  it('asks for a different photo when this one is the problem', () => {
    for (const code of ['processing_failed', 'too_large'] satisfies ImageErrorCode[]) {
      expect(
        describeImageError(new ImageError(code, 'x'), { source: null, canOpenSettings: true }),
      ).toMatchObject({
        code,
        fix: 'choose_another',
        source: null,
      });
    }
  });

  it('offers a plain retry for the rest', () => {
    expect(describeImageError(new ImageError('unavailable', 'x'), native)).toMatchObject({ fix: 'retry' });
    expect(describeImageError(new ImageError('storage_failed', 'x'), native)).toMatchObject({ fix: 'retry' });
    expect(describeImageError(new Error('boom'), native)).toMatchObject({ code: 'unknown', fix: 'retry' });
    expect(describeImageError(undefined, native)).toMatchObject({ code: 'unknown' });
  });

  it('follows the copy rules for every code', () => {
    const codes: ImageErrorCode[] = [
      'permission_denied',
      'unavailable',
      'processing_failed',
      'too_large',
      'storage_failed',
    ];
    for (const code of codes) {
      for (const canAskAgain of [true, false]) {
        for (const options of [
          native,
          web,
          { source: 'library' as const, canOpenSettings: true },
          { source: null, canOpenSettings: false },
        ]) {
          const problem = describeImageError(new ImageError(code, 'x', { canAskAgain }), options);
          const text = `${problem.title} ${problem.message} ${problem.fixLabel}`;
          expect(text).not.toContain('!');
          expect(problem.title.length).toBeGreaterThan(8);
          expect(problem.message.length).toBeGreaterThan(20);
        }
      }
    }
  });
});
