/**
 * The shared feature layer: what two or more screens would otherwise each write.
 *
 * Import from here in feature folders and routes: `import { useOutfitContext } from '@/features/common'`.
 * Files next to this one that are not re-exported here are internal.
 *
 * Contents
 * - Time and context: `useToday`, `useDayWeather`, `useDefaultOccasion`, `useOutfitContext`.
 * - AI: `useAiGate` (availability and its fixes), `AiNotice`, `AiConsentSheet`, `useApiCall`.
 * - Suggestions: `useOutfitSuggestions`, `OutfitSuggestion`, `toSuggestions`.
 * - Outfit actions: `useOutfitActions`, `OutfitActionBar`, `PlanDaySheet`.
 * - Building blocks: `ConnectedOutfitCard`, `SuggestionCard`, `GarmentPickerSheet`,
 *   `OccasionPicker`, `DayPicker`, `WeatherSummary`, `ScoreBreakdown`.
 * - The garment form: `GarmentForm`, `useGarmentForm`, `validateGarmentForm`.
 * - Photos: `PhotoSourceSheet`, `usePhotoPicker`, `PhotoProblemNotice`.
 * - Plan: `useEntitlements`.
 * - Navigation: `useRouteParams`, `useGoBack`.
 * - Formatters: `formatPrice`, `formatPieceCount`, `garmentSubtitle` and friends.
 */

// Time and context
export { getToday, useDayWeather, useDefaultOccasion, useOutfitContext, useToday } from './useDayContext';
export {
  buildOutfitContext,
  contextForRequest,
  defaultOccasionFor,
  FALLBACK_OCCASION,
  suggestionSeed,
  weatherForDay,
  weatherForRequest,
} from './context';
export type { WeatherSource } from './context';

// The usual week
export { normalizeWeek, setWeekdayOccasion, WEEKDAY_DISPLAY_ORDER, WORKDAYS } from './week';
export type { WeekdayIndex } from './week';

// AI availability, consent and calls
export { getAiAvailability, useAiAvailability, useAiGate } from './useAi';
export type { AiGate, AiGateConsentSheet, AiOptions } from './useAi';
export {
  AI_UNAVAILABLE_REASONS,
  aiNoticeFor,
  apiFailure,
  describeAiAvailability,
  describeApiError,
  resolveAiAvailability,
} from './aiAvailability';
export type {
  AiAvailability,
  AiAvailabilityInput,
  AiFixKind,
  AiNoticeContent,
  AiServerStatus,
  AiUnavailableReason,
  ApiFailure,
  ApiFailureCode,
} from './aiAvailability';
export { AiNotice } from './AiNotice';
export type { AiNoticeProps } from './AiNotice';
export { AiConsentSheet } from './AiConsentSheet';
export type { AiConsentSheetProps } from './AiConsentSheet';
export { CONSENT_FOOTNOTE, CONSENT_KEPT, CONSENT_SENT } from './consentCopy';
export type { ConsentItem } from './consentCopy';
export { AiSuggestionsPanel } from './AiSuggestionsPanel';
export type { AiSuggestionsPanelProps } from './AiSuggestionsPanel';
export { useApiCall } from './useApiCall';
export type { ApiCall, ApiCallFunction, ApiCallState, UseApiCallOptions } from './useApiCall';

// Outfit suggestions
export { SERVER_ASK_BLOCK_MESSAGES, useOutfitSuggestions } from './useOutfitSuggestions';
export type {
  OutfitSuggestions,
  ServerAskBlock,
  ServerSuggestions,
  UseOutfitSuggestionsOptions,
} from './useOutfitSuggestions';
export {
  buildGenerateRequest,
  canSaveOutfit,
  engineSuggestionPage,
  MIN_GARMENTS_FOR_SERVER,
  MIN_SAVED_OUTFIT_ITEMS,
  SHOW_DIFFERENT_MESSAGES,
  suggestionFromGenerated,
  toSuggestions,
} from './suggestions';
export type {
  DroppedOutfitReason,
  GenerateRequestOptions,
  OutfitSuggestion,
  ShowDifferentResult,
  SuggestionOptions,
  SuggestionPageInput,
  SuggestionResult,
  SuggestionSource,
} from './suggestions';

// Outfit actions
export { findSavedOutfit, useOutfitActions, useSavedOutfit, useWornOn } from './useOutfitActions';
export type { ActionableOutfit, OutfitActionOptions, OutfitActions } from './useOutfitActions';
export { OutfitActionBar } from './OutfitActionBar';
export type { OutfitActionBarProps } from './OutfitActionBar';
export { PlanDaySheet } from './PlanDaySheet';
export type { PlanDaySheetProps } from './PlanDaySheet';

