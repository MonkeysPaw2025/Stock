import { useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Level } from '@/shared/domain';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  FIT_LABELS,
  FITS,
  FORMALITY_LABELS,
  MATERIAL_LABELS,
  MATERIALS,
  PATTERN_LABELS,
  PATTERNS,
  SEASON_LABELS,
  SEASONS,
  subcategoriesFor,
  WARMTH_LABELS,
} from '@/shared/taxonomy';
import type { Category, Fit, Material, Pattern, Season, Subcategory } from '@/shared/taxonomy';
import { createThemedStyles } from '@/theme';
import type { SpacingKey } from '@/theme';
import {
  Badge,
  Button,
  ChipGroup,
  ColorPicker,
  Icon,
  LevelPicker,
  Stack,
  Text,
  TextField,
  ToggleRow,
} from '@/ui';
import type { ChipOption } from '@/ui';

import { seasonsLabel, warmthLabel } from './format';
import {
  emptyGarmentForm,
  formatDateInput,
  GARMENT_FORM_GROUPS,
  groupHasError,
  isSameGarmentForm,
  setGarmentFormField,
  suggestGarmentName,
  validateGarmentForm,
} from './garmentForm';
import type {
  GarmentFormErrors,
  GarmentFormField,
  GarmentFormFieldValue,
  GarmentFormGroup,
  GarmentFormResult,
  GarmentFormValue,
  ValidateGarmentFormOptions,
} from './garmentForm';
import { expandedProps, pressOpacity } from './pressable';
import type { PressState } from './pressable';
import { getToday } from './useDayContext';

// ---------------------------------------------------------------------------------------------
// State hook
// ---------------------------------------------------------------------------------------------

/** What {@link useGarmentForm} returns. */
export interface GarmentFormState {
  value: GarmentFormValue;
  /** Errors to show, or `null` until the first failed `validate()`. They update as the user fixes fields. */
  errors: GarmentFormErrors | null;
  /** Spread into the form: `<GarmentForm {...form.props} />`. */
  props: Pick<GarmentFormProps, 'value' | 'onChange' | 'errors'>;
  /** Replace the whole value (for example with the tagger's result). Clears shown errors. */
  setValue: (value: GarmentFormValue) => void;
  /**
   * Checks the form. On failure the errors appear next to their fields and stay live; on
   * success returns the attributes and extras to store.
   */
  validate: () => GarmentFormResult;
  /** Whether the value differs from the one the form started with (or was last `setValue`d to). */
  isDirty: boolean;
}

/**
 * State for a {@link GarmentForm}: the value, when to show errors, and validation.
 *
 * @param initial The starting value: `emptyGarmentForm()`, `garmentFormFromGarment(garment)` or
 * `garmentFormFromAttributes(attributes)`. Read once.
 * @param options `attributesOnly` for the purchase advisor (no brand, price, date, notes).
 */
export function useGarmentForm(
  initial?: GarmentFormValue | (() => GarmentFormValue),
  options: Pick<ValidateGarmentFormOptions, 'attributesOnly'> = {},
): GarmentFormState {
  const [baseline, setBaseline] = useState<GarmentFormValue>(initial ?? emptyGarmentForm);
  const [value, setCurrent] = useState<GarmentFormValue>(baseline);
  const [showErrors, setShowErrors] = useState(false);

  const check = (candidate: GarmentFormValue): GarmentFormResult =>
    validateGarmentForm(candidate, { today: getToday(), attributesOnly: options.attributesOnly });

  const result = showErrors ? check(value) : null;
  const errors = result !== null && !result.ok ? result.errors : null;

  return {
    value,
    errors,
    props: { value, onChange: setCurrent, errors },
    setValue: (next) => {
      setBaseline(next);
      setCurrent(next);
      setShowErrors(false);
    },
    validate: () => {
      const outcome = check(value);
      setShowErrors(!outcome.ok);
      return outcome;
    },
    isDirty: !isSameGarmentForm(value, baseline),
  };
}

// ---------------------------------------------------------------------------------------------
// Pieces of the form
// ---------------------------------------------------------------------------------------------

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    field: { gap: theme.spacing.sm },
    fieldLabel: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: theme.spacing.sm },
    group: {
      borderRadius: theme.radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    groupHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: 64,
      paddingVertical: theme.spacing.md,
      paddingHorizontal: theme.spacing.lg,
    },
    groupTitles: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    groupBody: {
      gap: theme.spacing.xl,
      paddingHorizontal: theme.spacing.lg,
      paddingTop: theme.spacing.sm,
      paddingBottom: theme.spacing.lg,
    },
  }),
);

