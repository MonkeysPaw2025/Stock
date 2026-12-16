/**
 * The "add pieces" flow, bound to the device: picking photos, reading them on the server or
 * handing them to the user, cropping, the background cutout, and saving everything in one go.
 *
 * The state and its rules are in `./addFlow` (pure). This hook owns the side effects and the
 * clean-up: every temporary image the flow made is released when it ends, and a stored image is
 * deleted again if the save it belonged to did not go through.
 */
import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

import {
  describeAiAvailability,
  describeImageError,
  emptyGarmentForm,
  garmentFormFromAttributes,
  getAiAvailability,
  getToday,
  useAiAvailability,
  useAiGate,
  useApiCall,
  useEntitlements,
  usePhotoPicker,
  validateGarmentForm,
} from '@/features/common';
import type { AiGate, ApiFailure, GarmentFormValue, PhotoPicker, PhotoSource } from '@/features/common';
import {
  api,
  cropToBox,
  deleteImage,
  haptic,
  isImageError,
  newId,
  prepareUpload,
  releaseTemporaryImage,
  saveImage,
} from '@/services';
import type { PickedImage, PreparedUpload } from '@/services';
import type { Garment } from '@/shared/domain';
import {
  computeItemLimit,
  isStoreValidationError,
  selectLimitedGarmentCount,
  useProfileStore,
  useWardrobeStore,
} from '@/state';
import type { NewGarmentInput } from '@/state';
import { useToast } from '@/ui';

import {
  allocateRoom,
  draftsToSave,
  INITIAL_ADD_FLOW,
  photosReadableLater,
  reduceAddFlow,
  shouldCrop,
  temporaryUris,
  temporaryUrisOfPhoto,
  isReading,
} from './addFlow';
import type {
  AddFlowAction,
  AddFlowState,
  DraftFate,
  FlowDraft,
  FlowPhoto,
  NewDraft,
  PhotoMode,
} from './addFlow';

/** Most photos taken from the library in one go. */
export const MAX_PHOTOS_PER_PICK = 10;

/** Options for {@link useAddFlow}. */
export interface UseAddFlowOptions {
  /** Start with one piece to describe by hand, skipping the choice of source. */
  startManual?: boolean;
  /** Called once the pieces are in the wardrobe. Navigate away here. */
  onSaved: (garments: Garment[]) => void;
}

/** What {@link useAddFlow} returns. */
export interface AddFlow {
  state: AddFlowState;
  /** The screen's AI gate. Render one `AiNotice` for it. */
  ai: AiGate;
  /** The screen's photo picker, for `PhotoProblemNotice`. */
  photos: PhotoPicker;
  /** Pieces the free plan still has room for, or `null` for no limit. */
  remaining: number | null;
  /** What saving would do with each draft right now, by draft id. */
  fates: Map<string, DraftFate>;
  /** The drafts that would be saved right now. */
  toSave: FlowDraft[];
  /** Whether the "remove background" control should be shown at all. */
  cutoutOffered: boolean;

  /** Opens the camera or the library and takes what comes back into the flow. */
  pick: (source: PhotoSource) => void;
  /** Takes already picked photos into the flow (the fix of a photo problem returns some). */
  addPicked: (picked: readonly PickedImage[]) => void;
  /** Starts a piece without a photo. */
  addManual: () => void;
  retryPhoto: (photoId: string) => void;
  fillPhotoByHand: (photoId: string) => void;
  removePhoto: (photoId: string) => void;
  /** Sends the photos the user has not started filling in to the tagger after all. */
  readUntouchedPhotos: () => void;

  changeDraft: (draftId: string, form: GarmentFormValue) => void;
  acceptDraft: (draftId: string) => void;
  setKeep: (draftId: string, keep: boolean) => void;
  openDraft: (draftId: string | null) => void;
  requestCutout: (draftIds: readonly string[]) => void;
  chooseCutout: (draftId: string, useCutout: boolean) => void;

  /**
   * Validates, stores the pictures and adds every kept draft that fits.
   *
   * @returns The id of the first draft that still needs details (it has been opened and marked,
   * and nothing was saved), or `null` when the save went ahead or there was nothing to save.
   */
  save: () => string | null;
}

const UNKNOWN_SAVE_FAILURE = 'The pieces could not be saved. Try again.';

/**
 * Reads a ref that a callback may have written during an `await`. The compiler cannot see that
 * write and would otherwise assume the value set just before the call is still there.
 */
