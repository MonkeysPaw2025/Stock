/**
 * Dev gallery: every component of the design system in representative states, for checking the
 * kit by eye in both themes. A hidden route: nothing links here, open `/dev-gallery` by hand. Only served when
 * `DEV_ROUTES_ENABLED` is true (development, or a build made with `EXPO_PUBLIC_DEV_ROUTES=1`).
 */
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { DEV_ROUTES_ENABLED } from '@/config';
import { routes } from '@/routes';
import { deleteImage, saveImage } from '@/services';
import { DEMO_GARMENTS } from '@/shared/demo';
import type { GarmentColor, Level, OutfitScore, WeatherCondition } from '@/shared/domain';
import {
  FORMALITY_LABELS,
  NAMED_COLORS,
  OCCASION_INFO,
  OCCASIONS,
  VIBE_LABELS,
  VIBES,
  WARMTH_LABELS,
} from '@/shared/taxonomy';
import type { Occasion, Pattern, Subcategory, Vibe } from '@/shared/taxonomy';
import { MAX_CONTENT_WIDTH, ThemeProvider, typography, useTheme } from '@/theme';
import type { ThemeMode, TypographyVariant } from '@/theme';
import {
  Badge,
  Banner,
  Button,
  Card,
  Chip,
  ChipGroup,
  ColorPicker,
  ColorSwatch,
  ConfirmDialog,
  Divider,
  EmptyState,
  GarmentGlyph,
  GarmentImage,
  GarmentTile,
  Icon,
  IconButton,
  LevelPicker,
  ListRow,
  OutfitCard,
  OutfitCollage,
  ProgressBar,
  Row,
  ScoreBar,
  ScoreRing,
  Screen,
  ScreenHeader,
  SearchField,
  Section,
  SegmentedControl,
  Sheet,
  Skeleton,
  Spacer,
  Spinner,
  Stack,
  StatTile,
  Stepper,
  Text,
  TextField,
  ToggleRow,
  UIProvider,
  useConfirm,
  useToast,
  WEATHER_LABELS,
  WeatherIcon,
} from '@/ui';
import type { GarmentTileData, TextTone } from '@/ui';

// ---------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------

const GARMENTS: readonly GarmentTileData[] = DEMO_GARMENTS.map((attributes, index) => ({
  ...attributes,
  imageRef: null,
  favorite: index % 6 === 0,
  inLaundry: index % 9 === 4,
}));

function garmentNamed(name: string): GarmentTileData {
  const found = GARMENTS.find((garment) => garment.name === name);
  if (!found) throw new Error(`No demo garment called "${name}"`);
  return found;
}

const outfit = (...names: string[]): GarmentTileData[] => names.map(garmentNamed);

const OUTFIT_TWO = outfit('White crew tee', 'Dark indigo jeans');
const OUTFIT_THREE = outfit('Light blue Oxford shirt', 'Beige chinos', 'Brown penny loafers');
const OUTFIT_FOUR = outfit(
  'Olive field jacket',
  'White crew tee',
  'Light wash jeans',
  'White leather sneakers',
);
const OUTFIT_FIVE = outfit(
  'Navy blazer',
  'White dress shirt',
  'Navy tailored trousers',
  'Black oxfords',
  'Brown leather belt',
);
const OUTFIT_SEVEN = outfit(
  'Camel wool coat',
  'Grey merino sweater',
  'Light blue Oxford shirt',
  'Charcoal wool trousers',
  'Brown suede chelsea boots',
  'Grey wool scarf',
  'Steel watch',
);

const OUTFIT_EIGHT = outfit(
  'Black puffer',
  'Charcoal hoodie',
  'Black crew tee',
  'Black joggers',
  'Black running shoes',
  'Navy cap',
  'Grey wool scarf',
  'Steel watch',
);

const score = (total: number, verdict: OutfitScore['verdict']): OutfitScore => ({
  total,
  color: Math.min(100, total + 6),
  formality: Math.max(0, total - 9),
  weather: Math.min(100, total + 2),
  cohesion: Math.max(0, total - 4),
  verdict,
  notes: [],
});

const PATTERN_SAMPLES: readonly {
  subcategory: Subcategory;
  pattern: Pattern;
  colors: [string, string];
  label: string;
}[] = [
  { subcategory: 'longsleeve', pattern: 'striped', colors: ['#1B2A49', '#FAFAFA'], label: 'Striped' },
  { subcategory: 'shirt', pattern: 'checked', colors: ['#C62828', '#111111'], label: 'Checked' },
  { subcategory: 'dress', pattern: 'dotted', colors: ['#111111', '#FAFAFA'], label: 'Dotted' },
  { subcategory: 'skirt', pattern: 'checked', colors: ['#D8C3A5', '#6B4226'], label: 'Checked' },
  { subcategory: 'tie', pattern: 'striped', colors: ['#6D1A2D', '#C9CBCE'], label: 'Striped' },
  { subcategory: 'scarf', pattern: 'dotted', colors: ['#F1E9D8', '#2F5DA8'], label: 'Dotted' },
];

const EVERY_SUBCATEGORY: readonly Subcategory[] = [
  'tshirt',
  'polo',
  'tank',
  'cardigan',
  'hoodie',
  'turtleneck',
  'shorts',
  'skirt',
  'leggings',
  'joggers',
  'dress',
  'jumpsuit',
  'overshirt',
  'vest',
  'raincoat',
  'sandals',
  'heels',
  'flats',
  'bag',
  'beanie',
  'gloves',
  'jewelry',
  'sunglasses',
  'tie',
];

