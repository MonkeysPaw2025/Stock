/**
 * Getting a photo from the camera or the library, and preparing it for the server, with every
 * outcome handled: a photo, a cancel (which is not an error), a refused permission, and a photo
 * that cannot be processed.
 *
 *   const photos = usePhotoPicker();
 *   const [picked] = await photos.pick('library');        // [] on cancel or failure
 *   if (photos.problem) <PhotoProblemNotice photos={photos} />
 */
import { useEffect, useRef, useState } from 'react';
import { Linking, Platform } from 'react-native';

import { pickFromLibrary, prepareUpload, takePhoto } from '@/services';
import type { PickedImage, PreparedUpload, PrepareUploadOptions } from '@/services';

import { describeImageError } from './photoProblems';
import type { PhotoProblem, PhotoSource } from './photoProblems';

/** Options for one pick. */
export interface PickPhotoOptions {
  /** Library only: let the user choose several photos. */
  multiple?: boolean;
  /** Library only, with `multiple`: most photos returned. */
  limit?: number;
  /** Library only: called when more photos were chosen than `limit`, with how many were left out. */
  onLeftOut?: (count: number) => void;
}

/** What {@link usePhotoPicker} returns. */
export interface PhotoPicker {
  /** `picking` while the camera or library is open, `processing` while a photo is being prepared. */
  status: 'idle' | 'picking' | 'processing';
  /** Shorthand for `status !== 'idle'`. */
  busy: boolean;
  /** What went wrong last, or `null`. A cancel is never a problem. */
  problem: PhotoProblem | null;
  /**
   * Opens the camera or the library. Resolves with the photos (one for the camera), or an empty
   * list when the user cancelled or it failed; a failure is in `problem`. Never rejects.
   */
  pick: (source: PhotoSource, options?: PickPhotoOptions) => Promise<PickedImage[]>;
  /**
   * Shrinks a photo into an upload. Resolves `null` when it failed; the failure is in `problem`.
   * Never rejects.
   */
  prepare: (uri: string, options?: PrepareUploadOptions) => Promise<PreparedUpload | null>;
  /**
   * Applies the fix of the current problem: asks again, opens the system settings, or repeats
   * the last pick. For `choose_another` it only clears the problem: show the source sheet again.
   * Resolves with the photos when the fix was another pick, otherwise an empty list.
   */
  resolveProblem: () => Promise<PickedImage[]>;
  /** Forgets the current problem. */
  clearProblem: () => void;
}

const CAN_OPEN_SETTINGS = Platform.OS !== 'web';

/**
 * State around the image service's pickers and `prepareUpload`.
 *
 * - Cancelling is quiet: `pick` resolves `[]` and `problem` stays `null`.
 * - A refused permission becomes a `problem` whose fix depends on whether the system can still
 *   ask: "Try again" while it can, "Open settings" once it cannot (on the web, where settings
 *   cannot be opened, the message says where to look).
 * - A photo that cannot be read or is too large becomes a `problem` asking for another photo.
 *
 * Picked photos are temporary: pass the one you keep to `saveImage` and the rest to
 * `releaseTemporaryImage`.
 */
export function usePhotoPicker(): PhotoPicker {
  const [status, setStatus] = useState<PhotoPicker['status']>('idle');
  const [problem, setProblem] = useState<PhotoProblem | null>(null);
  const last = useRef<{ source: PhotoSource; options: PickPhotoOptions } | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const pick = async (source: PhotoSource, options: PickPhotoOptions = {}): Promise<PickedImage[]> => {
    last.current = { source, options };
    setProblem(null);
    setStatus('picking');
    try {
      if (source === 'camera') {
        const photo = await takePhoto();
        return photo ? [photo] : [];
      }
      return await pickFromLibrary({
        multiple: options.multiple,
        limit: options.limit,
        onLeftOut: options.onLeftOut,
      });
    } catch (error) {
      if (mounted.current)
        setProblem(describeImageError(error, { source, canOpenSettings: CAN_OPEN_SETTINGS }));
      return [];
    } finally {
      if (mounted.current) setStatus('idle');
    }
  };

  const prepare = async (uri: string, options?: PrepareUploadOptions): Promise<PreparedUpload | null> => {
    setProblem(null);
    setStatus('processing');
    try {
      return await prepareUpload(uri, options);
    } catch (error) {
      if (mounted.current)
        setProblem(describeImageError(error, { source: null, canOpenSettings: CAN_OPEN_SETTINGS }));
      return null;
    } finally {
      if (mounted.current) setStatus('idle');
    }
  };

  const resolveProblem = async (): Promise<PickedImage[]> => {
    const current = problem;
    if (current === null) return [];
    switch (current.fix) {
      case 'open_settings':
        // The problem stays on screen: the user comes back from the settings and tries again.
        await Linking.openSettings().catch(() => undefined);
        return [];
      case 'choose_another':
        setProblem(null);
        return [];
      case 'ask_again':
      case 'retry': {
        const again = last.current;
        if (again === null || current.source === null) {
          setProblem(null);
          return [];
        }
        return pick(again.source, again.options);
      }
    }
  };

  return {
    status,
    busy: status !== 'idle',
    problem,
    pick,
    prepare,
    resolveProblem,
    clearProblem: () => setProblem(null),
  };
}
