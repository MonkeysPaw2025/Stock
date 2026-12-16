/**
 * One photo on its way to the AI server: picked from the camera or the library, shrunk into an
 * upload, and kept until it is replaced or the screen goes away.
 */
import { useEffect, useRef, useState } from 'react';

import { releaseTemporaryImage } from '@/services';
import type { PickedImage, PreparedUpload } from '@/services';

import type { PhotoSource } from './photoProblems';
import { usePhotoPicker } from './usePhotoPicker';
import type { PhotoPicker } from './usePhotoPicker';

/** What {@link usePhotoUpload} returns. */
export interface PhotoUpload {
  /** The photo, ready to send and to preview (`photo.uri`), or `null`. */
  photo: PreparedUpload | null;
  /** True while the camera or library is open, or the photo is being prepared. */
  busy: boolean;
  /** The picker underneath, for `PhotoProblemNotice`. */
  picker: PhotoPicker;
  /** Whether the "camera or library" sheet is open. */
  asking: boolean;
  /** Opens the "camera or library" sheet. */
  ask: () => void;
  /** Closes the sheet without choosing. */
  dismissAsk: () => void;
  /**
   * Opens the camera or the library and takes the photo in. Resolves with the prepared photo,
   * or `null` when the user cancelled or it failed (a failure is in `picker.problem`).
   * Call it straight from the press handler: a file picker only opens from a tap.
   */
  choose: (source: PhotoSource) => Promise<PreparedUpload | null>;
  /** Takes in photos that were picked elsewhere (the retry of a refused permission). */
  accept: (picked: readonly PickedImage[]) => Promise<PreparedUpload | null>;
  /** Forgets the photo. */
  clear: () => void;
}

/**
 * State for one photo slot. The previous photo is released when another replaces it and when
 * the screen unmounts, so temporary files and object URLs do not pile up.
 */
export function usePhotoUpload(): PhotoUpload {
  const picker = usePhotoPicker();
  const [photo, setPhoto] = useState<PreparedUpload | null>(null);
  const [asking, setAsking] = useState(false);
  /** The temporary image currently held, to release it later. */
  const held = useRef<string | null>(null);

  useEffect(
    () => () => {
      if (held.current !== null) releaseTemporaryImage(held.current);
      held.current = null;
    },
    [],
  );

  const replace = (next: PreparedUpload | null): void => {
    if (held.current !== null && held.current !== next?.uri) releaseTemporaryImage(held.current);
    held.current = next?.uri ?? null;
    setPhoto(next);
  };

  const accept = async (picked: readonly PickedImage[]): Promise<PreparedUpload | null> => {
    const [first, ...rest] = picked;
    for (const extra of rest) releaseTemporaryImage(extra.uri);
    if (!first) return null;
    const prepared = await picker.prepare(first.uri);
    // The upload is its own file; the picked original is no longer needed either way.
    if (prepared === null || prepared.uri !== first.uri) releaseTemporaryImage(first.uri);
    if (prepared === null) return null;
    replace(prepared);
    return prepared;
  };

  return {
    photo,
    busy: picker.busy,
    picker,
    asking,
    ask: () => setAsking(true),
    dismissAsk: () => setAsking(false),
    choose: async (source) => accept(await picker.pick(source)),
    accept,
    clear: () => replace(null),
  };
}
