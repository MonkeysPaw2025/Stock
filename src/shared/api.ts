/**
 * Wire contract between the app and the AI server (`server/`). Both sides validate with these schemas.
 * Pure: depends on zod and ./domain only.
 *
 * Every route is `POST` with a JSON body unless noted. Errors use `ApiErrorBodySchema` with a
 * matching HTTP status. The app never talks to the model provider directly: the provider key
 * lives on the server only.
 *
 *   GET  /health                -> HealthResponse
 *   POST /v1/garments/analyze   AnalyzeGarmentsRequest   -> AnalyzeGarmentsResponse
 *   POST /v1/images/cutout      CutoutRequest            -> CutoutResponse
 *   POST /v1/outfits/generate   GenerateOutfitsRequest   -> GenerateOutfitsResponse
 *   POST /v1/outfits/check      OutfitCheckRequest       -> OutfitCheckResponse
 *   POST /v1/outfits/battle     OutfitBattleRequest      -> OutfitBattleResponse
 *   POST /v1/color/analyze      ColorAnalysisRequest     -> ColorAnalysisResponse
 *   POST /v1/shop/advise        ShopAdviceRequest        -> ShopAdviceResponse
 *   POST /v1/stylist/chat       StylistChatRequest       -> StylistChatResponse  (JSON)
 *                               or, with `stream: true`, `text/event-stream` of StylistChatEvent
 */
import { z } from 'zod';

import {
  ColorAnalysisSchema,
  DayKeySchema,
  FitSchema,
  GarmentAttributesSchema,
  HexColorSchema,
  IdSchema,
  OutfitContextSchema,
  PresentationSchema,
  VibeSchema,
  WeatherSchema,
} from './domain';

export const API_VERSION = 'v1';

// ---------------------------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------------------------

export const IMAGE_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number];

/** Largest accepted base64 payload per image (about 6 MB of binary). The app downsizes before upload. */
export const MAX_IMAGE_BASE64_LENGTH = 8_000_000;
/** Longest edge, in pixels, the app resizes photos to before upload. */
export const UPLOAD_MAX_EDGE_PX = 1568;

export const ImagePayloadSchema = z.object({
  /** Raw base64, no `data:` prefix. */
  base64: z.string().min(16).max(MAX_IMAGE_BASE64_LENGTH),
  mediaType: z.enum(IMAGE_MEDIA_TYPES),
});
export type ImagePayload = z.infer<typeof ImagePayloadSchema>;

/** A garment as the server sees it: attributes and usage signals, never the photo. */
export const GarmentSummarySchema = GarmentAttributesSchema.extend({
  id: IdSchema,
  favorite: z.boolean(),
  wearCount: z.number().int().min(0),
  /** Days since last worn, or `null` if never worn. */
  lastWornDaysAgo: z.number().int().min(0).nullable(),
});
export type GarmentSummary = z.infer<typeof GarmentSummarySchema>;

export const MAX_GARMENTS_PER_REQUEST = 400;
const GarmentListSchema = z.array(GarmentSummarySchema).max(MAX_GARMENTS_PER_REQUEST);

/** The slice of the style profile that is useful to the model. */
export const ProfileSummarySchema = z.object({
  presentation: PresentationSchema,
  vibes: z.array(VibeSchema).max(4),
  fitPreference: FitSchema,
  likedColors: z.array(HexColorSchema).max(8),
  avoidedColors: z.array(HexColorSchema).max(8),
  /** Palette hex values from the colour analysis, if one was done. */
  paletteColors: z.array(HexColorSchema).max(16),
});
export type ProfileSummary = z.infer<typeof ProfileSummarySchema>;

/** Rectangle in image space, each value normalised to 0..1, origin top-left. */
export const BoundingBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0).max(1),
  height: z.number().min(0).max(1),
});
export type BoundingBox = z.infer<typeof BoundingBoxSchema>;

/** An outfit proposed by the model. Ids always refer to garments sent in the same request. */
export const AiOutfitSchema = z.object({
  name: z.string().min(1).max(60),
  itemIds: z.array(IdSchema).min(2).max(8),
  rationale: z.string().min(1).max(400),
});
export type AiOutfit = z.infer<typeof AiOutfitSchema>;

// ---------------------------------------------------------------------------------------------
// Errors and health
// ---------------------------------------------------------------------------------------------

/**
 * Why a request failed, with the HTTP status the server answers it with:
 * - `bad_request` (400, and 404 for an unknown route): the request itself is wrong.
 * - `unauthorized` (401): missing or wrong token.
 * - `payload_too_large` (413): the body is over the server's size cap.
 * - `unusable_input` (422): the request is fine but the photo does not show what the route needs
 *   (no outfit, no face, no garment). Sending the same photo again will not help; the message
 *   says what the photo should show and is written for the user.
 * - `rate_limited` (429): too many requests from this client.
 * - `ai_refused` (422): the model declined the request.
 * - `ai_bad_output` (502): the model's answer could not be turned into a valid response.
 * - `ai_unavailable` (503): no model credentials, or the provider cannot be reached right now.
 * - `internal` (500): anything unexpected.
 */