const WEATHER: readonly WeatherCondition[] = [
  'clear',
  'partly_cloudy',
  'cloudy',
  'fog',
  'drizzle',
  'rain',
  'snow',
  'storm',
];

const TEXT_VARIANTS = Object.keys(typography) as TypographyVariant[];
const TEXT_TONES: readonly TextTone[] = ['default', 'muted', 'faint', 'accent', 'danger', 'success'];

/** A small portrait PNG standing in for a garment photo, to show that photos are fitted, not cropped. */
const SAMPLE_PHOTO_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAEgAAABsBAMAAAA7/ulUAAAAMFBMVEVMaXEeenoeenoeeXkfeXkqf38feXkeenoeeXkAcXEfeXkzZmYeenoeeXnx6dgfenrmGnydAAAADnRSTlMA2lPzigZPVqYCpAWM6Bi2Ly8AAAAJcEhZcwAACxMAAAsTAQCanBgAAACpSURBVEjHY2AY/oC1Qvg/FmDYHoCkSPE/DiCEUDPnP07gCVd0HreiLzA1TP/xgASookB8ikShiurxKfoOVdSPT9EvqCJ5fIo+QhXZ41P0GaroP14wqmhkKHqHF4wqor6i0UQ3mltGFY3mltHcMqpoNLcMjCKiGshENbWJarTjbf5/giraSExHgqguCYM/EZ0bhinEdJMYEnGpEUPqlXFXYe+6LdowAvqtAGArx21Hfq6QAAAAAElFTkSuQmCC';

/** Saves the sample photo through the image service for as long as the gallery is open. */
function useSamplePhotoRef(): string | null {
  const [ref, setRef] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let saved: string | null = null;
    saveImage({ payload: { base64: SAMPLE_PHOTO_BASE64, mediaType: 'image/png' } })
      .then((next) => {
        saved = next;
        if (active) setRef(next);
        else void deleteImage(next);
      })
      // No storage (private mode, for example): the tile simply shows its glyph.
      .catch(() => undefined);
    return () => {
      active = false;
      if (saved !== null) void deleteImage(saved);
    };
  }, []);
  return ref;
}

// ---------------------------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------------------------

function TypeSection() {
  return (
    <Section title="Text" description="Variants from the type ramp, and colour tones." testID="gallery-text">
      <Card>
        <Stack gap="sm">
          {TEXT_VARIANTS.map((variant) => (
            <Text key={variant} variant={variant}>
              {variant === 'overline'
                ? 'Overline label'
                : `${variant[0]?.toUpperCase()}${variant.slice(1)} text`}
            </Text>
          ))}
        </Stack>
      </Card>
      <Card>
        <Row wrap gap="md">
          {TEXT_TONES.map((tone) => (
            <Text key={tone} variant="label" tone={tone}>
              {tone}
            </Text>
          ))}
        </Row>
      </Card>
      <Row gap="sm" align="stretch">
        <SwatchBlock background="accent" tone="onAccent" label="onAccent" />
        <SwatchBlock background="inverse" tone="onInverse" label="onInverse" />
      </Row>
    </Section>
  );
}

function SwatchBlock({
  background,
  tone,
  label,
}: {
  background: 'accent' | 'inverse';
  tone: TextTone;
  label: string;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.swatchBlock,
        { backgroundColor: theme.colors[background], borderRadius: theme.radius.md },
      ]}
    >
      <Text variant="label" tone={tone}>
        {label}
      </Text>
    </View>
  );
}

function LayoutSection() {
  const toast = useToast();
  return (
    <Section
      title="Layout"
      description="Row, Stack, Divider, Spacer and this section's own header."
      action={{
        label: 'See all',
        onPress: () => toast.show('Section action pressed'),
        testID: 'gallery-section-action',
      }}
      testID="gallery-layout"
    >
      <Card>
        <Stack gap="md">
          <Row justify="between">
            <Text variant="bodyStrong">Row, space between</Text>
            <Badge label="Badge" />
          </Row>
          <Divider />
          <Row gap="md">
            <Icon name="shirt-outline" tone="muted" />
            <Text>Icon, gap, text</Text>
            <Spacer />
            <Text tone="muted">Spacer pushes this</Text>
          </Row>
          <Divider inset="xxxl" />
          <Row gap="md" align="stretch">
            <Text variant="label">Left</Text>
            <Divider vertical />
            <Text variant="label">Right of a vertical divider</Text>
          </Row>
        </Stack>
      </Card>
    </Section>
  );
}

