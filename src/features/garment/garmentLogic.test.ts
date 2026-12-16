import { describe, expect, it } from 'vitest';

import { byName, demoWardrobe, FIXTURE_TODAY } from '@/engine/testFixtures';
import {
  emptyGarmentForm,
  garmentFormFromAttributes,
  setGarmentFormField,
} from '@/features/common/garmentForm';
import type { Outfit } from '@/shared/domain';

import {
  allocateRoom,
  canCutOut,
  draftPictureUri,
  draftsToSave,
  INITIAL_ADD_FLOW,
  isChoosingSource,
  isCuttingOut,
  isIncomplete,
  isReading,
  limitNotice,
  photosReadableLater,
  readingProgress,
  reduceAddFlow,
  REVIEW_CONFIDENCE,
  reviewFieldsFor,
  reviewPhrase,
  reviewTitle,
  savedMessage,
  shouldCrop,
  saveLabel,
  temporaryUris,
  temporaryUrisOfPhoto,
} from './addFlow';
import type { AddFlowAction, AddFlowState, NewDraft } from './addFlow';
import {
  detailRows,
  factChips,
  formatPurchaseDay,
  isImageUnshared,
  outfitsContaining,
  outfitsHeading,
  wearStats,
} from './detail';

const wardrobe = demoWardrobe();
const blazer = byName(wardrobe, 'Navy blazer');
const tee = byName(wardrobe, 'White crew tee');

const run = (actions: readonly AddFlowAction[], from: AddFlowState = INITIAL_ADD_FLOW): AddFlowState =>
  actions.reduce(reduceAddFlow, from);

const detected = (
  id: string,
  confidence: number | null,
  imageUri: string | null = `crop-${id}`,
): NewDraft => ({
  id,
  form: garmentFormFromAttributes(blazer),
  confidence,
  imageUri,
  ownsImage: imageUri !== null,
});

const twoPhotos: AddFlowAction = {
  type: 'photos_added',
  photos: [
    { id: 'p1', uri: 'pick-1' },
    { id: 'p2', uri: 'pick-2' },
  ],
  mode: 'ai',
};

describe('review marks', () => {
  it('marks what the tagger reads off the picture when it was unsure', () => {
    expect(reviewFieldsFor(0.55)).toEqual(['subcategory', 'colors', 'pattern', 'material']);
    expect(reviewFieldsFor(REVIEW_CONFIDENCE - 0.01)).toHaveLength(4);
    expect(reviewFieldsFor(REVIEW_CONFIDENCE)).toEqual([]);
    expect(reviewFieldsFor(0.92)).toEqual([]);
    expect(reviewFieldsFor(null)).toEqual([]);
    expect(reviewFieldsFor(Number.NaN)).toEqual([]);
  });

  it('crops to a box that is a real part of the photo', () => {
    expect(shouldCrop({ width: 0.4, height: 0.5 })).toBe(true);
    expect(shouldCrop({ width: 0.98, height: 0.97 })).toBe(false);
    expect(shouldCrop({ width: 0, height: 0.5 })).toBe(false);
    expect(shouldCrop(null)).toBe(false);
  });

  it('names the marked fields as a phrase', () => {
    expect(reviewPhrase(['subcategory', 'colors', 'pattern', 'material'])).toBe(
      'type, colours, pattern and material',
    );
    expect(reviewPhrase(['colors', 'material'])).toBe('colours and material');
    expect(reviewPhrase(['pattern'])).toBe('pattern');
    expect(reviewPhrase([])).toBe('');
  });

  it('clears a mark when the user changes that field, and all of them on accept', () => {
    const state = run([
      twoPhotos,
      { type: 'photo_read', photoId: 'p1', drafts: [detected('d1', 0.5)], note: null },
    ]);
    const draft = state.drafts[0]!;
    expect(draft.review).toEqual(['subcategory', 'colors', 'pattern', 'material']);

    const recoloured = setGarmentFormField(draft.form, 'colors', [{ hex: '#111111', name: 'Black' }]);
    const afterColour = reduceAddFlow(state, { type: 'draft_changed', draftId: 'd1', form: recoloured });
    expect(afterColour.drafts[0]!.review).toEqual(['subcategory', 'pattern', 'material']);

    // Changing something that was never marked leaves the marks alone.
    const renamed = setGarmentFormField(recoloured, 'name', 'My blazer');
    expect(
      reduceAddFlow(afterColour, { type: 'draft_changed', draftId: 'd1', form: renamed }).drafts[0]!.review,
    ).toEqual(['subcategory', 'pattern', 'material']);

    expect(reduceAddFlow(afterColour, { type: 'draft_accepted', draftId: 'd1' }).drafts[0]!.review).toEqual(
      [],
    );
  });

  it('never marks a draft filled in by hand', () => {
    const state = run([
      twoPhotos,
      { type: 'photo_by_hand', photoId: 'p1', draft: { id: 'd1', form: emptyGarmentForm() } },
    ]);
    expect(state.drafts[0]!.review).toEqual([]);
    expect(state.drafts[0]!.origin).toBe('hand');
  });
});

