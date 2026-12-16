import { Pressable, StyleSheet, View } from 'react-native';

import { GarmentForm, garmentSubtitle, pressOpacity, spaceKey, validateGarmentForm } from '@/features/common';
import type { GarmentFormValue, PressState } from '@/features/common';
import type { DayKey } from '@/shared/domain';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import { Banner, Button, Card, Icon, Text } from '@/ui';
import type { IconName } from '@/ui';

import { canCutOut, draftPictureUri, reviewPhrase } from './addFlow';
import type { DraftFate, FlowDraft } from './addFlow';
import { CutoutChooser, DraftPicture } from './DraftPicture';

/** Props for {@link DraftCard}. */
export interface DraftCardProps {
  draft: FlowDraft;
  /** What saving would do with this draft. */
  fate: DraftFate;
  /**
   * `single` is the only piece in the flow: always open, no frame, nothing to tick. `list` is
   * one of several: a compact card that opens for editing.
   */
  layout: 'single' | 'list';
  /** Whether the form is showing. Ignored for `single`, which is always open. */
  open: boolean;
  today: DayKey;
  /** Whether removing the background can be offered at all. */
  cutoutOffered: boolean;
  onChange: (form: GarmentFormValue) => void;
  /** The user says the tagger's reading is right. */
  onAccept: () => void;
  onKeepChange: (keep: boolean) => void;
  onOpen: () => void;
  onClose: () => void;
  onRequestCutout: () => void;
  onChooseCutout: (useCutout: boolean) => void;
  /** Prefix of every testID in the card, for example `draft-0`. */
  testID: string;
}

const THUMBNAIL = 72;
const PORTRAIT = 112;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    single: { gap: theme.spacing.xl },
    body: { gap: theme.spacing.xl },
    listBody: { gap: theme.spacing.xl, paddingTop: theme.spacing.lg },
    summary: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
    summaryText: { flex: 1, minWidth: 0, gap: theme.spacing.xxs, paddingTop: theme.spacing.xxs },
    dimmed: { opacity: 0.5 },
    status: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: theme.spacing.xs + 2,
      paddingTop: theme.spacing.xs,
    },
    statusIcon: { paddingTop: 1 },
    statusText: { flex: 1, minWidth: 0 },
    keep: {
      width: HIT_TARGET,
      height: HIT_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: -theme.spacing.sm,
      marginRight: -theme.spacing.sm,
    },
    disc: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: theme.colors.textMuted,
    },
    discOn: { borderColor: theme.colors.accent, backgroundColor: theme.colors.accent },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, paddingTop: theme.spacing.md },
    portrait: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.lg },
    portraitText: { flex: 1, minWidth: 0, gap: theme.spacing.md, alignItems: 'flex-start' },
    picture: { gap: theme.spacing.md },
    cutoutRow: { gap: theme.spacing.sm, alignItems: 'flex-start' },
  }),
);

interface Status {
  icon: IconName;
  tone: 'muted' | 'warning' | 'accent';
  text: string;
}

/** The one line under a draft's name that says where it stands. `null` when there is nothing to say. */
function statusOf(draft: FlowDraft, fate: DraftFate, incomplete: boolean): Status | null {
  if (fate === 'skipped')
    return { icon: 'remove-circle-outline', tone: 'muted', text: 'Not saving this one' };
  if (fate === 'over_limit') {
    return {
      icon: 'alert-circle',
      tone: 'warning',
      text: 'No room in the free plan. Untick another piece to save this one.',
    };
  }
  if (incomplete) {
    return {
      icon: 'alert-circle',
      tone: 'warning',
      text:
        draft.form.colors.length === 0
          ? 'Needs a colour before it can be saved'
          : 'Needs a few details before it can be saved',
    };
  }
  if (draft.review.length > 0) {
    return {
      icon: 'alert-circle',
      tone: 'warning',
      text: `Hard to read. Check the ${reviewPhrase(draft.review)}.`,
    };
  }
  if (draft.origin === 'ai') return { icon: 'sparkles-outline', tone: 'muted', text: 'Read from the photo' };
  return null;
}

