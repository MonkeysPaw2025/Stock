/**
 * What went wrong while picking or processing a photo, in words for the user, and what helps.
 * Pure: `./usePhotoPicker` uses it.
 */
import { isImageError } from '@/services/images.types';
import type { ImageErrorCode } from '@/services/images.types';

/** Where a photo comes from. */
export type PhotoSource = 'camera' | 'library';

/**
 * What helps with a problem:
 * - `ask_again`: run the same pick again; the system permission prompt can still appear.
 * - `open_settings`: access was refused for good; only the system settings can change it.
 * - `retry`: run the same step again.
 * - `choose_another`: this photo will not work; pick a different one.
 */
export type PhotoFix = 'ask_again' | 'open_settings' | 'retry' | 'choose_another';

/** A photo problem, ready to show. */
export interface PhotoProblem {
  code: ImageErrorCode | 'unknown';
  /** A few words. */
  title: string;
  /** One or two short sentences. */
  message: string;
  fix: PhotoFix;
  /** The label of the button that applies the fix. */
  fixLabel: string;
  /** Which source was being used, when it was a pick. */
  source: PhotoSource | null;
}

/** Options for {@link describeImageError}. */
export interface DescribeImageErrorOptions {
  /** What was being used when it failed. `null` for processing a photo that was already picked. */
  source: PhotoSource | null;
  /** Whether the app can open the system settings (true on iOS and Android, false on the web). */
  canOpenSettings: boolean;
}

/**
 * Turns whatever the image service threw into a {@link PhotoProblem}.
 *
 * A denied permission has two shapes. While the system can still ask (`canAskAgain`), the fix is
 * to try again and answer the prompt. Once it cannot, the fix is the system settings; on the
 * web, where the app cannot open them, the message says where to look and the fix is to try
 * again afterwards.
 */
export function describeImageError(error: unknown, options: DescribeImageErrorOptions): PhotoProblem {
  const { source, canOpenSettings } = options;
  const thing = source === 'camera' ? 'camera' : 'photo library';
  const Thing = source === 'camera' ? 'Camera' : 'Photo';

  if (!isImageError(error)) {
    return {
      code: 'unknown',
      title: 'That did not work',
      message: 'Something went wrong with the photo. Try again.',
      fix: 'retry',
      fixLabel: 'Try again',
      source,
    };
  }

  switch (error.code) {
    case 'permission_denied':
      if (error.canAskAgain) {
        return {
          code: error.code,
          title: `${Thing} access is needed`,
          message: `Allow access to the ${thing} when asked. Photos stay on this device unless you choose to send one.`,
          fix: 'ask_again',
          fixLabel: 'Try again',
          source,
        };
      }
      return canOpenSettings
        ? {
            code: error.code,
            title: `${Thing} access is off`,
            message: `Turn on ${thing} access for this app in the system settings, then come back.`,
            fix: 'open_settings',
            fixLabel: 'Open settings',
            source,
          }
        : {
            code: error.code,
            title: `${Thing} access is blocked`,
            message: `Allow the ${thing} for this site in your browser's settings, then try again.`,
            fix: 'retry',
            fixLabel: 'Try again',
            source,
          };
    case 'unavailable':
      return {
        code: error.code,
        title: source === 'camera' ? 'The camera is not available' : 'Photos could not be opened',
        message:
          source === 'camera'
            ? 'This device has no camera the app can use right now. Choose a photo from the library instead.'
            : 'The photo library could not be opened. Try again.',
        fix: 'retry',
        fixLabel: 'Try again',
        source,
      };
    case 'processing_failed':
      return {
        code: error.code,
        title: 'That photo could not be read',
        message: 'The file may be damaged or in a format the app cannot open. Choose a different photo.',
        fix: 'choose_another',
        fixLabel: 'Choose another',
        source,
      };
    case 'too_large':
      return {
        code: error.code,
        title: 'That photo is too large',
        message: 'It is still too big to send after shrinking. Choose a different photo.',
        fix: 'choose_another',
        fixLabel: 'Choose another',
        source,
      };
    case 'storage_failed':
      return {
        code: error.code,
        title: 'The photo could not be saved',
        message: 'This device may be out of space. Free some up and try again.',
        fix: 'retry',
        fixLabel: 'Try again',
        source,
      };
  }
}