describe('photos', () => {
  it('starts by asking for a source and queues what is picked', () => {
    expect(isChoosingSource(INITIAL_ADD_FLOW)).toBe(true);
    const state = run([twoPhotos]);
    expect(isChoosingSource(state)).toBe(false);
    expect(state.photos.map((photo) => photo.status)).toEqual(['queued', 'queued']);
    expect(isReading(state)).toBe(true);
    expect(readingProgress(state)).toEqual({ current: 1, total: 2 });
    expect(reviewTitle(state)).toBe('Reading your photos');
  });

  it('ignores a photo that is already there', () => {
    const state = run([twoPhotos, twoPhotos]);
    expect(state.photos).toHaveLength(2);
    expect(run([twoPhotos], state)).toBe(state);
  });

  it('turns one photo into several drafts and opens nothing in a list', () => {
    const state = run([
      twoPhotos,
      { type: 'photo_working', photoId: 'p1' },
      { type: 'photo_prepared', photoId: 'p1', preparedUri: 'prep-1' },
      { type: 'photo_read', photoId: 'p1', drafts: [detected('d1', 0.92), detected('d2', 0.9)], note: null },
    ]);
    expect(state.photos[0]).toMatchObject({ status: 'done', preparedUri: 'prep-1' });
    expect(state.drafts.map((draft) => draft.id)).toEqual(['d1', 'd2']);
    expect(state.drafts.every((draft) => draft.keep && draft.origin === 'ai')).toBe(true);
    expect(state.openDraftId).toBeNull();
    expect(readingProgress(state)).toEqual({ current: 2, total: 2 });
    expect(reviewTitle(state)).toBe('Review 2 pieces');
  });

  it('opens the only draft', () => {
    const state = run([
      { type: 'photos_added', photos: [{ id: 'p1', uri: 'pick-1' }], mode: 'ai' },
      { type: 'photo_read', photoId: 'p1', drafts: [detected('d1', 0.92)], note: null },
    ]);
    expect(state.openDraftId).toBe('d1');
    expect(reviewTitle(state)).toBe('New piece');
    expect(isReading(state)).toBe(false);
    expect(readingProgress(state)).toBeNull();
    // It cannot be closed while it is the only one.
    expect(reduceAddFlow(state, { type: 'draft_opened', draftId: null }).openDraftId).toBe('d1');
  });

  it('records a photo with nothing in it, with the tagger’s remark', () => {
    const state = run([
      twoPhotos,
      { type: 'photo_read', photoId: 'p1', drafts: [], note: 'No clothing is visible.' },
    ]);
    expect(state.photos[0]).toMatchObject({ status: 'nothing_found', note: 'No clothing is visible.' });
    expect(state.drafts).toEqual([]);
  });

  it('keeps the drafts in photo order when an earlier photo is read later', () => {
    const state = run([
      twoPhotos,
      {
        type: 'photo_failed',
        photoId: 'p1',
        failure: { message: 'No connection.', retryable: true, unreadable: false },
      },
      { type: 'photo_read', photoId: 'p2', drafts: [detected('late', 0.9)], note: null },
      { type: 'photo_requeued', photoIds: ['p1'], mode: 'ai' },
      {
        type: 'photo_read',
        photoId: 'p1',
        drafts: [detected('first-a', 0.9), detected('first-b', 0.9)],
        note: null,
      },
    ]);
    expect(state.drafts.map((draft) => draft.id)).toEqual(['first-a', 'first-b', 'late']);
  });

  it('keeps a failed photo and lets it be filled in by hand', () => {
    const failed = run([
      twoPhotos,
      { type: 'photo_prepared', photoId: 'p1', preparedUri: 'prep-1' },
      {
        type: 'photo_failed',
        photoId: 'p1',
        failure: { message: 'The server is busy.', retryable: true, unreadable: false },
      },
    ]);
    expect(failed.photos[0]).toMatchObject({ status: 'failed', uri: 'pick-1', preparedUri: 'prep-1' });
    expect(failed.photos[0]!.failure?.message).toBe('The server is busy.');

    const byHand = reduceAddFlow(failed, {
      type: 'photo_by_hand',
      photoId: 'p1',
      draft: { id: 'd1', form: emptyGarmentForm() },
    });
    expect(byHand.photos[0]).toMatchObject({ status: 'done', mode: 'hand', failure: null });
    expect(byHand.drafts[0]).toMatchObject({
      id: 'd1',
      photoId: 'p1',
      imageUri: 'prep-1',
      ownsImage: false,
      confidence: null,
    });
    expect(byHand.openDraftId).toBe('d1');
  });

  it('keeps the first by-hand draft open as photos come in, unless the user asks for another', () => {
    const queued = run([
      { ...twoPhotos, mode: 'hand' },
      { type: 'photo_by_hand', photoId: 'p1', draft: { id: 'd1', form: emptyGarmentForm() } },
      { type: 'photo_by_hand', photoId: 'p2', draft: { id: 'd2', form: emptyGarmentForm() } },
    ]);
    expect(queued.openDraftId).toBe('d1');

    const asked = run([
      twoPhotos,
      { type: 'photo_read', photoId: 'p1', drafts: [detected('d1', 0.9), detected('d1b', 0.9)], note: null },
      { type: 'draft_opened', draftId: 'd1' },
      { type: 'photo_read', photoId: 'p2', drafts: [], note: null },
      { type: 'photo_by_hand', photoId: 'p2', draft: { id: 'd2', form: emptyGarmentForm() }, focus: true },
    ]);
    expect(asked.openDraftId).toBe('d2');
  });

  it('closes the form of a piece that is unticked, and keeps a single piece open', () => {
    const two = run([
      twoPhotos,
      { type: 'photo_read', photoId: 'p1', drafts: [detected('d1', 0.9), detected('d2', 0.9)], note: null },
      { type: 'draft_opened', draftId: 'd1' },
    ]);
    expect(reduceAddFlow(two, { type: 'draft_keep_set', draftId: 'd1', keep: false }).openDraftId).toBeNull();
    expect(reduceAddFlow(two, { type: 'draft_keep_set', draftId: 'd2', keep: false }).openDraftId).toBe('d1');

    const one = run([
      { type: 'photos_added', photos: [{ id: 'p1', uri: 'pick-1' }], mode: 'ai' },
      { type: 'photo_read', photoId: 'p1', drafts: [detected('d1', 0.9)], note: null },
    ]);
    expect(reduceAddFlow(one, { type: 'draft_keep_set', draftId: 'd1', keep: false }).openDraftId).toBe('d1');
  });

  it('uses the photo as picked when it was never prepared', () => {
    const state = run([
      twoPhotos,
      { type: 'photo_by_hand', photoId: 'p2', draft: { id: 'd', form: emptyGarmentForm() } },
    ]);
    expect(state.drafts[0]!.imageUri).toBe('pick-2');
  });

  it('removes a photo with its drafts and forgets an open draft that went with it', () => {
    const state = run([
      twoPhotos,
      { type: 'photo_read', photoId: 'p1', drafts: [detected('d1', 0.9), detected('d2', 0.9)], note: null },
      { type: 'photo_read', photoId: 'p2', drafts: [detected('d3', 0.9), detected('d4', 0.9)], note: null },
      { type: 'draft_opened', draftId: 'd1' },
      { type: 'photo_removed', photoId: 'p1' },
    ]);
    expect(state.photos.map((photo) => photo.id)).toEqual(['p2']);
    expect(state.drafts.map((draft) => draft.id)).toEqual(['d3', 'd4']);
    expect(state.openDraftId).toBeNull();
  });

  it('goes back to asking for a source when the last photo is removed', () => {
    const state = run([
      { type: 'photos_added', photos: [{ id: 'p1', uri: 'pick-1' }], mode: 'hand' },
      { type: 'photo_removed', photoId: 'p1' },
    ]);
    expect(isChoosingSource(state)).toBe(true);
  });

  it('offers untouched by-hand photos to the tagger later, and not ones the user has started on', () => {
    const byHand = run([
      { ...twoPhotos, mode: 'hand' },
      { type: 'photo_by_hand', photoId: 'p1', draft: { id: 'd1', form: emptyGarmentForm() } },
      { type: 'photo_by_hand', photoId: 'p2', draft: { id: 'd2', form: emptyGarmentForm() } },
    ]);
    expect(photosReadableLater(byHand)).toEqual(['p1', 'p2']);

    const started = reduceAddFlow(byHand, {
      type: 'draft_changed',
      draftId: 'd1',
      form: setGarmentFormField(byHand.drafts[0]!.form, 'colors', [{ hex: '#111111', name: 'Black' }]),
    });
    expect(photosReadableLater(started)).toEqual(['p2']);

    const requeued = reduceAddFlow(started, { type: 'photo_requeued', photoIds: ['p2'], mode: 'ai' });
    expect(requeued.drafts.map((draft) => draft.id)).toEqual(['d1']);
    expect(requeued.photos[1]).toMatchObject({ status: 'queued', mode: 'ai' });
    expect(requeued.openDraftId).toBe('d1');
  });

  it('never offers a photo the tagger already read', () => {
    const state = run([
      twoPhotos,
      { type: 'photo_read', photoId: 'p1', drafts: [detected('d1', 0.9)], note: null },
    ]);
    expect(photosReadableLater(state)).toEqual([]);
  });
});