function ButtonSection() {
  const [loading, setLoading] = useState(false);
  const [liked, setLiked] = useState(true);
  return (
    <Section title="Buttons" testID="gallery-buttons">
      <Stack gap="sm">
        <Button label="Primary action" fullWidth testID="gallery-button-primary" />
        <Button label="Secondary action" variant="secondary" fullWidth />
        <Button label="Inverse hero action" variant="inverse" icon="sparkles" fullWidth />
        <Row gap="sm">
          <Button label="Ghost" variant="ghost" style={styles.grow} />
          <Button label="Delete" variant="danger" icon="trash-outline" style={styles.grow} />
        </Row>
        <Row gap="sm">
          <Button
            label={loading ? 'Saving' : 'Tap to load'}
            loading={loading}
            onPress={() => {
              setLoading(true);
              setTimeout(() => setLoading(false), 1500);
            }}
            style={styles.grow}
            testID="gallery-button-loading"
          />
          <Button label="Disabled" disabled style={styles.grow} />
        </Row>
        <Row gap="sm" wrap>
          <Button label="Small" size="sm" />
          <Button label="Small" size="sm" variant="secondary" icon="add" />
          <Button label="Medium" size="md" variant="secondary" />
          <Button label="Large" size="lg" trailingIcon="arrow-forward" />
        </Row>
        <Row gap="sm" wrap>
          <IconButton icon="heart-outline" accessibilityLabel="Plain icon button" />
          <IconButton icon="options-outline" variant="filled" accessibilityLabel="Filled icon button" />
          <IconButton icon="add" variant="outline" accessibilityLabel="Outline icon button" />
          <IconButton icon="close" size="sm" variant="filled" accessibilityLabel="Small icon button" />
          <IconButton
            icon="camera-outline"
            size="lg"
            variant="outline"
            accessibilityLabel="Large icon button"
          />
          <IconButton
            icon={liked ? 'heart' : 'heart-outline'}
            tone={liked ? 'accent' : 'default'}
            selected={liked}
            accessibilityLabel="Favorite"
            onPress={() => setLiked((current) => !current)}
            testID="gallery-icon-toggle"
          />
          <IconButton icon="trash-outline" tone="danger" disabled accessibilityLabel="Disabled icon button" />
        </Row>
      </Stack>
    </Section>
  );
}

const OCCASION_OPTIONS = OCCASIONS.map((occasion) => ({
  value: occasion,
  label: OCCASION_INFO[occasion].label,
  testID: `gallery-occasion-${occasion}`,
}));
const VIBE_OPTIONS = VIBES.map((vibe) => ({ value: vibe, label: VIBE_LABELS[vibe] }));
const COLOR_FILTERS = NAMED_COLORS.slice(0, 7).map((color) => ({
  value: color.hex,
  label: color.name,
  color: color.hex,
}));

function ChipSection() {
  const [occasion, setOccasion] = useState<Occasion | null>('work');
  const [vibes, setVibes] = useState<Vibe[]>(['minimal', 'classic']);
  const [colors, setColors] = useState<string[]>(['#111111']);
  const [view, setView] = useState<'pieces' | 'outfits'>('pieces');
  const [period, setPeriod] = useState<'week' | 'month' | 'year'>('month');
  return (
    <Section title="Chips and segments" testID="gallery-chips">
      <Stack gap="lg">
        <Stack gap="sm">
          <Text variant="label">Single choice, scrolls sideways</Text>
          <ChipGroup
            options={OCCASION_OPTIONS}
            value={occasion}
            onChange={setOccasion}
            layout="scroll"
            bleed="lg"
            accessibilityLabel="Occasion"
            testID="gallery-chip-scroll"
          />
        </Stack>
        <Stack gap="sm">
          <Text variant="label">Multiple choice, up to four, wraps</Text>
          <ChipGroup
            multiple
            max={4}
            options={VIBE_OPTIONS}
            value={vibes}
            onChange={setVibes}
            accessibilityLabel="Vibes"
            testID="gallery-chip-wrap"
          />
        </Stack>
        <Stack gap="sm">
          <Text variant="label">Colour dots</Text>
          <ChipGroup
            multiple
            options={COLOR_FILTERS}
            value={colors}
            onChange={setColors}
            accessibilityLabel="Colours"
          />
        </Stack>
        <Row gap="sm" wrap>
          <Chip label="Static tag" size="sm" />
          <Chip label="With icon" size="sm" icon="leaf-outline" />
          <Chip label="Action chip" icon="funnel-outline" onPress={() => undefined} />
          <Chip label="Toggle on" selected icon="heart" onPress={() => undefined} />
          <Chip label="Disabled" selected={false} disabled onPress={() => undefined} />
        </Row>
        <SegmentedControl
          options={[
            { value: 'pieces', label: 'Pieces', testID: 'gallery-segment-pieces' },
            { value: 'outfits', label: 'Outfits', testID: 'gallery-segment-outfits' },
          ]}
          value={view}
          onChange={setView}
          accessibilityLabel="Wardrobe view"
        />
        <SegmentedControl
          options={[
            { value: 'week', label: 'Week', icon: 'calendar-outline' },
            { value: 'month', label: 'Month', icon: 'calendar-clear-outline' },
            { value: 'year', label: 'Year', icon: 'stats-chart-outline' },
          ]}
          value={period}
          onChange={setPeriod}
          accessibilityLabel="Period"
        />
      </Stack>
    </Section>
  );
}

function FieldSection() {
  const [name, setName] = useState('Navy blazer');
  const [brand, setBrand] = useState('');
  const [price, setPrice] = useState('12O');
  const [notes, setNotes] = useState('Dry clean only. Sleeves shortened in March.');
  const [query, setQuery] = useState('blazer');
  const [emptyQuery, setEmptyQuery] = useState('');
  return (
    <Section title="Fields" testID="gallery-fields">
      <Stack gap="lg">
        <TextField
          label="Name"
          value={name}
          onChangeText={setName}
          maxLength={80}
          showCount
          testID="gallery-field-name"
        />
        <TextField
          label="Brand"
          value={brand}
          onChangeText={setBrand}
          placeholder="Optional"
          helper="Shown on the garment page."
          leadingIcon="pricetag-outline"
        />
        <TextField
          label="Price"
          value={price}
          onChangeText={setPrice}
          error={/^\d*(\.\d{0,2})?$/.test(price) ? null : 'Enter a number, for example 120.'}
          inputMode="decimal"
          trailing={<Text tone="muted">EUR</Text>}
          testID="gallery-field-price"
        />
        <TextField label="Notes" value={notes} onChangeText={setNotes} multiline maxLength={500} showCount />
        <TextField label="Disabled" value="Cannot be edited" onChangeText={() => undefined} disabled />
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Search your wardrobe"
          testID="gallery-search"
        />
        <SearchField value={emptyQuery} onChangeText={setEmptyQuery} />
      </Stack>
    </Section>
  );
}

