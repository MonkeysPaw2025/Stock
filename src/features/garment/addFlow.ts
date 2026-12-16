/**
 * The state of the "add pieces" flow and every rule in it that does not need a device. Pure.
 *
 * The flow holds photos and drafts. A photo is something the user picked; a draft is one piece
 * that will be saved. One photo can lead to several drafts (the tagger found several pieces), to
 * one draft the user fills in by hand, or to none (it could not be read). A draft without a photo
 * is a piece described by hand.
 *
 * `./useAddFlow` owns the side effects (picking, the server, storage) and feeds this reducer.
 */
import type { ImagePayload } from '@/shared/api';

// Files, not the barrel: the barrel also exports components, and this module stays free of React Native.
import { isSameGarmentForm, validateGarmentForm } from '@/features/common/garmentForm';
import type { GarmentFormField, GarmentFormValue } from '@/features/common/garmentForm';

// ---------------------------------------------------------------------------------------------
// Shape
// ---------------------------------------------------------------------------------------------

/** How a photo is turned into drafts: read by the tagger, or filled in by hand. */
export type PhotoMode = 'ai' | 'hand';

/**
 * Where a photo stands:
 * - `queued`: waiting its turn;
 * - `working`: being prepared and, in `ai` mode, read by the tagger;
 * - `done`: it has its drafts;
 * - `failed`: preparing or reading it failed (`failure` says how);
 * - `nothing_found`: the tagger saw no clothing in it.
 */
export type PhotoStatus = 'queued' | 'working' | 'done' | 'failed' | 'nothing_found';

/** Why a photo failed, in words for the user, and what can still be done with it. */
export interface PhotoFailure {
  message: string;
  /** Reading it again can help (a network problem, a busy server). */
  retryable: boolean;
  /** The file itself cannot be used, so filling in by hand is not offered either. */
  unreadable: boolean;
}

export interface FlowPhoto {
  id: string;
  /** Temporary URI of the photo as picked. */
  uri: string;
  /** Temporary URI of the downsized JPEG. Bounding boxes from the tagger refer to this one. */
  preparedUri: string | null;
  mode: PhotoMode;
  status: PhotoStatus;
  failure: PhotoFailure | null;
  /** The tagger's remark when it found nothing. */
  note: string | null;
}

/** The background cutout of one draft's picture. */
export type CutoutState =
  | { status: 'none' }
  | { status: 'queued' }
  | { status: 'working' }
  /** `uri` shows the result; `payload` is what gets stored if the user keeps it. */
  | { status: 'ready'; uri: string; payload: ImagePayload }
  /** The server left the photo as it was: the background is not plain enough. */
  | { status: 'declined' }
  | { status: 'failed'; message: string };

export interface FlowDraft {
  id: string;
  /** The photo it came from, or `null` for a piece without one. */
  photoId: string | null;
  /** `ai` when the tagger filled the form in, `hand` when the user does. */
  origin: PhotoMode;
  form: GarmentFormValue;
  /** The form as the draft started, to tell what the user has changed since. */
  initial: GarmentFormValue;
  /** The tagger's confidence in this piece, 0 to 1. `null` for a draft filled in by hand. */
  confidence: number | null;
  /** Fields the tagger was unsure of and the user has neither changed nor confirmed. */
  review: readonly GarmentFormField[];
  /** Temporary URI of this piece's picture: its crop, or the whole photo. `null` without a photo. */
  imageUri: string | null;
  /** Whether `imageUri` is a file of the draft's own (a crop) rather than its photo's. */
  ownsImage: boolean;
  cutout: CutoutState;
  /** Save the cutout rather than the original. Only meaningful while the cutout is `ready`. */
  useCutout: boolean;
  /** The user wants this piece saved. Unticked pieces are left behind. */
  keep: boolean;
  /** Validation messages are shown: a save was attempted while this draft was incomplete. */
  showErrors: boolean;
}

export type SaveState = { status: 'idle' } | { status: 'saving' } | { status: 'failed'; message: string };