function StatusLine({ status, testID }: { status: Status; testID: string }) {
  const styles = useStyles();
  return (
    <View style={styles.status} testID={testID}>
      <View style={styles.statusIcon}>
        <Icon name={status.icon} size={15} tone={status.tone} />
      </View>
      <Text variant="caption" tone="muted" style={styles.statusText}>
        {status.text}
      </Text>
    </View>
  );
}

/**
 * One piece on its way into the wardrobe: its picture, what it was read as (or what the user
 * has filled in), anything that needs a look, and the form to fix it.
 */
export function DraftCard({
  draft,
  fate,
  layout,
  open,
  today,
  cutoutOffered,
  onChange,
  onAccept,
  onKeepChange,
  onOpen,
  onClose,
  onRequestCutout,
  onChooseCutout,
  testID,
}: DraftCardProps) {
  const styles = useStyles();
  const checked = validateGarmentForm(draft.form, { today });
  const incomplete = !checked.ok;
  const errors = draft.showErrors && !checked.ok ? checked.errors : null;
  const status = statusOf(draft, fate, incomplete);
  const name = draft.form.name.trim() || 'Unnamed piece';
  const needsReview = draft.review.length > 0;
  const pictureUri = draftPictureUri(draft);

  const cutoutBusy = draft.cutout.status === 'queued' || draft.cutout.status === 'working';
  const cutoutButton =
    cutoutOffered && (canCutOut(draft) || cutoutBusy) ? (
      <Button
        label={draft.cutout.status === 'failed' ? 'Try the background again' : 'Remove background'}
        icon="cut-outline"
        variant="secondary"
        size="sm"
        loading={cutoutBusy}
        onPress={onRequestCutout}
        testID={`${testID}-cutout`}
      />
    ) : null;
  const cutoutNote =
    draft.cutout.status === 'declined'
      ? 'The background is too busy to remove cleanly, so the original is kept.'
      : draft.cutout.status === 'failed'
        ? draft.cutout.message
        : cutoutBusy
          ? 'Removing the background. The original stays available.'
          : null;

  // In a closed card the picture's story is one quiet line; the open card shows it in full.
  const pictureNote =
    draft.cutout.status === 'ready'
      ? draft.useCutout
        ? 'Background removed'
        : 'Original photo kept'
      : cutoutNote;

  const cutoutControls =
    cutoutButton !== null || cutoutNote !== null ? (
      <View style={styles.cutoutRow}>
        {cutoutButton}
        {cutoutNote !== null ? (
          <Text
            variant="caption"
            tone={draft.cutout.status === 'failed' ? 'danger' : 'muted'}
            accessibilityLiveRegion="polite"
            testID={`${testID}-cutout-note`}
          >
            {cutoutNote}
          </Text>
        ) : null}
      </View>
    ) : null;

  const chooser =
    draft.cutout.status === 'ready' && draft.imageUri !== null ? (
      <CutoutChooser
        originalUri={draft.imageUri}
        cutoutUri={draft.cutout.uri}
        useCutout={draft.useCutout}
        onChange={onChooseCutout}
        testID={`${testID}-picture`}
      />
    ) : null;

  const review = needsReview ? (
    <Banner
      tone="warning"
      title="Check this one"
      message={`The photo was hard to read, so the ${reviewPhrase(draft.review)} ${
        draft.review.length === 1 ? 'is' : 'are'
      } a best guess. Change what is off.`}
      action={{ label: 'It looks right', onPress: onAccept, testID: `${testID}-accept` }}
      testID={`${testID}-review`}
    />
  ) : null;

  const form = (
    <GarmentForm
      value={draft.form}
      onChange={onChange}
      errors={errors}
      review={draft.review}
      bleed="lg"
      testID={`${testID}-form`}
    />
  );

  if (layout === 'single') {
    return (
      <View style={styles.single} testID={testID}>
        {draft.imageUri !== null ? (
          <View style={styles.picture}>
            {chooser ?? (
              <View style={styles.portrait}>
                <DraftPicture uri={pictureUri} form={draft.form} size={PORTRAIT} testID={`${testID}-thumb`} />
                <View style={styles.portraitText}>
                  {status ? <StatusLine status={status} testID={`${testID}-status`} /> : null}
                  {cutoutControls}
                </View>
              </View>
            )}
            {chooser !== null && status ? <StatusLine status={status} testID={`${testID}-status`} /> : null}
          </View>
        ) : (
          <View style={styles.portrait}>
            <DraftPicture uri={null} form={draft.form} size={PORTRAIT} testID={`${testID}-thumb`} />
            <View style={styles.portraitText}>
              <Text variant="caption" tone="muted">
                No photo. The piece gets a drawing in its colour, and you can add a photo later.
              </Text>
            </View>
          </View>
        )}
        {review}
        {form}
      </View>
    );
  }

  const kept = fate !== 'skipped';
  return (
    <Card padding="lg" testID={testID}>
      <View style={styles.summary}>
        <View style={kept ? undefined : styles.dimmed}>
          <DraftPicture uri={pictureUri} form={draft.form} size={THUMBNAIL} testID={`${testID}-thumb`} />
        </View>
        <View style={styles.summaryText}>
          <Text
            variant="bodyStrong"
            numberOfLines={2}
            tone={kept ? 'default' : 'muted'}
            testID={`${testID}-name`}
          >
            {name}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {garmentSubtitle(draft.form)}
          </Text>
          {status && !(open && needsReview && kept) ? (
            <StatusLine status={status} testID={`${testID}-status`} />
          ) : null}
          {!open && kept && pictureNote !== null ? (
            <StatusLine
              status={{ icon: 'cut-outline', tone: 'muted', text: pictureNote }}
              testID={`${testID}-picture-note`}
            />
          ) : null}
        </View>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`Save ${name}`}
          accessibilityState={{ checked: draft.keep }}
          aria-checked={draft.keep}
          {...spaceKey(() => onKeepChange(!draft.keep))}
          onPress={() => onKeepChange(!draft.keep)}
          style={(state: PressState) => [styles.keep, { opacity: pressOpacity(state) }]}
          testID={`${testID}-keep`}
        >
          <View style={[styles.disc, draft.keep && styles.discOn]}>
            {draft.keep ? <Icon name="checkmark" size={16} tone="onAccent" /> : null}
          </View>
        </Pressable>
      </View>

      {open ? (
        <View style={styles.listBody}>
          {draft.imageUri !== null && (chooser !== null || cutoutControls !== null) ? (
            <View style={styles.picture}>
              {chooser}
              {cutoutControls}
            </View>
          ) : null}
          {review}
          {form}
          <Button label="Done" variant="secondary" fullWidth onPress={onClose} testID={`${testID}-done`} />
        </View>
      ) : kept ? (
        <View style={styles.actions}>
          <Button
            label={incomplete ? 'Add details' : 'Edit'}
            icon="create-outline"
            variant="secondary"
            size="sm"
            accessibilityLabel={`${incomplete ? 'Add details to' : 'Edit'} ${name}`}
            onPress={onOpen}
            testID={`${testID}-edit`}
          />
          {needsReview ? (
            <Button
              label="It looks right"
              variant="ghost"
              size="sm"
              onPress={onAccept}
              testID={`${testID}-accept`}
            />
          ) : null}
          {draft.cutout.status === 'ready' ? (
            <Button
              label={draft.useCutout ? 'Use the original' : 'Use the cut-out'}
              variant="ghost"
              size="sm"
              onPress={() => onChooseCutout(!draft.useCutout)}
              testID={`${testID}-picture-toggle`}
            />
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}