const pad = (value: number): string => String(value).padStart(2, '0');

function SettingSection() {
  const [haptics, setHaptics] = useState(true);
  const [reminder, setReminder] = useState(false);
  const [formality, setFormality] = useState<Level | null>(3);
  const [warmth, setWarmth] = useState<Level | null>(null);
  const [level, setLevel] = useState(5);
  const [hour, setHour] = useState(7);
  const [minute, setMinute] = useState(55);
  return (
    <Section title="Toggles, steppers and levels" testID="gallery-settings">
      <Card padding="none">
        <View style={styles.cardRow}>
          <ToggleRow
            label="Haptics"
            icon="phone-portrait-outline"
            value={haptics}
            onValueChange={setHaptics}
            testID="gallery-toggle-haptics"
          />
        </View>
        <Divider inset="lg" />
        <View style={styles.cardRow}>
          <ToggleRow
            label="Daily reminder"
            description="A nudge each morning with an outfit for the day's weather and plan."
            value={reminder}
            onValueChange={setReminder}
          />
        </View>
        <Divider inset="lg" />
        <View style={styles.cardRow}>
          <ToggleRow label="Disabled setting" value disabled onValueChange={() => undefined} />
        </View>
      </Card>
      <Card>
        <Stack gap="lg">
          <Stepper
            label="Warmth"
            value={level}
            onChange={setLevel}
            min={1}
            max={5}
            testID="gallery-stepper-level"
          />
          <Divider />
          <Row justify="between">
            <Text variant="bodyStrong">Reminder time</Text>
            <Text variant="bodyStrong" tone="muted">{`${pad(hour)}:${pad(minute)}`}</Text>
          </Row>
          <Stepper label="Hour" value={hour} onChange={setHour} min={0} max={23} wrap formatValue={pad} />
          <Stepper
            label="Minute"
            value={minute}
            onChange={setMinute}
            min={0}
            max={59}
            step={5}
            wrap
            formatValue={pad}
            testID="gallery-stepper-minute"
          />
        </Stack>
      </Card>
      <Card>
        <Stack gap="xl">
          <LevelPicker
            label="Formality"
            value={formality}
            onChange={setFormality}
            labels={FORMALITY_LABELS}
            testID="gallery-level-formality"
          />
          <LevelPicker label="Warmth" value={warmth} onChange={setWarmth} labels={WARMTH_LABELS} />
        </Stack>
      </Card>
    </Section>
  );
}

function ColorSection() {
  const [single, setSingle] = useState<GarmentColor | null>({ hex: '#1B2A49', name: 'Navy' });
  const [several, setSeveral] = useState<GarmentColor[]>([
    { hex: '#FAFAFA', name: 'White' },
    { hex: '#7A5C3E', name: 'Walnut' },
  ]);
  return (
    <Section title="Colours" testID="gallery-colors">
      <Card>
        <Row gap="md" wrap>
          <ColorSwatch color="#FAFAFA" name="White" />
          <ColorSwatch color="#111111" name="Black" />
          <ColorSwatch color="#C19A6B" name="Camel" selected />
          <ColorSwatch color="#111111" name="Black" selected />
          <ColorSwatch color="#FAFAFA" name="White" selected order={2} />
          <ColorSwatch color="#2F5DA8" name="Blue" size={20} />
          <ColorSwatch color="#F2D13D" name="Yellow" size={44} />
        </Row>
      </Card>
      <Card>
        <ColorPicker label="Main colour" value={single} onChange={setSingle} testID="gallery-color-single" />
      </Card>
      <Card>
        <ColorPicker
          multiple
          label="Up to three, in order"
          value={several}
          onChange={setSeveral}
          testID="gallery-color-multi"
        />
      </Card>
    </Section>
  );
}

function ListSection() {
  const toast = useToast();
  return (
    <Section title="List rows" testID="gallery-list">
      <Card padding="none">
        <ListRow
          title="Units"
          icon="thermometer-outline"
          value="Metric"
          onPress={() => toast.show('Units')}
          testID="gallery-row-units"
        />
        <Divider inset={50} />
        <ListRow
          title="Location"
          subtitle="Used for the weather only"
          icon="location-outline"
          value="Lisbon"
          onPress={() => undefined}
        />
        <Divider inset={50} />
        <ListRow
          title="Back up wardrobe"
          icon="cloud-upload-outline"
          trailing={<Badge label="New" tone="accent" size="sm" />}
          onPress={() => undefined}
        />
        <Divider inset={50} />
        <ListRow title="Version" icon="information-circle-outline" value="1.0.0" />
        <Divider inset={50} />
        <ListRow title="Delete all data" icon="trash-outline" destructive onPress={() => undefined} />
      </Card>
    </Section>
  );
}