export interface AddFlowState {
  photos: FlowPhoto[];
  drafts: FlowDraft[];
  /** The draft whose form is open, in a list of several. */
  openDraftId: string | null;
  save: SaveState;
}

export const INITIAL_ADD_FLOW: AddFlowState = {
  photos: [],
  drafts: [],
  openDraftId: null,
  save: { status: 'idle' },
};

/** A draft as the effects layer hands it over. The reducer fills in the rest. */
export interface NewDraft {
  id: string;
  form: GarmentFormValue;
  confidence: number | null;
  imageUri: string | null;
  ownsImage: boolean;
}

// ---------------------------------------------------------------------------------------------
// Review marks
// ---------------------------------------------------------------------------------------------

/** Below this the tagger's reading is treated as a guess and marked for review. */
export const REVIEW_CONFIDENCE = 0.75;

/**
 * What the tagger reads straight off the picture. These are the fields a hard-to-read photo
 * gets wrong; the rest (formality, warmth, seasons) follow from the type.
 */
export const REVIEWABLE_FIELDS = [
  'subcategory',
  'colors',
  'pattern',
  'material',
] as const satisfies readonly GarmentFormField[];

/** The fields to mark for review for a reading with this confidence. */
export function reviewFieldsFor(confidence: number | null): GarmentFormField[] {
  if (confidence === null || !Number.isFinite(confidence)) return [];
  return confidence < REVIEW_CONFIDENCE ? [...REVIEWABLE_FIELDS] : [];
}

/** A box covering more than this share of the photo is the photo: cropping to it changes nothing. */
const WHOLE_FRAME_SHARE = 0.9;

/**
 * Whether a detected piece should be cut out of its photo: it has a box, and the box is a real
 * part of the frame rather than (nearly) all of it or nothing at all.
 */
export function shouldCrop(box: { width: number; height: number } | null): boolean {
  if (box === null) return false;
  const share = box.width * box.height;
  return Number.isFinite(share) && share > 0 && share < WHOLE_FRAME_SHARE;
}

/** How each reviewable field reads in a sentence. */
const REVIEW_FIELD_WORDS: Partial<Record<GarmentFormField, string>> = {
  subcategory: 'type',
  colors: 'colours',
  pattern: 'pattern',
  material: 'material',
};