const readRef = <T>(ref: { readonly current: T }): T => ref.current;

/** Pieces the free plan has room for right now, read outside React. `null` means no limit. */
function remainingNow(): number | null {
  const used = selectLimitedGarmentCount(useWardrobeStore.getState().garments);
  return computeItemLimit(used, useProfileStore.getState().isPro).remaining;
}

export function useAddFlow({ startManual = false, onSaved }: UseAddFlowOptions): AddFlow {
  const toast = useToast();
  const ai = useAiGate();
  const cutoutAvailability = useAiAvailability({ needsModel: false });
  const photos = usePhotoPicker();
  const entitlements = useEntitlements();

  const blankForm = (): GarmentFormValue =>
    emptyGarmentForm({ fit: useProfileStore.getState().profile.fitPreference });

  // A store rather than component state: the queues below run across renders and must always
  // read the state as it is now, not as it was when they started.
  const [store] = useState(() =>
    createStore<AddFlowState>(() =>
      startManual && remainingNow() !== 0
        ? reduceAddFlow(INITIAL_ADD_FLOW, { type: 'manual_added', draft: { id: newId(), form: blankForm() } })
        : INITIAL_ADD_FLOW,
    ),
  );
  const state = useStore(store);
  const dispatch = (action: AddFlowAction): void => {
    store.setState((current) => reduceAddFlow(current, action), true);
  };

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      for (const uri of temporaryUris(store.getState())) releaseTemporaryImage(uri);
    };
  }, [store]);

  // `useApiCall` reports a failure through its state and this callback; the queues need it at
  // the point of the call, so the last one is parked here.
  const analysisFailure = useRef<ApiFailure | null>(null);
  const analysis = useApiCall(api.analyzeGarments, {
    onError: (failure) => {
      analysisFailure.current = failure;
    },
  });
  const cutoutFailure = useRef<ApiFailure | null>(null);
  const cutout = useApiCall(api.cutout, {
    onError: (failure) => {
      cutoutFailure.current = failure;
    },
  });

  const hasPhoto = (photoId: string): boolean =>
    store.getState().photos.some((photo) => photo.id === photoId);

  // ----- Photos ---------------------------------------------------------------------------------

  const processPhoto = async (photo: FlowPhoto): Promise<void> => {
    dispatch({ type: 'photo_working', photoId: photo.id });

    let prepared: PreparedUpload;
    try {
      prepared = await prepareUpload(photo.uri);
    } catch (error) {
      const problem = describeImageError(error, { source: null, canOpenSettings: false });
      dispatch({
        type: 'photo_failed',
        photoId: photo.id,
        failure: { message: problem.message, retryable: false, unreadable: true },
      });
      return;
    }
    if (!alive.current || !hasPhoto(photo.id)) {
      releaseTemporaryImage(prepared.uri);
      return;
    }
    if (photo.preparedUri !== null) releaseTemporaryImage(photo.preparedUri);
    dispatch({ type: 'photo_prepared', photoId: photo.id, preparedUri: prepared.uri });

    if (photo.mode === 'hand') {
      dispatch({ type: 'photo_by_hand', photoId: photo.id, draft: { id: newId(), form: blankForm() } });
      return;
    }

    // The server may have gone, or the user may have withdrawn consent, since the photo was queued.
    const availability = getAiAvailability();
    if (availability.status !== 'ready') {
      const notice = describeAiAvailability(availability);
      dispatch({
        type: 'photo_failed',
        photoId: photo.id,
        failure: {
          message: notice ? `${notice.title}. The photo was not sent.` : 'The photo was not sent.',
          retryable: true,
          unreadable: false,
        },
      });
      return;
    }

    analysisFailure.current = null;
    const answer = await analysis.run({ image: prepared.payload });
    if (!alive.current || !hasPhoto(photo.id)) return;
    if (answer === null) {
      const failure = readRef(analysisFailure);
      dispatch({
        type: 'photo_failed',
        photoId: photo.id,
        failure: {
          message: failure?.message ?? 'Reading the photo was interrupted.',
          retryable: failure?.retryable ?? true,
          unreadable: false,
        },
      });
      return;
    }

    const drafts: NewDraft[] = [];
    for (const found of answer.garments) {
      let imageUri = prepared.uri;
      let ownsImage = false;
      if (found.box !== null && shouldCrop(found.box)) {
        try {
          imageUri = (await cropToBox(prepared.uri, found.box)).uri;
          ownsImage = true;
        } catch {
          // The whole photo is a fine picture of the piece too.
        }
      }
      drafts.push({
        id: newId(),
        form: garmentFormFromAttributes(found.attributes),
        confidence: found.confidence,
        imageUri,
        ownsImage,
      });
    }
    if (!alive.current || !hasPhoto(photo.id)) {
      for (const draft of drafts)
        if (draft.ownsImage && draft.imageUri !== null) releaseTemporaryImage(draft.imageUri);
      return;
    }
    dispatch({ type: 'photo_read', photoId: photo.id, drafts, note: answer.note });
  };

  const readingQueue = useRef(false);
  /** Works through the queued photos one at a time, in order. Safe to call while it is running. */
  const runPhotoQueue = async (): Promise<void> => {
    if (readingQueue.current) return;
    readingQueue.current = true;
    try {
      while (alive.current) {
        const next = store.getState().photos.find((photo) => photo.status === 'queued');
        if (!next) break;
        await processPhoto(next);
      }
    } finally {
      readingQueue.current = false;
    }
  };

  const addPicked = (picked: readonly PickedImage[]): void => {
    if (picked.length === 0 || !alive.current) {
      for (const image of picked) releaseTemporaryImage(image.uri);
      return;
    }
    // Decided once, when the photos come in: a photo is never sent unless everything was in
    // place at that moment, and the user can still ask for a reading later.
    const mode: PhotoMode = getAiAvailability().status === 'ready' ? 'ai' : 'hand';
    dispatch({
      type: 'photos_added',
      photos: picked.map((image) => ({ id: newId(), uri: image.uri })),
      mode,
    });
    void runPhotoQueue();
  };

  const requeue = (photoIds: readonly string[]): void => {
    if (photoIds.length === 0) return;
    dispatch({ type: 'photo_requeued', photoIds, mode: 'ai' });
    void runPhotoQueue();
  };

  // ----- Cutouts --------------------------------------------------------------------------------

  const cutoutQueue = useRef(false);
  const runCutoutQueue = async (): Promise<void> => {
    if (cutoutQueue.current) return;
    cutoutQueue.current = true;
    try {
      while (alive.current) {
        const draft = store.getState().drafts.find((entry) => entry.cutout.status === 'queued');
        if (!draft) break;
        dispatch({ type: 'cutout_working', draftId: draft.id });
        if (draft.imageUri === null) {
          dispatch({ type: 'cutout_failed', draftId: draft.id, message: 'There is no photo to work on.' });
          continue;
        }

        let prepared: PreparedUpload;
        try {
          prepared = await prepareUpload(draft.imageUri);
        } catch (error) {
          const problem = describeImageError(error, { source: null, canOpenSettings: false });
          dispatch({ type: 'cutout_failed', draftId: draft.id, message: problem.message });
          continue;
        }
        // Only the payload is needed; the picture on screen is the draft's own.
        releaseTemporaryImage(prepared.uri);
        if (!alive.current) return;

        cutoutFailure.current = null;
        const answer = await cutout.run({ image: prepared.payload });
        if (!alive.current) return;
        if (answer === null) {
          dispatch({
            type: 'cutout_failed',
            draftId: draft.id,
            message: readRef(cutoutFailure)?.message ?? 'The background could not be removed. Try again.',
          });
        } else if (!answer.applied) {
          dispatch({ type: 'cutout_declined', draftId: draft.id });
        } else {
          dispatch({
            type: 'cutout_ready',
            draftId: draft.id,
            uri: `data:${answer.image.mediaType};base64,${answer.image.base64}`,
            payload: answer.image,
          });
        }
      }
    } finally {
      cutoutQueue.current = false;
    }
  };

  // The cutout needs the server, the plan and consent, but not the model. It is offered when it
  // can run, and also when the only thing missing is the user's go-ahead, which the gate asks
  // for on the spot. Anything else in the way is explained once, by the screen's notice.
  const cutoutOffered = cutoutAvailability.status === 'ready' || cutoutAvailability.reason === 'no_consent';

  // ----- Saving ---------------------------------------------------------------------------------

  const save = (): string | null => {
    const current = store.getState();
    if (current.save.status === 'saving' || isReading(current)) return null;
    const chosen = draftsToSave(current, remainingNow());
    if (chosen.length === 0) return null;

    const today = getToday();
    const checked = chosen.map((draft) => ({ draft, result: validateGarmentForm(draft.form, { today }) }));
    const incomplete = checked.filter((entry) => !entry.result.ok);
    const firstIncomplete = incomplete[0];
    if (firstIncomplete) {
      for (const entry of incomplete) dispatch({ type: 'draft_errors_shown', draftId: entry.draft.id });
      dispatch({ type: 'draft_opened', draftId: firstIncomplete.draft.id });
      haptic('warning', useProfileStore.getState().settings.haptics);
      toast.show({
        message:
          chosen.length === 1
            ? 'Fill in what is marked, then save.'
            : `${incomplete.length} ${incomplete.length === 1 ? 'piece still needs' : 'pieces still need'} details.`,
        tone: 'danger',
      });
      return firstIncomplete.draft.id;
    }

    dispatch({ type: 'save_started' });
    void (async () => {
      const stored: string[] = [];
      try {
        const inputs: NewGarmentInput[] = [];
        for (const { draft, result } of checked) {
          if (!result.ok) continue;
          let imageRef: string | null = null;
          if (draft.cutout.status === 'ready' && draft.useCutout) {
            imageRef = await saveImage({ payload: draft.cutout.payload });
          } else if (draft.imageUri !== null) {
            imageRef = await saveImage({ uri: draft.imageUri });
          }
          if (imageRef !== null) stored.push(imageRef);
          inputs.push({
            ...result.attributes,
            ...result.extras,
            imageRef,
            source: draft.photoId === null ? 'manual' : 'photo',
          });
        }
        // The user left while the pictures were being stored: nothing was asked to be saved.
        if (!alive.current) throw new Error('left');
        const garments = useWardrobeStore.getState().addGarments(inputs);
        haptic('success', useProfileStore.getState().settings.haptics);
        onSaved(garments);
      } catch (error) {
        for (const ref of stored) void deleteImage(ref);
        if (!alive.current) return;
        const message = isStoreValidationError(error)
          ? error.message
          : isImageError(error)
            ? describeImageError(error, { source: null, canOpenSettings: false }).message
            : UNKNOWN_SAVE_FAILURE;
        haptic('error', useProfileStore.getState().settings.haptics);
        dispatch({ type: 'save_failed', message });
      }
    })();
    return null;
  };

  return {
    state,
    ai,
    photos,
    remaining: entitlements.items.remaining,
    fates: allocateRoom(state.drafts, entitlements.items.remaining),
    toSave: draftsToSave(state, entitlements.items.remaining),
    cutoutOffered,

    pick: (source) => {
      void photos
        .pick(source, {
          multiple: true,
          limit: MAX_PHOTOS_PER_PICK,
          onLeftOut: (count) =>
            toast.show(
              `Only the first ${MAX_PHOTOS_PER_PICK} photos were taken. ${count === 1 ? '1 was' : `${count} were`} left out.`,
            ),
        })
        .then(addPicked);
    },
    addPicked,
    addManual: () => dispatch({ type: 'manual_added', draft: { id: newId(), form: blankForm() } }),
    retryPhoto: (photoId) => {
      ai.request(() => requeue([photoId]));
    },
    fillPhotoByHand: (photoId) =>
      dispatch({ type: 'photo_by_hand', photoId, draft: { id: newId(), form: blankForm() }, focus: true }),
    removePhoto: (photoId) => {
      for (const uri of temporaryUrisOfPhoto(store.getState(), photoId)) releaseTemporaryImage(uri);
      dispatch({ type: 'photo_removed', photoId });
    },
    readUntouchedPhotos: () => {
      ai.request(() => requeue(photosReadableLater(store.getState())));
    },

    changeDraft: (draftId, form) => {
      dispatch({ type: 'draft_changed', draftId, form });
      dispatch({ type: 'save_cleared' });
    },
    acceptDraft: (draftId) => dispatch({ type: 'draft_accepted', draftId }),
    setKeep: (draftId, keep) => dispatch({ type: 'draft_keep_set', draftId, keep }),
    openDraft: (draftId) => dispatch({ type: 'draft_opened', draftId }),
    requestCutout: (draftIds) => {
      const start = (): void => {
        dispatch({ type: 'cutout_queued', draftIds });
        void runCutoutQueue();
      };
      // Judged by what the cutout needs: the model being missing does not stand in its way.
      ai.request(start, { needsModel: false });
    },
    chooseCutout: (draftId, useCutout) => dispatch({ type: 'cutout_chosen', draftId, useCutout }),

    save,
  };
}