function FeedbackSection() {
  const [dismissed, setDismissed] = useState(false);
  return (
    <Section title="Feedback" testID="gallery-feedback">
      <Row gap="sm" align="stretch">
        <Card style={styles.grow}>
          <Text variant="label">Surface card</Text>
        </Card>
        <Card variant="recessed" style={styles.grow}>
          <Text variant="label">Recessed</Text>
        </Card>
        <Card variant="outline" style={styles.grow}>
          <Text variant="label">Outline</Text>
        </Card>
      </Row>
      <Banner message="Add four pieces to start getting outfits." />
      <Banner tone="success" title="Backup saved" message="Your wardrobe file is in Downloads." />
      <Banner
        tone="warning"
        title="No weather"
        message="Location is off, so outfits assume a mild, dry day."
        action={{ label: 'Open settings', onPress: () => undefined }}
      />
      {dismissed ? (
        <Button
          label="Show the error banner again"
          variant="ghost"
          size="sm"
          onPress={() => setDismissed(false)}
        />
      ) : (
        <Banner
          tone="danger"
          title="Could not reach the stylist"
          message="Your message is still here. Check the connection and try again."
          action={{ label: 'Retry', onPress: () => undefined }}
          onDismiss={() => setDismissed(true)}
          testID="gallery-banner-danger"
        />
      )}
      <Card>
        <Row gap="sm" wrap>
          <Badge label="Neutral" />
          <Badge label="Accent" tone="accent" />
          <Badge label="Great" tone="success" icon="checkmark-circle" />
          <Badge label="Fair" tone="warning" />
          <Badge label="Needs work" tone="danger" icon="alert-circle" />
          <Badge label="Pro" tone="inverse" icon="sparkles" />
          <Badge label="Small" size="sm" />
          <Badge label="12×" size="sm" tone="accent" />
        </Row>
      </Card>
      <Card>
        <Stack gap="md">
          <ProgressBar value={0.35} accessibilityLabel="Wardrobe set up" />
          <ProgressBar value={7} max={10} tone="success" height={8} accessibilityLabel="Items used" />
          <ProgressBar value={1} tone="neutral" height={4} accessibilityLabel="Done" />
          <Row gap="lg">
            <Spinner />
            <Spinner tone="accent" />
            <Spinner size="large" label="Finding outfits" />
          </Row>
        </Stack>
      </Card>
      <Card>
        <Row gap="md">
          <Skeleton width={72} square radius="md" />
          <Stack gap="sm" style={styles.grow}>
            <Skeleton width="70%" height={18} />
            <Skeleton />
            <Skeleton width="40%" />
          </Stack>
        </Row>
      </Card>
      <Card padding="none">
        <EmptyState
          icon="shirt-outline"
          title="Your wardrobe is empty"
          body="Photograph a few pieces, or start with a demo wardrobe to see how it works."
          action={{ label: 'Add a piece', icon: 'add', onPress: () => undefined }}
          secondaryAction={{ label: 'Try the demo wardrobe', onPress: () => undefined }}
          compact
        />
      </Card>
    </Section>
  );
}

function OverlaySection() {
  const toast = useToast();
  const confirm = useConfirm();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [answer, setAnswer] = useState('Not asked yet');
  const [occasion, setOccasion] = useState<Occasion | null>('everyday');
  const [note, setNote] = useState('');

  return (
    <Section title="Overlays" description="Sheet, toast and confirm dialog." testID="gallery-overlays">
      <Stack gap="sm">
        <Button
          label="Open sheet"
          variant="secondary"
          icon="chevron-up"
          fullWidth
          onPress={() => setSheetOpen(true)}
          testID="gallery-open-sheet"
        />
        <Row gap="sm">
          <Button
            label="Toast"
            variant="secondary"
            style={styles.grow}
            onPress={() => toast.show('Outfit saved')}
            testID="gallery-toast"
          />
          <Button
            label="Success"
            variant="secondary"
            style={styles.grow}
            onPress={() => toast.show({ message: 'Planned for Friday', tone: 'success' })}
            testID="gallery-toast-success"
          />
          <Button
            label="Undo"
            variant="secondary"
            style={styles.grow}
            onPress={() =>
              toast.show({
                message: 'Removed from your wardrobe',
                tone: 'danger',
                action: { label: 'Undo', onPress: () => setAnswer('Undo pressed') },
              })
            }
            testID="gallery-toast-action"
          />
        </Row>
        <Row gap="sm">
          <Button
            label="Ask to delete"
            variant="danger"
            style={styles.grow}
            onPress={() => {
              void confirm({
                title: 'Delete this outfit?',
                message: 'It will be removed from your planner too. This cannot be undone.',
                confirmLabel: 'Delete',
                destructive: true,
              }).then((confirmed) => setAnswer(confirmed ? 'Confirmed' : 'Cancelled'));
            }}
            testID="gallery-confirm"
          />
          <Button
            label="Plain dialog"
            variant="secondary"
            style={styles.grow}
            onPress={() => setDialogOpen(true)}
            testID="gallery-dialog"
          />
        </Row>
        <Text variant="caption" tone="muted" testID="gallery-confirm-result">
          {`Last answer: ${answer}`}
        </Text>
      </Stack>

      <Sheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Plan this outfit"
        description="Pick the occasion and add a note."
        footer={
          <Button
            label="Save plan"
            fullWidth
            onPress={() => setSheetOpen(false)}
            testID="gallery-sheet-save"
          />
        }
        testID="gallery-sheet"
      >
        <Stack gap="lg">
          <OutfitCard
            name="Navy blazer and tailored trousers"
            garments={OUTFIT_FIVE}
            occasion="work"
            layout="compact"
            score={score(88, 'great')}
          />
          <ChipGroup
            options={OCCASION_OPTIONS.map(({ value, label }) => ({ value, label }))}
            value={occasion}
            onChange={setOccasion}
            accessibilityLabel="Occasion"
          />
          <TextField
            label="Note"
            value={note}
            onChangeText={setNote}
            placeholder="Client lunch at one"
            multiline
            testID="gallery-sheet-note"
          />
          <Banner message="The sheet scrolls when its content is taller than the screen." />
        </Stack>
      </Sheet>

      <ConfirmDialog
        visible={dialogOpen}
        title="Reset onboarding?"
        message="You will go through the welcome steps again. Your wardrobe stays as it is."
        confirmLabel="Reset"
        onConfirm={() => {
          setDialogOpen(false);
          setAnswer('Reset confirmed');
        }}
        onCancel={() => {
          setDialogOpen(false);
          setAnswer('Reset cancelled');
        }}
        testID="gallery-plain-dialog"
      />
    </Section>
  );
}

