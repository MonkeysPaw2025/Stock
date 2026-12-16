import { useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import type { GarmentColor, StyleProfile } from '@/shared/domain';
import {
  FIT_LABELS,
  FITS,
  GOAL_LABELS,
  GOALS,
  PRESENTATION_LABELS,
  PRESENTATIONS,
  VIBE_LABELS,
  VIBES,
} from '@/shared/taxonomy';
import type { Fit, Goal, Presentation, Vibe } from '@/shared/taxonomy';
import { isStoreValidationError, useProfileStore } from '@/state';
import type { ProfilePatch } from '@/state';
import { createThemedStyles } from '@/theme';
import { Button, ChipGroup, ColorPicker, Row, Sheet, Text, TextField, useToast } from '@/ui';
import type { ChipOption } from '@/ui';

import {
  cleanDisplayName,
  MAX_NAME_LENGTH,
  MAX_PROFILE_COLORS,
  MAX_VIBES,
  profileColors,
  withAvoidedColors,
  withLikedColors,
} from './profileLogic';
import { WeekEditor } from './WeekEditor';

/** The part of the profile a sheet edits. */
export type ProfileFacet = 'name' | 'presentation' | 'vibes' | 'goals' | 'fit' | 'liked' | 'avoided' | 'week';

/** Props for {@link ProfileEditSheet}. */
export interface ProfileEditSheetProps {
  /** Which part to edit. Kept while the sheet closes, so its content does not change on the way out. */
  facet: ProfileFacet;
  visible: boolean;
  /** Set `visible` to `false`. */
  onClose: () => void;
}

const TITLES: Record<ProfileFacet, { title: string; description: string }> = {
  name: { title: 'Your name', description: 'Only shown here. It never leaves this device.' },
  presentation: { title: 'How you dress', description: 'So advice fits the kind of wardrobe you have.' },
  vibes: { title: 'Style words', description: 'Up to four. Outfit picks lean towards them.' },
  goals: { title: 'What you want from this', description: 'As many as apply.' },
  fit: { title: 'Fit you prefer', description: 'The starting point when you add a piece.' },
  liked: { title: 'Colours you like', description: 'Up to eight. Outfits with them score a little higher.' },
  avoided: { title: 'Colours you avoid', description: 'Up to eight. Outfits built on them score lower.' },
  week: {
    title: 'Your usual week',
    description: 'What each day normally calls for. Today starts from this.',
  },
};

const PRESENTATION_OPTIONS: readonly ChipOption<Presentation>[] = PRESENTATIONS.map((value) => ({
  value,
  label: PRESENTATION_LABELS[value],
  testID: `profile-presentation-${value}`,
}));
const VIBE_OPTIONS: readonly ChipOption<Vibe>[] = VIBES.map((value) => ({
  value,
  label: VIBE_LABELS[value],
  testID: `profile-vibe-${value}`,
}));
const GOAL_OPTIONS: readonly ChipOption<Goal>[] = GOALS.map((value) => ({
  value,
  label: GOAL_LABELS[value],
  testID: `profile-goal-${value}`,
}));
const FIT_OPTIONS: readonly ChipOption<Fit>[] = FITS.map((value) => ({
  value,
  label: FIT_LABELS[value],
  testID: `profile-fit-${value}`,
}));

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    body: { gap: theme.spacing.lg, paddingBottom: theme.spacing.sm },
    grow: { flex: 1, minWidth: 0 },
  }),
);

const toColors = (hexes: readonly string[]): GarmentColor[] => profileColors(hexes);

/** The name field keeps its own text until it is saved. Mounted afresh each time the sheet opens. */
function NameEditor({ initial, onDone }: { initial: string | null; onDone: () => void }) {
  const styles = useStyles();
  const [text, setText] = useState(initial ?? '');
  const next = cleanDisplayName(text);
  const changed = next !== initial;

  const save = (): void => {
    useProfileStore.getState().updateProfile({ displayName: next });
    onDone();
  };

  return (
    <View style={styles.body}>
      <TextField
        label="Name"
        value={text}
        onChangeText={setText}
        placeholder="What should the app call you"
        maxLength={MAX_NAME_LENGTH}
        showCount
        autoCapitalize="words"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={save}
        testID="profile-name-input"
      />
      <Row gap="sm">
        {initial !== null ? (
          <Button
            label="Remove"
            variant="secondary"
            onPress={() => {
              useProfileStore.getState().updateProfile({ displayName: null });
              onDone();
            }}
            style={styles.grow}
            testID="profile-name-remove"
          />
        ) : null}
        <Button
          label="Save"
          disabled={!changed}
          onPress={save}
          style={styles.grow}
          testID="profile-name-save"
        />
      </Row>
    </View>
  );
}