// Connected building blocks
export { ConnectedOutfitCard } from './ConnectedOutfitCard';
export type { ConnectedOutfitCardProps } from './ConnectedOutfitCard';
export { SuggestionCard } from './SuggestionCard';
export type { SuggestionCardProps } from './SuggestionCard';
export { GarmentPickerSheet } from './GarmentPickerSheet';
export type { GarmentPickerSheetProps } from './GarmentPickerSheet';
export {
  categoryCounts,
  filterGarments,
  garmentMatchesQuery,
  sortForPicker,
  toggleSelection,
} from './garmentFilter';
export type { GarmentFilter } from './garmentFilter';
export { OccasionPicker } from './OccasionPicker';
export type { OccasionPickerProps } from './OccasionPicker';
export { DayPicker } from './DayPicker';
export type { DayPickerProps } from './DayPicker';
export { WeatherSummary } from './WeatherSummary';
export type { WeatherSummaryProps } from './WeatherSummary';
export { ScoreBreakdown } from './ScoreBreakdown';
export type { ScoreBreakdownProps } from './ScoreBreakdown';

// The garment form
export { GarmentForm, useGarmentForm } from './GarmentForm';
export type { GarmentFormProps, GarmentFormState } from './GarmentForm';
export {
  emptyGarmentForm,
  firstErrorField,
  GARMENT_ATTRIBUTE_FIELDS,
  GARMENT_EXTRA_FIELDS,
  garmentFormFromAttributes,
  garmentFormFromGarment,
  isSameGarmentForm,
  parsePriceInput,
  setGarmentFormField,
  subcategoryDefaults,
  suggestGarmentName,
  validateGarmentForm,
} from './garmentForm';
export type {
  EmptyGarmentFormOptions,
  GarmentExtraField,
  GarmentExtras,
  GarmentFormErrors,
  GarmentFormField,
  GarmentFormResult,
  GarmentFormValue,
  SubcategoryDefaults,
  ValidateGarmentFormOptions,
} from './garmentForm';

// Photos
export { PhotoProblemNotice, PhotoSourceSheet } from './PhotoSourceSheet';
export type { PhotoProblemNoticeProps, PhotoSourceChoice, PhotoSourceSheetProps } from './PhotoSourceSheet';
export { usePhotoPicker } from './usePhotoPicker';
export type { PhotoPicker, PickPhotoOptions } from './usePhotoPicker';
export { describeImageError } from './photoProblems';
export type { PhotoFix, PhotoProblem, PhotoSource } from './photoProblems';

// One photo for the server, and what a tool screen shows around it
export { usePhotoUpload } from './usePhotoUpload';
export type { PhotoUpload } from './usePhotoUpload';
export { PhotoSlot } from './PhotoSlot';
export type { PhotoSlotProps } from './PhotoSlot';
export { ServerFailureNotice } from './ServerFailureNotice';
export type { ServerFailureNoticeProps } from './ServerFailureNotice';
export { SourceNote } from './SourceNote';
export type { SourceNoteProps } from './SourceNote';
export { FeatureLead } from './FeatureLead';
export type { FeatureLeadProps } from './FeatureLead';
export { PieceStrip } from './PieceStrip';
export type { PieceStripProps } from './PieceStrip';
export { OutfitChooserSheet, sortForChooser } from './OutfitChooserSheet';
export type { OutfitChooserSheetProps } from './OutfitChooserSheet';

// Deleting pieces
export { deleteConfirmation, deletedMessage, outfitsUsing } from './pieceRemoval';

// Choices and place search
export { ChoiceCard } from './ChoiceCard';
export type { ChoiceCardProps } from './ChoiceCard';
export { MIN_PLACE_QUERY, usePlaceSearch } from './usePlaceSearch';
export type { PlaceSearch } from './usePlaceSearch';

// Hand-made pressables
export { checkedProps, currentDateProps, expandedProps, pressOpacity, spaceKey } from './pressable';
export type { PressState } from './pressable';

// Plan and limits
export { useEntitlements } from './useEntitlements';
export type { Entitlements } from './useEntitlements';
export { useAddPiece } from './useAddPiece';
export { sampleAddedMessage, useSampleWardrobe } from './useSampleWardrobe';
export type { SampleWardrobe } from './useSampleWardrobe';
export { BILLING_NOTE, hasRoomFor, roomFor } from './entitlements';
export type { BillingMode } from './entitlements';

// Navigation
export { useGoBack, useRouteParams } from './navigation';
export {
  backFallbackFor,
  BACK_FALLBACKS,
  COLOR_ANALYSIS_MODES,
  GARMENT_NEW_SOURCES,
  parseRouteParams,
  PAYWALL_REASONS,
  SETTINGS_SECTIONS,
  WARDROBE_TABS,
} from './routeParams';
export type {
  ColorAnalysisMode,
  GarmentNewSource,
  PaywallReason,
  RawRouteParams,
  RouteName,
  RouteParams,
  RouteParamsMap,
  SettingsSection,
  WardrobeTab,
} from './routeParams';

// Formatters
export {
  asSentence,
  availabilityNote,
  categoryLabel,
  colorListLabel,
  dayInSentence,
  formatCostPerWear,
  formalityLabel,
  formatCount,
  formatList,
  formatOutfitCount,
  formatPercent,
  formatPieceCount,
  formatPrice,
  garmentFactsLabel,
  garmentStateLabel,
  garmentSubtitle,
  itemLimitLabel,
  lowerFirst,
  occasionLabel,
  occasionsLedBy,
  OUTFIT_SOURCE_LABELS,
  outfitSourceLabel,
  pluralize,
  seasonsLabel,
  subcategoryLabel,
  truncateText,
  warmthLabel,
  wearSummary,
} from './format';