function DataSection() {
  return (
    <Section title="Data display" testID="gallery-data">
      <Card>
        <Row gap="lg" wrap align="end">
          <ScoreRing score={93} size={112} showLabel />
          <ScoreRing score={78} size={72} />
          <ScoreRing score={61} />
          <ScoreRing score={38} size={52} />
          <ScoreRing score={0} size={40} />
        </Row>
      </Card>
      <Card>
        <Stack gap="md">
          <ScoreBar label="Colour" value={92} />
          <ScoreBar label="Formality" value={74} />
          <ScoreBar label="Weather" value={58} />
          <ScoreBar label="Cohesion" value={31} />
        </Stack>
      </Card>
      <Card>
        <Stack gap="md">
          <Row gap="xs" justify="between">
            {WEATHER.map((condition) => (
              <WeatherIcon key={condition} condition={condition} isDay size={26} />
            ))}
          </Row>
          <Row gap="xs" justify="between">
            {WEATHER.map((condition) => (
              <WeatherIcon key={condition} condition={condition} isDay={false} size={26} tone="muted" />
            ))}
          </Row>
          <Row gap="sm">
            <WeatherIcon condition="partly_cloudy" isDay size={32} tone="accent" decorative />
            <Stack gap="none">
              <Text variant="subheading">17° and {WEATHER_LABELS.partly_cloudy.toLowerCase()}</Text>
              <Text variant="caption" tone="muted">
                Lisbon, feels like 15°
              </Text>
            </Stack>
          </Row>
        </Stack>
      </Card>
      <Row gap="sm" align="stretch">
        <StatTile value={32} label="Pieces" icon="shirt-outline" />
        <StatTile value="68%" label="Worn this month" caption="Up from 54%" />
        <StatTile value="1,240" label="Outfits possible" onPress={() => undefined} />
      </Row>
    </Section>
  );
}

function GarmentSection({ columnWidth }: { columnWidth: number }) {
  const photoRef = useSamplePhotoRef();
  const [selected, setSelected] = useState<readonly string[]>(['Navy blazer']);
  const toast = useToast();
  const tileWidth = Math.floor((columnWidth - 2 * 12) / 3);
  // Six to a row inside a card with `sm` padding and a hairline border.
  const glyphWidth = Math.floor((columnWidth - 2 * 8 - 2 - 5 * 8) / 6);
  const theme = useTheme();

  const toggle = (name: string): void =>
    setSelected((current) =>
      current.includes(name) ? current.filter((entry) => entry !== name) : [...current, name],
    );

  return (
    <Section
      title="Garments"
      description="Glyphs for every demo piece, then tiles and their states."
      testID="gallery-garments"
    >
      <View style={styles.grid}>
        {GARMENTS.map((garment) => (
          <View key={garment.name} style={{ width: tileWidth }}>
            <GarmentTile
              garment={garment}
              wearCount={garment.name.length % 7}
              onPress={() => toast.show(garment.name)}
              onLongPress={() => toggle(garment.name)}
            />
          </View>
        ))}
      </View>

      <Text variant="label">Every other silhouette, at thumbnail size</Text>
      <Card padding="sm">
        <View style={styles.glyphGrid}>
          {EVERY_SUBCATEGORY.map((subcategory, index) => (
            <GarmentGlyph
              key={subcategory}
              subcategory={subcategory}
              color={NAMED_COLORS[(index * 5) % NAMED_COLORS.length]?.hex ?? '#8A8D91'}
              size={glyphWidth}
              background={theme.colors.surface}
            />
          ))}
        </View>
      </Card>

      <Text variant="label">Patterns</Text>
      <View style={styles.grid}>
        {PATTERN_SAMPLES.map((sample) => (
          <View key={`${sample.subcategory}-${sample.pattern}`} style={{ width: tileWidth }}>
            <GarmentImage
              garment={{
                imageRef: null,
                subcategory: sample.subcategory,
                pattern: sample.pattern,
                colors: sample.colors.map((hex) => ({ hex, name: sample.label })),
              }}
              accessibilityLabel={`${sample.label} ${sample.subcategory}`}
            />
          </View>
        ))}
      </View>

      <Text variant="label">Tile states</Text>
      <View style={styles.grid}>
        <View style={{ width: tileWidth }}>
          <GarmentTile
            garment={{ ...garmentNamed('Olive polo'), name: 'Photo, fitted', imageRef: photoRef }}
            caption="From the image service"
            onPress={() => undefined}
            testID="gallery-tile-photo"
          />
        </View>
        <View style={{ width: tileWidth }}>
          <GarmentTile
            garment={{
              ...garmentNamed('Olive polo'),
              name: 'Missing photo',
              imageRef: 'stock-idb:gallery-missing-photo',
            }}
            caption="Falls back to the glyph"
            onPress={() => undefined}
          />
        </View>
        <View style={{ width: tileWidth }}>
          <GarmentTile
            garment={{ ...garmentNamed('Black puffer'), favorite: true, inLaundry: true }}
            wearCount={128}
            caption="Every badge"
            onPress={() => undefined}
          />
        </View>
        {['Navy blazer', 'Beige chinos', 'Brown penny loafers'].map((name) => (
          <View key={name} style={{ width: tileWidth }}>
            <GarmentTile
              garment={garmentNamed(name)}
              selectable
              selected={selected.includes(name)}
              onPress={() => toggle(name)}
              testID={`gallery-tile-select-${name.split(' ')[0]?.toLowerCase()}`}
            />
          </View>
        ))}
      </View>
    </Section>
  );
}