export const API_ERROR_CODES = [
  'bad_request',
  'unauthorized',
  'payload_too_large',
  'unusable_input',
  'rate_limited',
  'ai_unavailable',
  'ai_refused',
  'ai_bad_output',
  'internal',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const ApiErrorBodySchema = z.object({
  error: z.object({
    code: z.enum(API_ERROR_CODES),
    message: z.string(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  /** False when the server has no model credentials. AI routes then answer `ai_unavailable`. */
  aiConfigured: z.boolean(),
  version: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

// ---------------------------------------------------------------------------------------------
// Garment analysis and cutout
// ---------------------------------------------------------------------------------------------

export const AnalyzeGarmentsRequestSchema = z.object({
  image: ImagePayloadSchema,
});
export type AnalyzeGarmentsRequest = z.infer<typeof AnalyzeGarmentsRequestSchema>;

export const DetectedGarmentSchema = z.object({
  attributes: GarmentAttributesSchema,
  /** Where the garment is in the photo, for cropping. `null` if it fills the frame or is unclear. */
  box: BoundingBoxSchema.nullable(),
  confidence: z.number().min(0).max(1),
});
export type DetectedGarment = z.infer<typeof DetectedGarmentSchema>;

export const MAX_DETECTED_GARMENTS = 12;
export const AnalyzeGarmentsResponseSchema = z.object({
  garments: z.array(DetectedGarmentSchema).max(MAX_DETECTED_GARMENTS),
  /** Set when nothing usable was found, e.g. "No clothing visible". */
  note: z.string().max(200).nullable(),
});
export type AnalyzeGarmentsResponse = z.infer<typeof AnalyzeGarmentsResponseSchema>;

export const CutoutRequestSchema = z.object({
  image: ImagePayloadSchema,
});
export type CutoutRequest = z.infer<typeof CutoutRequestSchema>;

export const CutoutResponseSchema = z.object({
  /** PNG with a transparent background when `applied` is true, otherwise the input unchanged. */
  image: ImagePayloadSchema,
  /** False when the background was not uniform enough to remove safely. */
  applied: z.boolean(),
});
export type CutoutResponse = z.infer<typeof CutoutResponseSchema>;

// ---------------------------------------------------------------------------------------------
// Outfit generation
// ---------------------------------------------------------------------------------------------

export const GenerateOutfitsRequestSchema = z.object({
  garments: GarmentListSchema,
  context: OutfitContextSchema,
  profile: ProfileSummarySchema.nullable(),
  count: z.number().int().min(1).max(6),
  /** Every returned outfit must contain all of these ("style this piece"). */
  mustIncludeIds: z.array(IdSchema).max(4),
  /** Item-id sets already shown to the user, to avoid repeats. */
  avoidItemSets: z.array(z.array(IdSchema).max(10)).max(20),
});
export type GenerateOutfitsRequest = z.infer<typeof GenerateOutfitsRequestSchema>;

export const GenerateOutfitsResponseSchema = z.object({
  outfits: z.array(AiOutfitSchema).max(6),
});
export type GenerateOutfitsResponse = z.infer<typeof GenerateOutfitsResponseSchema>;

// ---------------------------------------------------------------------------------------------
// Outfit check and battle (photo of a person wearing an outfit)
// ---------------------------------------------------------------------------------------------

export const CHECK_CATEGORY_KEYS = ['color', 'fit', 'proportion', 'texture', 'occasion'] as const;
export type CheckCategoryKey = (typeof CHECK_CATEGORY_KEYS)[number];
export const CHECK_CATEGORY_LABELS: Record<CheckCategoryKey, string> = {
  color: 'Colour',
  fit: 'Fit',
  proportion: 'Proportion',
  texture: 'Texture',
  occasion: 'Occasion',
};

export const CheckVerdictSchema = z.enum(['yes', 'almost', 'no']);
export type CheckVerdict = z.infer<typeof CheckVerdictSchema>;

export const OutfitCheckRequestSchema = z.object({
  image: ImagePayloadSchema,
  context: OutfitContextSchema.nullable(),
  profile: ProfileSummarySchema.nullable(),
});
export type OutfitCheckRequest = z.infer<typeof OutfitCheckRequestSchema>;

export const OutfitCheckResponseSchema = z.object({
  /** 0 to 100. */
  score: z.number().min(0).max(100),
  verdict: CheckVerdictSchema,
  headline: z.string().min(1).max(120),
  categories: z
    .array(
      z.object({
        key: z.enum(CHECK_CATEGORY_KEYS),
        score: z.number().min(0).max(100),
        comment: z.string().min(1).max(240),
      }),
    )
    .min(1)
    .max(5),
  strengths: z.array(z.string().max(160)).max(4),
  /** Concrete changes, most impactful first. */
  suggestions: z.array(z.string().max(200)).max(4),
});
export type OutfitCheckResponse = z.infer<typeof OutfitCheckResponseSchema>;

export const OutfitBattleRequestSchema = z.object({
  imageA: ImagePayloadSchema,
  imageB: ImagePayloadSchema,
  context: OutfitContextSchema.nullable(),
});
export type OutfitBattleRequest = z.infer<typeof OutfitBattleRequestSchema>;

export const OutfitBattleResponseSchema = z.object({
  winner: z.enum(['a', 'b', 'tie']),
  scoreA: z.number().min(0).max(100),
  scoreB: z.number().min(0).max(100),
  headline: z.string().min(1).max(120),
  commentA: z.string().min(1).max(280),
  commentB: z.string().min(1).max(280),
  /** The one thing that decided it. */
  deciding: z.string().min(1).max(200),
});
export type OutfitBattleResponse = z.infer<typeof OutfitBattleResponseSchema>;

// ---------------------------------------------------------------------------------------------
// Colour analysis (selfie) and purchase advice (photo of a candidate item)
// ---------------------------------------------------------------------------------------------

export const ColorAnalysisRequestSchema = z.object({
  image: ImagePayloadSchema,
});
export type ColorAnalysisRequest = z.infer<typeof ColorAnalysisRequestSchema>;

export const ColorAnalysisResponseSchema = ColorAnalysisSchema;
export type ColorAnalysisResponse = z.infer<typeof ColorAnalysisResponseSchema>;

export const ShopVerdictSchema = z.enum(['buy', 'consider', 'skip']);
export type ShopVerdict = z.infer<typeof ShopVerdictSchema>;

export const ShopAdviceRequestSchema = z.object({
  image: ImagePayloadSchema,
  garments: GarmentListSchema,
  profile: ProfileSummarySchema.nullable(),
});
export type ShopAdviceRequest = z.infer<typeof ShopAdviceRequestSchema>;

export const ShopAdviceResponseSchema = z.object({
  candidate: GarmentAttributesSchema,
  verdict: ShopVerdictSchema,
  headline: z.string().min(1).max(120),
  reasons: z.array(z.string().max(200)).min(1).max(5),
  /** Wardrobe items it pairs well with. Ids from the request. */
  pairsWithIds: z.array(IdSchema).max(12),
  /** Wardrobe items it would largely duplicate. Ids from the request. */
  duplicateIds: z.array(IdSchema).max(6),
});
export type ShopAdviceResponse = z.infer<typeof ShopAdviceResponseSchema>;

// ---------------------------------------------------------------------------------------------
// Stylist chat
// ---------------------------------------------------------------------------------------------

/** Longest text of one chat turn. Shorter than a reply may be: history is trimmed before it is sent back. */
export const MAX_CHAT_TURN_LENGTH = 4000;

export const ChatTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string().min(1).max(MAX_CHAT_TURN_LENGTH),
});
export type ChatTurn = z.infer<typeof ChatTurnSchema>;

export const MAX_CHAT_TURNS = 40;

export const StylistChatRequestSchema = z.object({
  /** Oldest first. The last turn must be from the user. */
  messages: z.array(ChatTurnSchema).min(1).max(MAX_CHAT_TURNS),
  garments: GarmentListSchema,
  profile: ProfileSummarySchema.nullable(),
  weather: WeatherSchema.nullable(),
  date: DayKeySchema,
  stream: z.boolean().optional(),
});
export type StylistChatRequest = z.infer<typeof StylistChatRequestSchema>;

export const StylistChatResponseSchema = z.object({
  reply: z.string().min(1).max(6000),
  /** Outfits the stylist wants to show as cards. Ids from the request. May be empty. */
  outfits: z.array(AiOutfitSchema).max(4),
});
export type StylistChatResponse = z.infer<typeof StylistChatResponseSchema>;

/**
 * Server-sent events for `stream: true`. Each SSE frame is `event: <type>` + `data: <json>`.
 * `delta` frames carry reply text as it is written; exactly one `done` or `error` ends the stream.
 */
export const StylistChatEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('delta'), text: z.string() }),
  z.object({ type: z.literal('done'), response: StylistChatResponseSchema }),
  z.object({ type: z.literal('error'), error: ApiErrorBodySchema.shape.error }),
]);
export type StylistChatEvent = z.infer<typeof StylistChatEventSchema>;

// ---------------------------------------------------------------------------------------------
// Route table
// ---------------------------------------------------------------------------------------------

export const API_ROUTES = {
  health: '/health',
  analyzeGarments: '/v1/garments/analyze',
  cutout: '/v1/images/cutout',
  generateOutfits: '/v1/outfits/generate',
  outfitCheck: '/v1/outfits/check',
  outfitBattle: '/v1/outfits/battle',
  colorAnalysis: '/v1/color/analyze',
  shopAdvice: '/v1/shop/advise',
  stylistChat: '/v1/stylist/chat',
} as const;