describe('a piece without a photo', () => {
  it('is one open draft with nothing to release', () => {
    const state = run([{ type: 'manual_added', draft: { id: 'm', form: emptyGarmentForm() } }]);
    expect(isChoosingSource(state)).toBe(false);
    expect(state.drafts[0]).toMatchObject({ photoId: null, imageUri: null, origin: 'hand', keep: true });
    expect(state.openDraftId).toBe('m');
    expect(reviewTitle(state)).toBe('New piece');
    expect(temporaryUris(state)).toEqual([]);
    expect(canCutOut(state.drafts[0]!)).toBe(false);
    expect(draftPictureUri(state.drafts[0]!)).toBeNull();
  });

  it('is incomplete until it has a colour', () => {
    const state = run([{ type: 'manual_added', draft: { id: 'm', form: emptyGarmentForm() } }]);
    expect(isIncomplete(state.drafts[0]!, FIXTURE_TODAY)).toBe(true);
    const coloured = setGarmentFormField(state.drafts[0]!.form, 'colors', [{ hex: '#1B2A49', name: 'Navy' }]);
    const next = reduceAddFlow(state, { type: 'draft_changed', draftId: 'm', form: coloured });
    expect(isIncomplete(next.drafts[0]!, FIXTURE_TODAY)).toBe(false);
    expect(next.drafts[0]!.form.name).toBe('Navy T-shirt');
  });
});

