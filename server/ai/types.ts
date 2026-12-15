/**
 * The seam between the HTTP layer and whatever produces AI results.
 *
 * `StylistAi` has one method per AI route. The HTTP layer validates the request, sanitises the
 * photos and calls a method; tests inject a fake; `anthropic.ts` is the real implementation.
 *
 * Contract for implementations
 * - Inputs are already validated. Photos arrive as `PreparedImage` (re-encoded, metadata-free
 *   JPEG); the raw upload never reaches this interface.
 * - Return a value that satisfies the route's response schema, built only from ids present in the
 *   input. The HTTP layer checks both again (`guard.ts`) and answers `ai_bad_output` otherwise.
 * - Fail by throwing one of the `Ai*Error` classes from `../errors`: `AiRefusedError`,
 *   `AiBadOutputError`, `AiUnavailableError`, `AiUnusableInputError`, `AiRequestError`. Anything
 *   else is reported as `500 internal`.
 * - Honour `options.signal`: when it aborts, stop the upstream work.
 */
import type {
  AnalyzeGarmentsResponse,
  ColorAnalysisResponse,
  GenerateOutfitsRequest,
  GenerateOutfitsResponse,
  OutfitBattleRequest,
  OutfitBattleResponse,
  OutfitCheckRequest,
  OutfitCheckResponse,
  ShopAdviceRequest,
  ShopAdviceResponse,
  StylistChatRequest,
  StylistChatResponse,
} from '../../src/shared/api';
import type { PreparedImage } from '../images';

/** Options every AI call accepts. */
export interface AiCallOptions {
  /** Aborts when the client disconnects. Implementations must cancel upstream work. */
  readonly signal?: AbortSignal;
}

/** Options for the stylist chat. */
export interface ChatCallOptions extends AiCallOptions {
  /**
   * Called with pieces of the reply text, in order, as they are written. Optional for
   * implementations to honour; the returned response is always the authoritative, complete reply.
   */
  readonly onDelta?: (text: string) => void;
}

/** Input of `analyzeGarments`: the photo, fitted so that pixel coordinates are reliable. */
export interface AnalyzeGarmentsInput {
  readonly image: PreparedImage;
}

/** Input of `checkOutfit`: the request with its photo sanitised. */
export type OutfitCheckInput = Omit<OutfitCheckRequest, 'image'> & { readonly image: PreparedImage };

/** Input of `battleOutfits`: the request with both photos sanitised. */
export type OutfitBattleInput = Omit<OutfitBattleRequest, 'imageA' | 'imageB'> & {
  readonly imageA: PreparedImage;
  readonly imageB: PreparedImage;
};

/** Input of `analyzeColor`. */
export interface ColorAnalysisInput {
  readonly image: PreparedImage;
}

/** Input of `adviseShop`: the request with its photo sanitised. */
export type ShopAdviceInput = Omit<ShopAdviceRequest, 'image'> & { readonly image: PreparedImage };

/** Produces the AI results behind the `/v1` routes. One method per route. */
export interface StylistAi {
  /** `POST /v1/garments/analyze`: detect and describe the garments in a photo. */
  analyzeGarments(input: AnalyzeGarmentsInput, options?: AiCallOptions): Promise<AnalyzeGarmentsResponse>;
  /** `POST /v1/outfits/generate`: build outfits from the wardrobe for a context. */
  generateOutfits(request: GenerateOutfitsRequest, options?: AiCallOptions): Promise<GenerateOutfitsResponse>;
  /** `POST /v1/outfits/check`: review the outfit in a photo. */
  checkOutfit(input: OutfitCheckInput, options?: AiCallOptions): Promise<OutfitCheckResponse>;
  /** `POST /v1/outfits/battle`: compare the outfits in two photos. */
  battleOutfits(input: OutfitBattleInput, options?: AiCallOptions): Promise<OutfitBattleResponse>;
  /** `POST /v1/color/analyze`: seasonal colour analysis from a photo. */
  analyzeColor(input: ColorAnalysisInput, options?: AiCallOptions): Promise<ColorAnalysisResponse>;
  /** `POST /v1/shop/advise`: judge a candidate purchase against the wardrobe. */
  adviseShop(input: ShopAdviceInput, options?: AiCallOptions): Promise<ShopAdviceResponse>;
  /** `POST /v1/stylist/chat`: answer the latest user turn of a conversation. */
  chat(request: StylistChatRequest, options?: ChatCallOptions): Promise<StylistChatResponse>;
}