/** "type, colours and pattern": the fields still marked, as a phrase. Empty when none are. */
export function reviewPhrase(review: readonly GarmentFormField[]): string {
  const words = review
    .map((field) => REVIEW_FIELD_WORDS[field])
    .filter((word): word is string => word !== undefined);
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

const sameFieldValue = (a: GarmentFormValue, b: GarmentFormValue, field: GarmentFormField): boolean =>
  JSON.stringify(a[field]) === JSON.stringify(b[field]);

// ---------------------------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------------------------

export type AddFlowAction =
  | { type: 'photos_added'; photos: readonly { id: string; uri: string }[]; mode: PhotoMode }
  | { type: 'manual_added'; draft: { id: string; form: GarmentFormValue } }
  | { type: 'photo_working'; photoId: string }
  | { type: 'photo_prepared'; photoId: string; preparedUri: string }
  /** The tagger answered. No drafts means it found nothing. */
  | { type: 'photo_read'; photoId: string; drafts: readonly NewDraft[]; note: string | null }
  /**
   * The photo gets one draft for the user to fill in. `focus` opens that draft whatever else is
   * open: the user asked to fill this photo in, so that is what they are doing next.
   */
  | { type: 'photo_by_hand'; photoId: string; draft: { id: string; form: GarmentFormValue }; focus?: boolean }
  | { type: 'photo_failed'; photoId: string; failure: PhotoFailure }
  | { type: 'photo_requeued'; photoIds: readonly string[]; mode: PhotoMode }
  | { type: 'photo_removed'; photoId: string }
  | { type: 'draft_changed'; draftId: string; form: GarmentFormValue }
  | { type: 'draft_accepted'; draftId: string }
  | { type: 'draft_keep_set'; draftId: string; keep: boolean }
  | { type: 'draft_opened'; draftId: string | null }
  | { type: 'draft_errors_shown'; draftId: string }
  | { type: 'cutout_queued'; draftIds: readonly string[] }
  | { type: 'cutout_working'; draftId: string }
  | { type: 'cutout_ready'; draftId: string; uri: string; payload: ImagePayload }
  | { type: 'cutout_declined'; draftId: string }
  | { type: 'cutout_failed'; draftId: string; message: string }
  | { type: 'cutout_chosen'; draftId: string; useCutout: boolean }
  | { type: 'save_started' }
  | { type: 'save_failed'; message: string }
  | { type: 'save_cleared' };

function buildDraft(input: NewDraft, photoId: string | null, origin: PhotoMode): FlowDraft {
  return {
    id: input.id,
    photoId,
    origin,
    form: input.form,
    initial: input.form,
    confidence: input.confidence,
    review: origin === 'ai' ? reviewFieldsFor(input.confidence) : [],
    imageUri: input.imageUri,
    ownsImage: input.ownsImage,
    cutout: { status: 'none' },
    useCutout: false,
    keep: true,
    showErrors: false,
  };
}

const mapPhoto = (
  state: AddFlowState,
  photoId: string,
  change: (photo: FlowPhoto) => FlowPhoto,
): AddFlowState => ({
  ...state,
  photos: state.photos.map((photo) => (photo.id === photoId ? change(photo) : photo)),
});

const mapDraft = (
  state: AddFlowState,
  draftId: string,
  change: (draft: FlowDraft) => FlowDraft,
): AddFlowState => ({
  ...state,
  drafts: state.drafts.map((draft) => (draft.id === draftId ? change(draft) : draft)),
});

/**
 * Puts a photo's new drafts where the photo is: after the drafts of earlier photos and before
 * those of later ones, so a photo read late (a retry) does not land at the end of the list.
 * Drafts without a photo stay where they are, ahead of what follows them.
 */
function insertDrafts(state: AddFlowState, photoId: string, added: readonly FlowDraft[]): FlowDraft[] {
  const order = new Map(state.photos.map((photo, index) => [photo.id, index]));
  const position = order.get(photoId) ?? state.photos.length;
  const before = state.drafts.findIndex(
    (draft) => draft.photoId !== null && (order.get(draft.photoId) ?? Number.POSITIVE_INFINITY) > position,
  );
  const at = before === -1 ? state.drafts.length : before;
  return [...state.drafts.slice(0, at), ...added, ...state.drafts.slice(at)];
}

/** Keeps the open draft pointing at a draft that exists; with exactly one draft, that one is open. */
function withOpenDraft(state: AddFlowState): AddFlowState {
  const only = state.drafts.length === 1 ? state.drafts[0] : undefined;
  if (only) return state.openDraftId === only.id ? state : { ...state, openDraftId: only.id };
  if (state.openDraftId !== null && !state.drafts.some((draft) => draft.id === state.openDraftId)) {
    return { ...state, openDraftId: null };
  }
  return state;
}

export function reduceAddFlow(state: AddFlowState, action: AddFlowAction): AddFlowState {
  switch (action.type) {
    case 'photos_added': {
      const known = new Set(state.photos.map((photo) => photo.id));
      const added = action.photos
        .filter((photo) => !known.has(photo.id))
        .map((photo): FlowPhoto => ({
          id: photo.id,
          uri: photo.uri,
          preparedUri: null,
          mode: action.mode,
          status: 'queued',
          failure: null,
          note: null,
        }));
      return added.length === 0 ? state : { ...state, photos: [...state.photos, ...added] };
    }
    case 'manual_added': {
      const draft = buildDraft(
        { id: action.draft.id, form: action.draft.form, confidence: null, imageUri: null, ownsImage: false },
        null,
        'hand',
      );
      return { ...state, drafts: [...state.drafts, draft], openDraftId: draft.id };
    }
    case 'photo_working':
      return mapPhoto(state, action.photoId, (photo) => ({
        ...photo,
        status: 'working',
        failure: null,
        note: null,
      }));
    case 'photo_prepared':
      return mapPhoto(state, action.photoId, (photo) => ({ ...photo, preparedUri: action.preparedUri }));
    case 'photo_read': {
      if (!state.photos.some((photo) => photo.id === action.photoId)) return state;
      if (action.drafts.length === 0) {
        return mapPhoto(state, action.photoId, (photo) => ({
          ...photo,
          status: 'nothing_found',
          note: action.note,
        }));
      }
      const drafts = action.drafts.map((draft) => buildDraft(draft, action.photoId, 'ai'));
      const next = mapPhoto(state, action.photoId, (photo) => ({ ...photo, status: 'done', mode: 'ai' }));
      return withOpenDraft({ ...next, drafts: insertDrafts(next, action.photoId, drafts) });
    }
    case 'photo_by_hand': {
      const photo = state.photos.find((entry) => entry.id === action.photoId);
      if (!photo) return state;
      const draft = buildDraft(
        {
          id: action.draft.id,
          form: action.draft.form,
          confidence: null,
          imageUri: photo.preparedUri ?? photo.uri,
          ownsImage: false,
        },
        photo.id,
        'hand',
      );
      const next = mapPhoto(state, photo.id, (entry) => ({
        ...entry,
        status: 'done',
        mode: 'hand',
        failure: null,
        note: null,
      }));
      const withDraft = { ...next, drafts: insertDrafts(next, photo.id, [draft]) };
      // Filling in by hand is the next thing to do. As photos come in one after another the
      // first draft stays open; a photo the user asked to fill in takes over.
      const openStillThere = withDraft.drafts.some((entry) => entry.id === withDraft.openDraftId);
      return withOpenDraft(
        openStillThere && action.focus !== true ? withDraft : { ...withDraft, openDraftId: draft.id },
      );
    }
    case 'photo_failed':
      return mapPhoto(state, action.photoId, (photo) => ({
        ...photo,
        status: 'failed',
        failure: action.failure,
      }));
    case 'photo_requeued': {
      const ids = new Set(action.photoIds);
      return withOpenDraft({
        ...state,
        photos: state.photos.map((photo) =>
          ids.has(photo.id)
            ? { ...photo, mode: action.mode, status: 'queued', failure: null, note: null }
            : photo,
        ),
        drafts: state.drafts.filter((draft) => draft.photoId === null || !ids.has(draft.photoId)),
      });
    }
    case 'photo_removed':
      return withOpenDraft({
        ...state,
        photos: state.photos.filter((photo) => photo.id !== action.photoId),
        drafts: state.drafts.filter((draft) => draft.photoId !== action.photoId),
      });
    case 'draft_changed':
      return mapDraft(state, action.draftId, (draft) => ({
        ...draft,
        form: action.form,
        // A field the user has changed is theirs now; there is nothing left to review in it.
        review: draft.review.filter((field) => sameFieldValue(action.form, draft.initial, field)),
      }));
    case 'draft_accepted':
      return mapDraft(state, action.draftId, (draft) =>
        draft.review.length === 0 ? draft : { ...draft, review: [] },
      );
    case 'draft_keep_set': {
      const next = mapDraft(state, action.draftId, (draft) => ({ ...draft, keep: action.keep }));
      // A piece that is not being saved has nothing left to edit: its form closes.
      return withOpenDraft(
        !action.keep && next.openDraftId === action.draftId ? { ...next, openDraftId: null } : next,
      );
    }
    case 'draft_opened':
      return withOpenDraft({ ...state, openDraftId: action.draftId });
    case 'draft_errors_shown':
      return mapDraft(state, action.draftId, (draft) => ({ ...draft, showErrors: true }));
    case 'cutout_queued': {
      const ids = new Set(action.draftIds);
      return {
        ...state,
        drafts: state.drafts.map((draft) =>
          ids.has(draft.id) && canCutOut(draft) ? { ...draft, cutout: { status: 'queued' } } : draft,
        ),
      };
    }
    case 'cutout_working':
      return mapDraft(state, action.draftId, (draft) => ({ ...draft, cutout: { status: 'working' } }));
    case 'cutout_ready':
      return mapDraft(state, action.draftId, (draft) => ({
        ...draft,
        cutout: { status: 'ready', uri: action.uri, payload: action.payload },
        // The user asked for it, so it is selected. The original stays one tap away.
        useCutout: true,
      }));
    case 'cutout_declined':
      return mapDraft(state, action.draftId, (draft) => ({
        ...draft,
        cutout: { status: 'declined' },
        useCutout: false,
      }));
    case 'cutout_failed':
      return mapDraft(state, action.draftId, (draft) => ({
        ...draft,
        cutout: { status: 'failed', message: action.message },
        useCutout: false,
      }));
    case 'cutout_chosen':
      return mapDraft(state, action.draftId, (draft) =>
        draft.cutout.status === 'ready' ? { ...draft, useCutout: action.useCutout } : draft,
      );
    case 'save_started':
      return { ...state, save: { status: 'saving' } };
    case 'save_failed':
      return { ...state, save: { status: 'failed', message: action.message } };
    case 'save_cleared':
      return state.save.status === 'idle' ? state : { ...state, save: { status: 'idle' } };
  }
}

// ---------------------------------------------------------------------------------------------
// Reading the state
// ---------------------------------------------------------------------------------------------

/** Nothing picked yet: the flow is still asking where the piece comes from. */
export function isChoosingSource(state: AddFlowState): boolean {
  return state.photos.length === 0 && state.drafts.length === 0;
}

/** Whether photos are still waiting or being worked on. */
export function isReading(state: AddFlowState): boolean {
  return state.photos.some((photo) => photo.status === 'queued' || photo.status === 'working');
}

/** "Reading photo 2 of 5": where the queue stands, or `null` when it is idle. */
export function readingProgress(state: AddFlowState): { current: number; total: number } | null {
  if (!isReading(state)) return null;
  const finished = state.photos.filter(
    (photo) => photo.status !== 'queued' && photo.status !== 'working',
  ).length;
  return { current: Math.min(state.photos.length, finished + 1), total: state.photos.length };
}

/** Whether a draft's picture can be sent for a cutout now. */
export function canCutOut(draft: FlowDraft): boolean {
  return (
    draft.imageUri !== null &&
    (draft.cutout.status === 'none' || draft.cutout.status === 'failed' || draft.cutout.status === 'declined')
  );
}

/** Whether a cutout is waiting or running for any draft. */
export function isCuttingOut(state: AddFlowState): boolean {
  return state.drafts.some((draft) => draft.cutout.status === 'queued' || draft.cutout.status === 'working');
}

/** Whether a draft is still exactly as it started. */
export function isPristine(draft: FlowDraft): boolean {
  return isSameGarmentForm(draft.form, draft.initial);
}

/**
 * Photos the user was going to fill in by hand and has not started on. Once the tagger becomes
 * available (they agreed to sending, or went Pro) these can be read instead without losing work.
 */
export function photosReadableLater(state: AddFlowState): string[] {
  return state.photos
    .filter((photo) => {
      if (photo.mode !== 'hand' || photo.status !== 'done') return false;
      const drafts = state.drafts.filter((draft) => draft.photoId === photo.id);
      return drafts.length > 0 && drafts.every((draft) => draft.origin === 'hand' && isPristine(draft));
    })
    .map((photo) => photo.id);
}

/** What happens to a draft when the user saves. */
export type DraftFate =
  /** It will be saved. */
  | 'save'
  /** The user wants it, but the free plan has no room left for it. */
  | 'over_limit'
  /** The user unticked it. */
  | 'skipped';

/**
 * Decides which drafts fit. Kept drafts are saved in order until the room runs out; the rest
 * are `over_limit`, and unticking an earlier piece lets a later one in.
 *
 * @param remaining Pieces that can still be added (`ItemLimit.remaining`), or `null` for no limit.
 */
export function allocateRoom(drafts: readonly FlowDraft[], remaining: number | null): Map<string, DraftFate> {
  const fates = new Map<string, DraftFate>();
  let room = remaining === null ? Number.POSITIVE_INFINITY : Math.max(0, Math.floor(remaining));
  for (const draft of drafts) {
    if (!draft.keep) {
      fates.set(draft.id, 'skipped');
    } else if (room > 0) {
      fates.set(draft.id, 'save');
      room -= 1;
    } else {
      fates.set(draft.id, 'over_limit');
    }
  }
  return fates;
}

/** The drafts that will be saved, in order. */
export function draftsToSave(state: AddFlowState, remaining: number | null): FlowDraft[] {
  const fates = allocateRoom(state.drafts, remaining);
  return state.drafts.filter((draft) => fates.get(draft.id) === 'save');
}

/**
 * The sentence shown before saving when not everything fits, or `null` when it does. It is
 * about the pieces the user wants, so unticked ones are not counted.
 */
export function limitNotice(drafts: readonly FlowDraft[], remaining: number | null): string | null {
  if (remaining === null) return null;
  const fates = [...allocateRoom(drafts, remaining).values()];
  const over = fates.filter((fate) => fate === 'over_limit').length;
  if (over === 0) return null;
  const wanted = fates.filter((fate) => fate !== 'skipped').length;
  const room = Math.max(0, Math.floor(remaining));
  if (room === 0) return 'The free plan is full, so none of these can be saved.';
  const fits = room === 1 ? 'Only 1' : `Only ${room}`;
  return `${fits} of these ${wanted} pieces ${room === 1 ? 'fits' : 'fit'} in the free plan. The first ${
    room === 1 ? 'one is' : `${room} are`
  } selected: untick a piece to make room for another.`;
}

/** Whether a draft still lacks something it needs to be saved (a colour, a name). */
export function isIncomplete(draft: FlowDraft, today?: string): boolean {
  return !validateGarmentForm(draft.form, { today }).ok;
}

/** The temporary image a draft would be stored from, or `null` when it has no photo. */
export function draftPictureUri(draft: FlowDraft): string | null {
  if (draft.cutout.status === 'ready' && draft.useCutout) return draft.cutout.uri;
  return draft.imageUri;
}

/**
 * Every temporary file the flow holds, for releasing them when it ends. Cutout results are
 * `data:` URIs held in memory and need no release.
 */
export function temporaryUris(state: AddFlowState): string[] {
  const uris = new Set<string>();
  for (const photo of state.photos) {
    uris.add(photo.uri);
    if (photo.preparedUri !== null) uris.add(photo.preparedUri);
  }
  for (const draft of state.drafts) if (draft.ownsImage && draft.imageUri !== null) uris.add(draft.imageUri);
  return [...uris];
}

/** The temporary files that belong to one photo and its drafts, for releasing them when it is removed. */
export function temporaryUrisOfPhoto(state: AddFlowState, photoId: string): string[] {
  const photo = state.photos.find((entry) => entry.id === photoId);
  if (!photo) return [];
  return temporaryUris({
    ...state,
    photos: [photo],
    drafts: state.drafts.filter((draft) => draft.photoId === photoId),
  });
}

const pieces = (count: number): string => `${count} ${count === 1 ? 'piece' : 'pieces'}`;

/** The screen title while reviewing. */
export function reviewTitle(state: AddFlowState): string {
  if (state.drafts.length === 0) return isReading(state) ? 'Reading your photos' : 'Add pieces';
  if (state.drafts.length === 1 && state.photos.length <= 1) return 'New piece';
  return `Review ${pieces(state.drafts.length)}`;
}

/** The save button's label for the number of drafts that will be saved. */
export function saveLabel(count: number): string {
  if (count <= 0) return 'Nothing to save';
  return count === 1 ? 'Save piece' : `Save ${pieces(count)}`;
}

/** The toast after saving. */
export function savedMessage(names: readonly string[]): string {
  const only = names.length === 1 ? names[0] : undefined;
  return only !== undefined ? `${only} added` : `${pieces(names.length)} added`;
}