describe('the free limit', () => {
  const five = run([
    twoPhotos,
    {
      type: 'photo_read',
      photoId: 'p1',
      drafts: ['a', 'b', 'c', 'd', 'e'].map((id) => detected(id, 0.9)),
      note: null,
    },
  ]);
  const fates = (state: AddFlowState, remaining: number | null): string[] =>
    state.drafts.map((draft) => allocateRoom(state.drafts, remaining).get(draft.id) ?? '?');

  it('saves everything when there is no limit', () => {
    expect(fates(five, null)).toEqual(['save', 'save', 'save', 'save', 'save']);
    expect(limitNotice(five.drafts, null)).toBeNull();
  });

  it('keeps the first pieces that fit and says so before saving', () => {
    expect(fates(five, 2)).toEqual(['save', 'save', 'over_limit', 'over_limit', 'over_limit']);
    expect(draftsToSave(five, 2).map((draft) => draft.id)).toEqual(['a', 'b']);
    expect(limitNotice(five.drafts, 2)).toBe(
      'Only 2 of these 5 pieces fit in the free plan. The first 2 are selected: untick a piece to make room for another.',
    );
  });

  it('lets a later piece in when an earlier one is unticked', () => {
    const swapped = reduceAddFlow(five, { type: 'draft_keep_set', draftId: 'a', keep: false });
    expect(fates(swapped, 2)).toEqual(['skipped', 'save', 'save', 'over_limit', 'over_limit']);
    expect(limitNotice(swapped.drafts, 2)).toContain('Only 2 of these 4 pieces fit');
  });

  it('says nothing once what is ticked fits', () => {
    const trimmed = run(
      [
        { type: 'draft_keep_set', draftId: 'c', keep: false },
        { type: 'draft_keep_set', draftId: 'd', keep: false },
        { type: 'draft_keep_set', draftId: 'e', keep: false },
      ],
      five,
    );
    expect(limitNotice(trimmed.drafts, 2)).toBeNull();
    expect(draftsToSave(trimmed, 2).map((draft) => draft.id)).toEqual(['a', 'b']);
  });

  it('words one place and no place', () => {
    expect(limitNotice(five.drafts, 1)).toBe(
      'Only 1 of these 5 pieces fits in the free plan. The first one is selected: untick a piece to make room for another.',
    );
    expect(limitNotice(five.drafts, 0)).toBe('The free plan is full, so none of these can be saved.');
    expect(fates(five, 0)).toEqual(['over_limit', 'over_limit', 'over_limit', 'over_limit', 'over_limit']);
    expect(fates(five, -3)).toEqual(fates(five, 0));
  });
});

