import { StyleSheet, View } from 'react-native';

import { createThemedStyles } from '@/theme';
import { Button, Card, IconButton, Spinner, Text } from '@/ui';

import type { FlowPhoto } from './addFlow';
import { TemporaryPicture } from './DraftPicture';

/** Props for {@link PhotoCard}. */
export interface PhotoCardProps {
  photo: FlowPhoto;
  onRetry: () => void;
  onFillByHand: () => void;
  onRemove: () => void;
  /** Prefix of every testID in the card, for example `photo-0`. */
  testID: string;
}

const THUMBNAIL = 72;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
    text: { flex: 1, minWidth: 0, gap: theme.spacing.xxs, paddingTop: theme.spacing.xxs },
    working: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: THUMBNAIL },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, paddingTop: theme.spacing.md },
    remove: { marginTop: -theme.spacing.sm, marginRight: -theme.spacing.sm },
  }),
);

/**
 * A photo that has not become a piece: waiting, being read, read with nothing found, or failed.
 * The photo is always kept on screen, and a failure offers what can still be done with it: try
 * again, fill the piece in by hand, or let the photo go.
 */
export function PhotoCard({ photo, onRetry, onFillByHand, onRemove, testID }: PhotoCardProps) {
  const styles = useStyles();
  const picture = <TemporaryPicture uri={photo.preparedUri ?? photo.uri} size={THUMBNAIL} fit="cover" />;

  if (photo.status === 'queued' || photo.status === 'working') {
    const label =
      photo.status === 'queued'
        ? 'Waiting its turn'
        : photo.mode === 'ai'
          ? 'Reading the photo'
          : 'Getting the photo ready';
    return (
      <Card padding="lg" testID={testID}>
        <View style={styles.row}>
          {picture}
          <View style={[styles.text, styles.working]} accessibilityLiveRegion="polite">
            {photo.status === 'working' ? <Spinner size="small" label={label} /> : null}
            <Text variant="label" tone="muted" testID={`${testID}-status`}>
              {label}
            </Text>
          </View>
          <IconButton
            icon="close"
            size="sm"
            tone="muted"
            accessibilityLabel="Remove this photo"
            onPress={onRemove}
            style={styles.remove}
            testID={`${testID}-remove`}
          />
        </View>
      </Card>
    );
  }

  const nothingFound = photo.status === 'nothing_found';
  const failure = photo.failure;
  const title = nothingFound
    ? 'No clothing found'
    : failure?.unreadable
      ? 'This file cannot be used'
      : 'This photo was not read';
  const message = nothingFound
    ? (photo.note ?? 'The photo does not seem to show a piece of clothing.')
    : (failure?.message ?? 'Something went wrong with this photo.');
  const canRetry = !nothingFound && failure?.retryable === true;
  const canFillIn = nothingFound || failure?.unreadable !== true;

  return (
    <Card padding="lg" testID={testID}>
      <View style={styles.row}>
        {picture}
        <View style={styles.text} role="alert">
          <Text variant="bodyStrong" testID={`${testID}-status`}>
            {title}
          </Text>
          <Text variant="caption" tone="muted" testID={`${testID}-message`}>
            {message}
          </Text>
        </View>
        <IconButton
          icon="close"
          size="sm"
          tone="muted"
          accessibilityLabel="Remove this photo"
          onPress={onRemove}
          style={styles.remove}
          testID={`${testID}-remove`}
        />
      </View>
      {canRetry || canFillIn ? (
        <View style={styles.actions}>
          {canRetry ? (
            <Button
              label="Try again"
              icon="refresh"
              variant="secondary"
              size="sm"
              onPress={onRetry}
              testID={`${testID}-retry`}
            />
          ) : null}
          {canFillIn ? (
            <Button
              label="Fill in by hand"
              icon="create-outline"
              variant={canRetry ? 'ghost' : 'secondary'}
              size="sm"
              onPress={onFillByHand}
              testID={`${testID}-by-hand`}
            />
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}
