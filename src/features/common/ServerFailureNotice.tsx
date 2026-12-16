import { Banner } from '@/ui';

import type { ApiFailure } from './aiAvailability';

/** Props for {@link ServerFailureNotice}. */
export interface ServerFailureNoticeProps {
  failure: ApiFailure;
  /** Sends the same request again. Offered when that can help. */
  onRetry: () => void;
  /** Lets the user give a different photo. Offered when the photo was the problem. */
  onNewPhoto: () => void;
  /** Label of the "different photo" action. */
  newPhotoLabel?: string;
  testID?: string;
}

/**
 * A failed call to the AI server, with the one action that helps. A photo that does not show
 * what was asked for is not an error of the app: it gets the server's own sentence, a calmer
 * tone and a way to choose another. Anything else that can be retried gets "Try again".
 * What the user entered stays where it is either way.
 */
export function ServerFailureNotice({
  failure,
  onRetry,
  onNewPhoto,
  newPhotoLabel = 'Choose another photo',
  testID = 'ai-failure',
}: ServerFailureNoticeProps) {
  if (failure.needsNewInput) {
    return (
      <Banner
        tone="warning"
        title="That photo will not work"
        message={failure.message}
        action={{ label: newPhotoLabel, onPress: onNewPhoto, testID: `${testID}-new-photo` }}
        testID={testID}
      />
    );
  }
  return (
    <Banner
      tone="danger"
      title="The AI stylist could not answer"
      message={failure.message}
      action={
        failure.retryable ? { label: 'Try again', onPress: onRetry, testID: `${testID}-retry` } : undefined
      }
      testID={testID}
    />
  );
}