describe('cutouts', () => {
  const payload = { base64: 'AAAAAAAAAAAAAAAAAAAAAA==', mediaType: 'image/png' as const };
  const one = run([
    { type: 'photos_added', photos: [{ id: 'p1', uri: 'pick-1' }], mode: 'ai' },
    { type: 'photo_read', photoId: 'p1', drafts: [detected('d1', 0.9)], note: null },
  ]);

  it('selects the cutout when it arrives and keeps the original one tap away', () => {
    const ready = run(
      [
        { type: 'cutout_queued', draftIds: ['d1'] },
        { type: 'cutout_working', draftId: 'd1' },
        { type: 'cutout_ready', draftId: 'd1', uri: 'data:cut', payload },
      ],
      one,
    );
    expect(ready.drafts[0]!.cutout.status).toBe('ready');
    expect(ready.drafts[0]!.useCutout).toBe(true);
    expect(draftPictureUri(ready.drafts[0]!)).toBe('data:cut');
    expect(isCuttingOut(ready)).toBe(false);

    const original = reduceAddFlow(ready, { type: 'cutout_chosen', draftId: 'd1', useCutout: false });
    expect(draftPictureUri(original.drafts[0]!)).toBe('crop-d1');
    expect(canCutOut(original.drafts[0]!)).toBe(false);
  });

  it('falls back to the original when the server declines or fails, and can be asked again', () => {
    const declined = run(
      [
        { type: 'cutout_queued', draftIds: ['d1'] },
        { type: 'cutout_declined', draftId: 'd1' },
      ],
      one,
    );
    expect(declined.drafts[0]).toMatchObject({ useCutout: false, cutout: { status: 'declined' } });
    expect(draftPictureUri(declined.drafts[0]!)).toBe('crop-d1');
    expect(canCutOut(declined.drafts[0]!)).toBe(true);

    const failed = reduceAddFlow(one, { type: 'cutout_failed', draftId: 'd1', message: 'No connection.' });
    expect(failed.drafts[0]!.cutout).toEqual({ status: 'failed', message: 'No connection.' });
    expect(canCutOut(failed.drafts[0]!)).toBe(true);
  });

  it('does not queue a draft twice or one without a picture', () => {
    const queued = reduceAddFlow(one, { type: 'cutout_queued', draftIds: ['d1'] });
    expect(isCuttingOut(queued)).toBe(true);
    expect(canCutOut(queued.drafts[0]!)).toBe(false);
    const manual = run([{ type: 'manual_added', draft: { id: 'm', form: emptyGarmentForm() } }]);
    expect(reduceAddFlow(manual, { type: 'cutout_queued', draftIds: ['m'] }).drafts[0]!.cutout.status).toBe(
      'none',
    );
  });

  it('ignores choosing a cutout that does not exist', () => {
    expect(
      reduceAddFlow(one, { type: 'cutout_chosen', draftId: 'd1', useCutout: true }).drafts[0]!.useCutout,
    ).toBe(false);
  });
});