function OutfitSection({ columnWidth }: { columnWidth: number }) {
  const toast = useToast();
  const half = Math.floor((columnWidth - 12) / 2);
  return (
    <Section
      title="Outfits"
      description="Collages of two to eight pieces, then cards."
      testID="gallery-outfits"
    >
      <Row gap="md" align="start">
        <OutfitCollage garments={OUTFIT_TWO} width={half} testID="gallery-collage-2" />
        <OutfitCollage garments={OUTFIT_THREE} width={half} testID="gallery-collage-3" />
      </Row>
      <Row gap="md" align="start">
        <OutfitCollage garments={OUTFIT_FOUR} width={half} testID="gallery-collage-4" />
        <OutfitCollage garments={OUTFIT_FIVE} width={half} testID="gallery-collage-5" />
      </Row>
      <Row gap="md" align="start">
        <OutfitCollage garments={OUTFIT_SEVEN} width={half} testID="gallery-collage-7" />
        <OutfitCollage garments={OUTFIT_EIGHT} width={half} testID="gallery-collage-8" />
      </Row>
      <OutfitCollage
        garments={OUTFIT_SEVEN}
        width={columnWidth}
        height={Math.round(columnWidth * 0.7)}
        testID="gallery-collage-hero"
      />
      <Row gap="md" align="end" wrap>
        <OutfitCollage garments={OUTFIT_SEVEN} width={96} radius="md" />
        <OutfitCollage garments={OUTFIT_FOUR} width={72} radius="md" />
        <OutfitCollage garments={OUTFIT_TWO} width={56} radius="sm" />
        <OutfitCollage garments={GARMENTS.slice(0, 11)} width={96} radius="md" />
        <OutfitCollage garments={[]} width={56} radius="sm" />
      </Row>

      <OutfitCard
        eyebrow="Today's pick"
        name="Camel coat over grey merino"
        garments={OUTFIT_SEVEN}
        occasion="smart_casual"
        score={score(91, 'great')}
        rationale="Warm neutrals with one cool blue underneath. The coat and boots handle 8° and a chance of rain."
        favorite
        onPress={() => toast.show('Outfit opened')}
        footer={
          <Row gap="sm">
            <Button label="Wear today" size="sm" icon="checkmark" style={styles.grow} />
            <Button label="Plan" size="sm" variant="secondary" icon="calendar-outline" style={styles.grow} />
            <IconButton icon="shuffle" size="sm" variant="outline" accessibilityLabel="Swap a piece" />
          </Row>
        }
        testID="gallery-outfit-card"
      />
      <OutfitCard
        name="Field jacket, white tee and light jeans"
        garments={OUTFIT_FOUR}
        occasion="everyday"
        score={score(64, 'fair')}
        scoreDisplay="verdict"
        rationale="Easy and casual. The white sneakers are a little light for a wet day."
      />
      <Stack gap="sm">
        <OutfitCard
          name="Navy blazer and tailored trousers"
          garments={OUTFIT_FIVE}
          occasion="work"
          score={score(88, 'great')}
          layout="compact"
          onPress={() => undefined}
        />
        <OutfitCard
          name="White tee and indigo jeans"
          garments={OUTFIT_TWO}
          occasion="everyday"
          score={score(47, 'off')}
          scoreDisplay="verdict"
          layout="compact"
          favorite
        />
        <OutfitCard
          name="No score yet, with a name long enough to wrap onto a second line"
          garments={OUTFIT_FOUR}
          layout="compact"
        />
      </Stack>
    </Section>
  );
}