/**
 * The editor for one part of the style profile, as a sheet over the profile screen. Every
 * change is stored as it is made, so there is nothing to save and nothing to lose; the name is
 * the one exception, because half a name is not a name.
 */
export function ProfileEditSheet({ facet, visible, onClose }: ProfileEditSheetProps) {
  const styles = useStyles();
  const toast = useToast();
  const profile = useProfileStore((state) => state.profile);
  const copy = TITLES[facet];

  const update = (patch: ProfilePatch): void => {
    try {
      useProfileStore.getState().updateProfile(patch);
    } catch (error) {
      // Under an open sheet a toast would be hidden; close first.
      onClose();
      toast.show({
        message: isStoreValidationError(error) ? error.message : 'That could not be saved.',
        tone: 'danger',
      });
    }
  };
  const colorPatch = (next: Pick<StyleProfile, 'likedColors' | 'avoidedColors'>): void => update(next);

  let content: ReactNode;
  switch (facet) {
    case 'name':
      content = <NameEditor key={profile.displayName ?? ''} initial={profile.displayName} onDone={onClose} />;
      break;
    case 'presentation':
      content = (
        <ChipGroup
          options={PRESENTATION_OPTIONS}
          value={profile.presentation}
          onChange={(next) => (next === null ? undefined : update({ presentation: next }))}
          accessibilityLabel="How you dress"
          testID="profile-presentation"
        />
      );
      break;
    case 'vibes':
      content = (
        <>
          <ChipGroup
            multiple
            max={MAX_VIBES}
            options={VIBE_OPTIONS}
            value={profile.vibes}
            onChange={(next) => update({ vibes: next })}
            accessibilityLabel="Style words"
            testID="profile-vibes"
          />
          <Text variant="caption" tone="muted" testID="profile-vibes-count">
            {profile.vibes.length === MAX_VIBES
              ? 'That is four. Take one off to pick another.'
              : `${profile.vibes.length} of ${MAX_VIBES} picked`}
          </Text>
        </>
      );
      break;
    case 'goals':
      content = (
        <ChipGroup
          multiple
          options={GOAL_OPTIONS}
          value={profile.goals}
          onChange={(next) => update({ goals: next })}
          accessibilityLabel="Goals"
          testID="profile-goals"
        />
      );
      break;
    case 'fit':
      content = (
        <ChipGroup
          options={FIT_OPTIONS}
          value={profile.fitPreference}
          onChange={(next) => (next === null ? undefined : update({ fitPreference: next }))}
          accessibilityLabel="Fit you prefer"
          testID="profile-fit"
        />
      );
      break;
    case 'liked':
      content = (
        <>
          <ColorPicker
            multiple
            max={MAX_PROFILE_COLORS}
            value={toColors(profile.likedColors)}
            onChange={(next) =>
              colorPatch(
                withLikedColors(
                  profile,
                  next.map((color) => color.hex),
                ),
              )
            }
            accessibilityLabel="Colours you like"
            testID="profile-liked"
          />
          <Text variant="caption" tone="muted">
            Picking a colour here takes it off your avoid list.
          </Text>
        </>
      );
      break;
    case 'avoided':
      content = (
        <>
          <ColorPicker
            multiple
            max={MAX_PROFILE_COLORS}
            value={toColors(profile.avoidedColors)}
            onChange={(next) =>
              colorPatch(
                withAvoidedColors(
                  profile,
                  next.map((color) => color.hex),
                ),
              )
            }
            accessibilityLabel="Colours you avoid"
            testID="profile-avoided"
          />
          <Text variant="caption" tone="muted">
            Picking a colour here takes it off the colours you like.
          </Text>
        </>
      );
      break;
    case 'week':
      content = (
        <WeekEditor
          value={profile.weekdayOccasions}
          onChange={(next) => update({ weekdayOccasions: next })}
          testID="profile-week"
        />
      );
      break;
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={copy.title}
      description={copy.description}
      footer={
        facet === 'name' ? undefined : (
          <Button label="Done" fullWidth onPress={onClose} testID="profile-edit-done" />
        )
      }
      testID={`profile-edit-${facet}`}
    >
      {facet === 'name' ? content : <View style={styles.body}>{content}</View>}
    </Sheet>
  );
}