describe('temporary files', () => {
  const state = run([
    twoPhotos,
    { type: 'photo_prepared', photoId: 'p1', preparedUri: 'prep-1' },
    {
      type: 'photo_read',
      photoId: 'p1',
      drafts: [detected('d1', 0.9), detected('whole', 0.9, null)],
      note: null,
    },
    { type: 'photo_by_hand', photoId: 'p2', draft: { id: 'd2', form: emptyGarmentForm() } },
  ]);

  it('lists every file once: picks, prepared copies and crops', () => {
    expect(temporaryUris(state).sort()).toEqual(['crop-d1', 'pick-1', 'pick-2', 'prep-1']);
  });

  it('lists the files of one photo for when it is removed', () => {
    expect(temporaryUrisOfPhoto(state, 'p1').sort()).toEqual(['crop-d1', 'pick-1', 'prep-1']);
    expect(temporaryUrisOfPhoto(state, 'p2')).toEqual(['pick-2']);
    expect(temporaryUrisOfPhoto(state, 'nope')).toEqual([]);
  });
});

describe('saving', () => {
  it('tracks the save and words the button and the confirmation', () => {
    const saving = reduceAddFlow(INITIAL_ADD_FLOW, { type: 'save_started' });
    expect(saving.save).toEqual({ status: 'saving' });
    const failed = reduceAddFlow(saving, { type: 'save_failed', message: 'The photo could not be saved.' });
    expect(failed.save).toEqual({ status: 'failed', message: 'The photo could not be saved.' });
    expect(reduceAddFlow(failed, { type: 'save_cleared' }).save).toEqual({ status: 'idle' });
    expect(reduceAddFlow(INITIAL_ADD_FLOW, { type: 'save_cleared' })).toBe(INITIAL_ADD_FLOW);

    expect(saveLabel(0)).toBe('Nothing to save');
    expect(saveLabel(1)).toBe('Save piece');
    expect(saveLabel(4)).toBe('Save 4 pieces');
    expect(savedMessage(['Navy blazer'])).toBe('Navy blazer added');
    expect(savedMessage(['a', 'b', 'c'])).toBe('3 pieces added');
  });

  it('shows a draft’s errors once asked to', () => {
    const state = run([
      { type: 'manual_added', draft: { id: 'm', form: emptyGarmentForm() } },
      { type: 'draft_errors_shown', draftId: 'm' },
    ]);
    expect(state.drafts[0]!.showErrors).toBe(true);
  });
});

describe('piece facts', () => {
  it('lists what matters, leaving out the usual', () => {
    expect(factChips(blazer).map((chip) => chip.label)).toEqual([
      'Blazer',
      'Navy',
      'Wool',
      'Business',
      'Medium warmth',
      'All year',
    ]);
    expect(factChips(blazer).find((chip) => chip.key === 'color-0')?.color).toBe('#1B2A49');
  });

  it('adds pattern, fit and waterproof when they are not the default', () => {
    const shell = byName(wardrobe, 'Navy rain shell');
    expect(factChips(shell).map((chip) => chip.key)).toContain('waterproof');
    const stripes = byName(wardrobe, 'Navy striped long-sleeve');
    const labels = factChips(stripes).map((chip) => chip.label);
    expect(labels).toContain('Striped');
    expect(labels.slice(1, 3)).toEqual(['Navy', 'White']);
    const slim = byName(wardrobe, 'White dress shirt');
    expect(factChips(slim).map((chip) => chip.label)).toContain('Slim fit');
  });
});

