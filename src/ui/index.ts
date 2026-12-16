/**
 * The design system. Import every component from here: `import { Button, Screen } from '@/ui'`.
 *
 * Everything is themed through `useTheme()`, works in light and dark, and is presentational:
 * components take plain props (domain objects, never ids) and never read a store.
 *
 * Mount {@link UIProvider} once in the root layout; `useToast` and `useConfirm` need it.
 *
 * Files next to this one that are not re-exported here are internal.
 */

// Providers
export { UIProvider } from './UIProvider';
export type { UIProviderProps } from './UIProvider';

// Tones: the colour roles the `tone` props below accept
export type { StatusTone, Tone } from './internal/tones';

// Text and icons
export { Text } from './Text';
export type { TextProps, TextTone } from './Text';
export { Icon } from './Icon';
export type { IconName, IconProps } from './Icon';

// Layout
export { Screen } from './layout/Screen';
export type { ScreenProps } from './layout/Screen';
export { ScreenHeader } from './layout/ScreenHeader';
export type { ScreenHeaderProps } from './layout/ScreenHeader';
export { Section } from './layout/Section';
export type { SectionAction, SectionProps } from './layout/Section';
export { Divider, Row, Spacer, Stack } from './layout/primitives';
export type { DividerProps, RowProps, SpacerProps, StackProps } from './layout/primitives';

// Controls
export { Button } from './controls/Button';
export type { ButtonProps, ButtonSize, ButtonVariant } from './controls/Button';
export { IconButton } from './controls/IconButton';
export type { IconButtonProps } from './controls/IconButton';
export { Chip } from './controls/Chip';
export type { ChipProps } from './controls/Chip';
export { ChipGroup } from './controls/ChipGroup';
export type {
  ChipGroupMultipleProps,
  ChipGroupProps,
  ChipGroupSingleProps,
  ChipOption,
} from './controls/ChipGroup';
export { SegmentedControl } from './controls/SegmentedControl';
export type { SegmentedControlProps, SegmentOption } from './controls/SegmentedControl';
export { TextField } from './controls/TextField';
export type { TextFieldProps } from './controls/TextField';
export { SearchField } from './controls/SearchField';
export type { SearchFieldProps } from './controls/SearchField';
export { ToggleRow } from './controls/ToggleRow';
export type { ToggleRowProps } from './controls/ToggleRow';
export { Stepper } from './controls/Stepper';
export type { StepperProps } from './controls/Stepper';
export { LevelPicker } from './controls/LevelPicker';
export type { LevelPickerProps } from './controls/LevelPicker';
export { ColorSwatch } from './controls/ColorSwatch';
export type { ColorSwatchProps } from './controls/ColorSwatch';
export { ColorPicker } from './controls/ColorPicker';
export type {
  ColorPickerMultipleProps,
  ColorPickerProps,
  ColorPickerSingleProps,
} from './controls/ColorPicker';
export { ListRow } from './controls/ListRow';
export type { ListRowProps } from './controls/ListRow';

// Feedback
export { Card } from './feedback/Card';
export type { CardProps } from './feedback/Card';
export { Banner } from './feedback/Banner';
export type { BannerProps, BannerTone } from './feedback/Banner';
export { EmptyState } from './feedback/EmptyState';
export type { EmptyStateAction, EmptyStateProps } from './feedback/EmptyState';
export { Skeleton } from './feedback/Skeleton';
export type { SkeletonProps } from './feedback/Skeleton';
export { Spinner } from './feedback/Spinner';
export type { SpinnerProps } from './feedback/Spinner';
export { ProgressBar } from './feedback/ProgressBar';
export type { ProgressBarProps } from './feedback/ProgressBar';
export { Badge } from './feedback/Badge';
export type { BadgeProps, BadgeTone } from './feedback/Badge';
export { ToastProvider, useToast } from './feedback/Toast';
export type { ToastApi, ToastOptions, ToastProviderProps, ToastTone } from './feedback/Toast';
export { ConfirmDialog, ConfirmProvider, useConfirm } from './feedback/ConfirmDialog';
export type {
  ConfirmDialogProps,
  ConfirmFunction,
  ConfirmOptions,
  ConfirmProviderProps,
} from './feedback/ConfirmDialog';
export { Sheet } from './feedback/Sheet';
export type { SheetProps } from './feedback/Sheet';

// Data display
export { ScoreRing, verdictColor } from './data/ScoreRing';
export type { ScoreRingProps } from './data/ScoreRing';
export { ScoreBar } from './data/ScoreBar';
export type { ScoreBarProps } from './data/ScoreBar';
export { scoreBand, VERDICT_LABELS } from './data/scoreBand';
export { WeatherIcon } from './data/WeatherIcon';
export type { WeatherIconProps } from './data/WeatherIcon';
export { WEATHER_LABELS, weatherDescription } from './data/weatherGlyph';
export { StatTile } from './data/StatTile';
export type { StatTileProps } from './data/StatTile';

// Garments and outfits
export { GarmentGlyph } from './garments/GarmentGlyph';
export type { GarmentGlyphProps } from './garments/GarmentGlyph';
export { GarmentImage } from './garments/GarmentImage';
export type { GarmentImageProps, GarmentVisual } from './garments/GarmentImage';
export { GarmentTile } from './garments/GarmentTile';
export type { GarmentTileData, GarmentTileProps } from './garments/GarmentTile';
export { OutfitCollage } from './garments/OutfitCollage';
export type { CollageGarment, OutfitCollageProps } from './garments/OutfitCollage';
export { OutfitCard } from './garments/OutfitCard';
export type { OutfitCardProps } from './garments/OutfitCard';
export { wearCountPhrase } from './garments/garmentLabel';

// Building your own control: the press feedback and state announcements the kit's controls use.
// Reach for these only when no component above fits; a custom pressable then behaves like the rest.
export { pressFeedback, spaceKeyProps, stateProps } from './internal/a11y';
export type { ControlState, InteractionState, StateProps } from './internal/a11y';