interface FieldProps {
  label: string;
  /** Guidance under the label. */
  hint?: string;
  error?: string;
  /** The value is a guess worth a second look: marks the label "Check this". Not an error. */
  review?: boolean;
  children: ReactNode;
  testID?: string;
}

/** A labelled control with its error underneath. */
function Field({ label, hint, error, review = false, children, testID }: FieldProps) {
  const styles = useStyles();
  return (
    <View style={styles.field} testID={testID}>
      {review ? (
        <View style={styles.fieldLabel}>
          <Text variant="label">{label}</Text>
          <Badge
            label="Check this"
            tone="warning"
            size="sm"
            testID={testID ? `${testID}-review` : undefined}
          />
        </View>
      ) : (
        <Text variant="label">{label}</Text>
      )}
      {children}
      {error ? (
        <Text
          variant="caption"
          tone="danger"
          role="alert"
          accessibilityLiveRegion="polite"
          testID={testID ? `${testID}-error` : undefined}
        >
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

interface GroupProps {
  title: string;
  /** What the group holds right now, shown while it is closed. */
  summary: string;
  open: boolean;
  onToggle: () => void;
  hasError: boolean;
  /** A field inside holds a guess worth a second look. Shown while the group is closed. */
  hasReview?: boolean;
  children: ReactNode;
  testID: string;
}

/** A collapsible group of fields. Closed, it shows a one-line summary of what is inside. */
function Group({
  title,
  summary,
  open,
  onToggle,
  hasError,
  hasReview = false,
  children,
  testID,
}: GroupProps) {
  const styles = useStyles();
  return (
    <View style={styles.group} testID={testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${hasError ? 'Needs attention. ' : hasReview ? 'Has a guess to check. ' : ''}${summary.replace(/\n/g, ', ')}`}
        {...expandedProps(open)}
        onPress={onToggle}
        style={(state: PressState) => [styles.groupHeader, { opacity: pressOpacity(state) }]}
        testID={`${testID}-toggle`}
      >
        <View style={styles.groupTitles}>
          {hasReview && !hasError && !open ? (
            <View style={styles.fieldLabel}>
              <Text variant="subheading">{title}</Text>
              <Badge label="Check this" tone="warning" size="sm" />
            </View>
          ) : (
            <Text variant="subheading">{title}</Text>
          )}
          {hasError ? (
            <Text variant="caption" tone="danger">
              Needs attention
            </Text>
          ) : open ? null : (
            <Text variant="caption" tone="muted" numberOfLines={2} testID={`${testID}-summary`}>
              {summary}
            </Text>
          )}
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} tone="muted" />
      </Pressable>
      {open ? <View style={styles.groupBody}>{children}</View> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------------------------

/** Props for {@link GarmentForm}. */
export interface GarmentFormProps {
  value: GarmentFormValue;
  /** Called with the next value on every change. Store it as it is. */
  onChange: (value: GarmentFormValue) => void;
  /** Messages to show next to their fields: `validateGarmentForm(value)`'s errors, or `useGarmentForm().errors`. */
  errors?: GarmentFormErrors | null;
  /**
   * Fields whose value is a guess worth a second look (a photo that was hard to read). Each is
   * marked "Check this" in a quiet warning tone. It is not an error and blocks nothing; the
   * caller decides when a field stops being marked.
   */
  review?: readonly GarmentFormField[];
  /** Include brand, price, purchase date and notes. Defaults to `true`. The purchase advisor passes `false`. */
  showExtras?: boolean;
  /** Start with "Details" open, for the edit flow. Defaults to `false`. */
  detailsOpen?: boolean;
  /** The parent's horizontal padding, so chip rows that scroll can run to the screen edge. Defaults to `lg`. */
  bleed?: SpacingKey;
  /** Prefix of every testID in the form. Defaults to `garment-form`. */
  testID?: string;
}

const CATEGORY_OPTIONS: readonly ChipOption<Category>[] = CATEGORIES.map((category) => ({
  value: category,
  label: CATEGORY_LABELS[category].singular,
}));
const PATTERN_OPTIONS: readonly ChipOption<Pattern>[] = PATTERNS.map((pattern) => ({
  value: pattern,
  label: PATTERN_LABELS[pattern],
}));
const MATERIAL_OPTIONS: readonly ChipOption<Material>[] = MATERIALS.map((material) => ({
  value: material,
  label: MATERIAL_LABELS[material],
}));
const FIT_OPTIONS: readonly ChipOption<Fit>[] = FITS.map((fit) => ({ value: fit, label: FIT_LABELS[fit] }));
const SEASON_OPTIONS: readonly ChipOption<Season>[] = SEASONS.map((season) => ({
  value: season,
  label: SEASON_LABELS[season],
}));

const withTestIDs = <T extends string>(options: readonly ChipOption<T>[], prefix: string): ChipOption<T>[] =>
  options.map((option) => ({ ...option, testID: `${prefix}-${option.value}` }));

/**
 * The garment form: every attribute of a piece, plus the optional purchase details. Controlled.
 *
 * It is laid out for the common path to be short. What a piece is, its colour and its name are
 * always visible; picking a type fills in the rest (formality, warmth, material, seasons) with
 * what is usual for that type, and the name with the colour and type. Those defaults sit in
 * "Details", closed until the user wants to change one, and never overwrite a field the user
 * has set. Purchase details sit in their own closed group.
 *
 * A group with an error opens by itself, and each message is shown next to its field.
 *
 * Use it with {@link useGarmentForm}, or hold the value yourself and call
 * `validateGarmentForm(value)` on submit.
 */
export function GarmentForm({
  value,
  onChange,
  errors,
  review,
  showExtras = true,
  detailsOpen = false,
  bleed = 'lg',
  testID = 'garment-form',
}: GarmentFormProps) {
  const [open, setOpen] = useState<Record<Exclude<GarmentFormGroup, 'basics'>, boolean>>({
    details: detailsOpen,
    extras: false,
  });

  const set = <K extends GarmentFormField>(field: K, next: GarmentFormFieldValue<K>): void => {
    const changed = setGarmentFormField(value, field, next);
    if (changed !== value) onChange(changed);
  };

  const marked = (field: GarmentFormField): boolean => review?.includes(field) ?? false;
  const detailsReview = (GARMENT_FORM_GROUPS.details as readonly GarmentFormField[]).some(marked);
  const detailsError = groupHasError('details', errors);
  const extrasError = groupHasError('extras', errors);
  const detailsVisible = open.details || detailsError;
  const extrasVisible = open.extras || extrasError;

  const typeOptions: ChipOption<Subcategory>[] = subcategoriesFor(value.category).map((info) => ({
    value: info.id,
    label: info.label,
    testID: `${testID}-type-${info.id}`,
  }));

  // Two short lines rather than one that wraps wherever it happens to.
  const detailsSummary = [
    [
      MATERIAL_LABELS[value.material],
      `${FIT_LABELS[value.fit]} fit`,
      ...(value.waterproof ? ['Waterproof'] : []),
    ].join(' · '),
    [FORMALITY_LABELS[value.formality], warmthLabel(value.warmth), seasonsLabel(value.seasons)].join(' · '),
  ].join('\n');
  const extrasFilled = [value.brand.trim(), value.price.trim(), value.purchasedOn.trim()].filter(
    (part) => part.length > 0,
  );
  const extrasSummary =
    extrasFilled.length > 0
      ? [...extrasFilled, ...(value.notes.trim() ? ['Notes'] : [])].join(' · ')
      : value.notes.trim()
        ? 'Notes'
        : 'Optional: brand, price, purchase date, notes';

  const suggestedName = suggestGarmentName(value);
  const nameIsSuggested = !value.touched.includes('name') && value.name.length > 0;

  return (
    <Stack gap="xxl" testID={testID}>
      <Stack gap="xl">
        <Field label="Kind" testID={`${testID}-category`}>
          <ChipGroup
            options={withTestIDs(CATEGORY_OPTIONS, `${testID}-category`)}
            value={value.category}
            onChange={(next) => {
              if (next !== null) set('category', next);
            }}
            layout="scroll"
            bleed={bleed}
            accessibilityLabel="Kind"
          />
        </Field>

        <Field
          label="Type"
          error={errors?.subcategory}
          review={marked('subcategory')}
          testID={`${testID}-type`}
        >
          <ChipGroup
            options={typeOptions}
            value={value.subcategory}
            onChange={(next) => {
              if (next !== null) set('subcategory', next);
            }}
            accessibilityLabel="Type"
          />
        </Field>

        <Field
          label="Colours"
          hint="Main colour first, up to three."
          error={errors?.colors}
          review={marked('colors')}
          testID={`${testID}-colors`}
        >
          <ColorPicker
            multiple
            value={value.colors}
            onChange={(next) => set('colors', next)}
            accessibilityLabel="Colours"
            testID={`${testID}-color-picker`}
          />
        </Field>

        <TextField
          label="Name"
          value={value.name}
          onChangeText={(text) => set('name', text)}
          placeholder={suggestedName || 'Navy blazer'}
          helper={nameIsSuggested ? 'Named from the colour and type. Change it if you like.' : undefined}
          error={errors?.name}
          maxLength={80}
          autoCapitalize="sentences"
          returnKeyType="done"
          testID={`${testID}-name`}
        />

        <Field
          label="Pattern"
          error={errors?.pattern}
          review={marked('pattern')}
          testID={`${testID}-pattern`}
        >
          <ChipGroup
            options={withTestIDs(PATTERN_OPTIONS, `${testID}-pattern`)}
            value={value.pattern}
            onChange={(next) => {
              if (next !== null) set('pattern', next);
            }}
            layout="scroll"
            bleed={bleed}
            accessibilityLabel="Pattern"
          />
        </Field>
      </Stack>

      <Stack gap="md">
        <Group
          title="Details"
          summary={detailsSummary}
          open={detailsVisible}
          onToggle={() => setOpen((current) => ({ ...current, details: !detailsVisible }))}
          hasError={detailsError}
          hasReview={detailsReview}
          testID={`${testID}-details`}
        >
          <Field
            label="Material"
            error={errors?.material}
            review={marked('material')}
            testID={`${testID}-material`}
          >
            <ChipGroup
              options={withTestIDs(MATERIAL_OPTIONS, `${testID}-material`)}
              value={value.material}
              onChange={(next) => {
                if (next !== null) set('material', next);
              }}
              accessibilityLabel="Material"
            />
          </Field>
          <Field label="Fit" error={errors?.fit} testID={`${testID}-fit`}>
            <ChipGroup
              options={withTestIDs(FIT_OPTIONS, `${testID}-fit`)}
              value={value.fit}
              onChange={(next) => {
                if (next !== null) set('fit', next);
              }}
              accessibilityLabel="Fit"
            />
          </Field>
          <LevelPicker
            label="Formality"
            value={value.formality}
            onChange={(next: Level) => set('formality', next)}
            labels={FORMALITY_LABELS}
            testID={`${testID}-formality`}
          />
          <LevelPicker
            label="Warmth"
            value={value.warmth}
            onChange={(next: Level) => set('warmth', next)}
            labels={WARMTH_LABELS}
            testID={`${testID}-warmth`}
          />
          <Field label="Seasons" error={errors?.seasons} testID={`${testID}-seasons`}>
            <ChipGroup
              multiple
              options={withTestIDs(SEASON_OPTIONS, `${testID}-season`)}
              value={value.seasons}
              onChange={(next) => set('seasons', next)}
              accessibilityLabel="Seasons"
            />
          </Field>
          <ToggleRow
            label="Waterproof"
            description="Keeps you dry in the rain."
            value={value.waterproof}
            onValueChange={(next) => set('waterproof', next)}
            testID={`${testID}-waterproof`}
          />
        </Group>

        {showExtras ? (
          <Group
            title="Purchase and notes"
            summary={extrasSummary}
            open={extrasVisible}
            onToggle={() => setOpen((current) => ({ ...current, extras: !extrasVisible }))}
            hasError={extrasError}
            testID={`${testID}-extras`}
          >
            <TextField
              label="Brand"
              value={value.brand}
              onChangeText={(text) => set('brand', text)}
              placeholder="Optional"
              error={errors?.brand}
              maxLength={60}
              autoCapitalize="words"
              testID={`${testID}-brand`}
            />
            <TextField
              label="Price"
              value={value.price}
              onChangeText={(text) => set('price', text)}
              placeholder="Optional"
              helper="In your own currency. Used for cost per wear."
              error={errors?.price}
              inputMode="decimal"
              maxLength={12}
              testID={`${testID}-price`}
            />
            <TextField
              label="Bought on"
              value={value.purchasedOn}
              onChangeText={(text) => set('purchasedOn', formatDateInput(text))}
              placeholder="Year-month-day"
              helper="For example 2026-03-14. Type the digits only."
              error={errors?.purchasedOn}
              inputMode="numeric"
              maxLength={10}
              trailing={
                <Button
                  label="Today"
                  size="sm"
                  variant="ghost"
                  onPress={() => set('purchasedOn', getToday())}
                  testID={`${testID}-purchased-today`}
                />
              }
              testID={`${testID}-purchased-on`}
            />
            <TextField
              label="Notes"
              value={value.notes}
              onChangeText={(text) => set('notes', text)}
              placeholder="Care, fit, where you wear it"
              error={errors?.notes}
              multiline
              maxLength={500}
              showCount
              testID={`${testID}-notes`}
            />
          </Group>
        ) : null}
      </Stack>
    </Stack>
  );
}