describe('wear figures', () => {
  it('says only that a piece is unworn when it has no price', () => {
    expect(wearStats(tee, 0, null, FIXTURE_TODAY)).toEqual([{ key: 'wears', value: '0', label: 'Wears' }]);
  });

  it('shows the price instead of a cost per wear before the first wear', () => {
    expect(wearStats({ price: 120 }, 0, null, FIXTURE_TODAY)).toEqual([
      { key: 'wears', value: '0', label: 'Wears' },
      { key: 'cost', value: '120', label: 'Price', caption: 'Cost per wear starts with the first wear' },
    ]);
  });

  it('divides the price by the wears', () => {
    expect(wearStats({ price: 120 }, 8, '2026-12-12', FIXTURE_TODAY)).toEqual([
      { key: 'wears', value: '8', label: 'Wears' },
      { key: 'last-worn', value: '3 days ago', label: 'Last worn' },
      { key: 'cost', value: '15', label: 'Cost per wear', caption: 'Paid 120' },
    ]);
  });

  it('uses the singular and capitalises a relative day', () => {
    const stats = wearStats({ price: null }, 1, FIXTURE_TODAY, FIXTURE_TODAY);
    expect(stats).toEqual([
      { key: 'wears', value: '1', label: 'Wear' },
      { key: 'last-worn', value: 'Today', label: 'Last worn' },
    ]);
  });

  it('treats a nonsense count as zero', () => {
    expect(wearStats({ price: null }, Number.NaN, null, FIXTURE_TODAY)[0]?.value).toBe('0');
  });
});

describe('outfits and details of a piece', () => {
  const outfit = (id: string, itemIds: string[], createdAt: string): Outfit => ({
    id,
    name: id,
    itemIds,
    occasion: null,
    source: 'manual',
    rationale: null,
    favorite: false,
    createdAt,
    updatedAt: createdAt,
  });

  it('finds the saved outfits a piece is in, newest first', () => {
    const outfits = [
      outfit('old', [blazer.id, tee.id], '2026-11-01T08:00:00.000Z'),
      outfit('other', [tee.id, 'x'], '2026-11-02T08:00:00.000Z'),
      outfit('new', ['y', blazer.id], '2026-12-01T08:00:00.000Z'),
    ];
    expect(outfitsContaining(outfits, blazer.id).map((entry) => entry.id)).toEqual(['new', 'old']);
    expect(outfitsContaining(outfits, 'nobody')).toEqual([]);
  });

  it('heads the section by the count', () => {
    expect(outfitsHeading(0)).toBe('Saved outfits');
    expect(outfitsHeading(1)).toBe('In 1 saved outfit');
    expect(outfitsHeading(3)).toBe('In 3 saved outfits');
  });

  it('only lets go of a stored photo no other piece uses', () => {
    const shared = [
      { id: 'a', imageRef: 'ref-1' },
      { id: 'b', imageRef: 'ref-1' },
      { id: 'c', imageRef: 'ref-2' },
    ];
    expect(isImageUnshared(shared, 'a', 'ref-1')).toBe(false);
    expect(isImageUnshared(shared, 'c', 'ref-2')).toBe(true);
  });

  it('lists only the optional details that are filled in', () => {
    expect(detailRows({ brand: null, price: null, purchasedOn: null })).toEqual([]);
    expect(detailRows({ brand: 'Atelier', price: 1240.5, purchasedOn: '2026-03-04' })).toEqual([
      { key: 'brand', label: 'Brand', value: 'Atelier' },
      { key: 'price', label: 'Price', value: '1,240.50' },
      { key: 'purchased-on', label: 'Bought', value: '4 March 2026' },
    ]);
    expect(formatPurchaseDay('2025-12-31')).toBe('31 December 2025');
  });
});