/** Long labels and large numbers: nothing here may clip, overlap or push past the column. */
function StressSection() {
  const [choice, setChoice] = useState<'long' | 'short' | 'icon' | null>('long');
  const [view, setView] = useState<'a' | 'b' | 'c'>('a');
  return (
    <Section
      title="Long labels and large numbers, in a heading that wraps"
      description="Every component with more text than it was drawn for."
      action={{ label: 'See everything', onPress: () => undefined }}
      testID="gallery-stress"
    >
      <Button
        label="A primary action with a label long enough to wrap onto a second line"
        icon="sparkles"
        fullWidth
      />
      <Row gap="sm">
        <Button label="Save and plan for Friday" variant="secondary" style={styles.grow} />
        <Button label="Remove from wardrobe" variant="danger" icon="trash-outline" style={styles.grow} />
      </Row>
      <ChipGroup
        options={[
          { value: 'long', label: 'A chip whose label is much longer than the others around it' },
          { value: 'short', label: 'Short' },
          { value: 'icon', label: 'Machine washable at thirty degrees', icon: 'water-outline' },
        ]}
        value={choice}
        onChange={setChoice}
        accessibilityLabel="Long chips"
      />
      <SegmentedControl
        options={[
          { value: 'a', label: 'Everything worn' },
          { value: 'b', label: 'Never worn this season' },
          { value: 'c', label: 'Archived' },
        ]}
        value={view}
        onChange={setView}
        accessibilityLabel="Long segments"
      />
      <Card padding="none">
        <ListRow
          title="A setting whose title runs long enough to need two lines"
          subtitle="And a subtitle that explains it at some length, also over two lines"
          icon="options-outline"
          value="Seventy-two characters"
          onPress={() => undefined}
        />
        <Divider inset={50} />
        <ListRow
          title="Location"
          icon="location-outline"
          value="Llanfairpwllgwyngyll, Anglesey, Wales"
          onPress={() => undefined}
        />
      </Card>
      <Row gap="sm" align="stretch">
        <StatTile value="€12,480" label="Wardrobe value" icon="pricetag-outline" />
        <StatTile value="128,400" label="Outfits possible" caption="From 32 pieces" />
        <StatTile value={1284} label="Wears logged" />
      </Row>
      <Card>
        <Row gap="sm" wrap>
          <Text variant="heading">Title beside a badge</Text>
          <Badge label="Pro" size="sm" tone="inverse" />
          <Badge label="A badge with a long label" tone="accent" icon="sparkles" />
        </Row>
      </Card>
      <Card>
        <Row gap="lg" wrap align="center">
          <ScoreRing score={100} size={64} />
          <ScoreRing score={100} size={36} />
          <ScoreRing score={7} size={36} />
          <ScoreRing score={100} size={96} showLabel verdict="off" />
          <ScoreRing score={41} size={128} showLabel />
        </Row>
      </Card>
      <Banner
        tone="warning"
        title="A banner title that is long enough to wrap onto a second line of its own"
        message="And a message that keeps going for a while, so the action below it and the dismiss button beside it both have to cope."
        action={{ label: 'Open the location settings', onPress: () => undefined }}
        onDismiss={() => undefined}
      />
      <OutfitCard
        eyebrow="Planned for Wednesday 24 December"
        name="A saved outfit with a name at the sixty character limit, yes"
        garments={OUTFIT_EIGHT}
        occasion="smart_casual"
        score={score(100, 'great')}
        favorite
        layout="compact"
      />
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------------------------

const THEME_OPTIONS: readonly { value: ThemeMode; label: string; testID: string }[] = [
  { value: 'system', label: 'System', testID: 'gallery-theme-system' },
  { value: 'light', label: 'Light', testID: 'gallery-theme-light' },
  { value: 'dark', label: 'Dark', testID: 'gallery-theme-dark' },
];

function Gallery({ mode, onModeChange }: { mode: ThemeMode; onModeChange: (mode: ThemeMode) => void }) {
  const router = useRouter();
  const theme = useTheme();
  const toast = useToast();
  const { width } = useWindowDimensions();
  const columnWidth = Math.min(width, MAX_CONTENT_WIDTH) - theme.spacing.lg * 2;

  return (
    <Screen
      scroll
      header={
        <ScreenHeader
          title="Design system"
          subtitle="Every component, in the states the app uses."
          onBack={() => (router.canGoBack() ? router.back() : router.replace(routes.today()))}
          right={
            <>
              <IconButton icon="search" accessibilityLabel="Search" onPress={() => toast.show('Search')} />
              <IconButton
                icon="ellipsis-horizontal"
                accessibilityLabel="More"
                onPress={() => toast.show('More')}
              />
            </>
          }
          size="compact"
          testID="gallery-header"
        />
      }
      footer={
        <Row gap="md">
          <Text variant="caption" tone="muted" style={styles.grow}>
            Sticky footer
          </Text>
          <Button
            label="Primary"
            size="sm"
            onPress={() => toast.show('Footer action')}
            testID="gallery-footer-action"
          />
        </Row>
      }
      testID="dev-gallery"
    >
      <Stack gap="xxxl">
        <SegmentedControl
          options={THEME_OPTIONS}
          value={mode}
          onChange={onModeChange}
          accessibilityLabel="Theme"
        />
        <ScreenHeader
          title="Today"
          subtitle="Large title, no back button, actions beside it."
          flush
          right={<IconButton icon="add" variant="filled" accessibilityLabel="Add" />}
        />
        <TypeSection />
        <LayoutSection />
        <ButtonSection />
        <ChipSection />
        <FieldSection />
        <SettingSection />
        <ColorSection />
        <ListSection />
        <FeedbackSection />
        <OverlaySection />
        <DataSection />
        <GarmentSection columnWidth={columnWidth} />
        <OutfitSection columnWidth={columnWidth} />
        <StressSection />
      </Stack>
    </Screen>
  );
}

export default function DevGalleryRoute() {
  const [mode, setMode] = useState<ThemeMode>('system');
  // Not part of the product: release builds send visitors to the app instead.
  if (!DEV_ROUTES_ENABLED) return <Redirect href={routes.today()} />;
  return (
    <ThemeProvider mode={mode}>
      <UIProvider>
        <Gallery mode={mode} onModeChange={setMode} />
      </UIProvider>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  swatchBlock: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, padding: 12 },
  cardRow: { paddingHorizontal: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  glyphGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
