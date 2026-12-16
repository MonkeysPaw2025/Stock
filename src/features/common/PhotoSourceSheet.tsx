import { Banner, Divider, ListRow, Sheet } from '@/ui';

import type { PhotoSource } from './photoProblems';
import type { PhotoPicker } from './usePhotoPicker';

/** What the user chose in a {@link PhotoSourceSheet}. */
export type PhotoSourceChoice = PhotoSource | 'none';

/** Props for {@link PhotoSourceSheet}. */
export interface PhotoSourceSheetProps {
  visible: boolean;
  /** Set `visible` to `false`. */
  onClose: () => void;
  /**
   * Called with the choice. The sheet does not close itself: close it here, then open the
   * picker (`photos.pick(choice)`), so the system picker is not opened from under a closing sheet.
   */
  onSelect: (choice: PhotoSourceChoice) => void;
  /** Offer a way on without a photo. Defaults to `false`. */
  allowNone?: boolean;
  /** Label of the "no photo" row. Defaults to "Continue without a photo". */
  noneLabel?: string;
  /** What the "no photo" row leads to, as its second line. */
  noneDescription?: string;
  /** Sheet title. Defaults to "Add a photo". */
  title?: string;
  /** One line under the title: what the photo should show. */
  description?: string;
  testID?: string;
}

/**
 * Asks where a photo should come from: the camera, the library, or (optionally) nowhere. Only
 * asks; pass the answer to `usePhotoPicker().pick`.
 */
export function PhotoSourceSheet({
  visible,
  onClose,
  onSelect,
  allowNone = false,
  noneLabel = 'Continue without a photo',
  noneDescription,
  title = 'Add a photo',
  description,
  testID = 'photo-source-sheet',
}: PhotoSourceSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title} description={description} testID={testID}>
      <ListRow
        title="Take a photo"
        subtitle="Use the camera now"
        icon="camera-outline"
        onPress={() => onSelect('camera')}
        testID={`${testID}-camera`}
      />
      <Divider inset={34} />
      <ListRow
        title="Choose from library"
        subtitle="Pick a photo you already have"
        icon="images-outline"
        onPress={() => onSelect('library')}
        testID={`${testID}-library`}
      />
      {allowNone ? (
        <>
          <Divider inset={34} />
          <ListRow
            title={noneLabel}
            subtitle={noneDescription}
            icon="create-outline"
            onPress={() => onSelect('none')}
            testID={`${testID}-none`}
          />
        </>
      ) : null}
    </Sheet>
  );
}

/** Props for {@link PhotoProblemNotice}. */
export interface PhotoProblemNoticeProps {
  /** The screen's picker, from `usePhotoPicker()`. */
  photos: Pick<PhotoPicker, 'problem' | 'resolveProblem' | 'clearProblem'>;
  /**
   * Called with photos when the fix was another pick that succeeded ("Try again" after a
   * refused permission), and with an empty list when the fix asks for another photo, so the
   * screen can show its source sheet again.
   */
  onResolved?: (result: { photos: Awaited<ReturnType<PhotoPicker['pick']>>; chooseAnother: boolean }) => void;
  testID?: string;
}

/**
 * Shows the picker's current problem with the action that fixes it: try again, open the system
 * settings, or choose another photo. Renders nothing when there is no problem.
 */
export function PhotoProblemNotice({
  photos,
  onResolved,
  testID = 'photo-problem',
}: PhotoProblemNoticeProps) {
  const { problem } = photos;
  if (problem === null) return null;
  return (
    <Banner
      tone={problem.code === 'permission_denied' ? 'warning' : 'danger'}
      title={problem.title}
      message={problem.message}
      action={{
        label: problem.fixLabel,
        onPress: () => {
          const chooseAnother = problem.fix === 'choose_another';
          void photos.resolveProblem().then((picked) => onResolved?.({ photos: picked, chooseAnother }));
        },
        testID: `${testID}-fix`,
      }}
      onDismiss={photos.clearProblem}
      testID={testID}
    />
  );
}
